const { getPool, connectDB: connectPg, closePool } = require("./pg");
const { ObjectId, Types, newId, stringifyId } = require("./ids");
const { matchDoc, getPath } = require("./match");
const { runPipeline, sortRows } = require("./aggregate");
const { compileFilter, orderBySql, assertTable, textExpr, isSafePath } = require("./sqlFilter");
const cache = require("./cache");

const registry = {};
const collectionToModel = {};

const isSchema = (value) => Boolean(value && value.__isSchema);
const isPlain = (value) =>
    Boolean(value) && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);

const clone = (value) => {
    if (value == null) return value;
    if (value instanceof Date) return new Date(value.getTime());
    if (Array.isArray(value)) return value.map(clone);
    if (typeof value === "object") {
        const out = {};
        for (const [key, item] of Object.entries(value)) out[key] = clone(item);
        return out;
    }
    return value;
};

const attachArrayId = (arr) => {
    if (!Array.isArray(arr) || typeof arr.id === "function") return arr;
    Object.defineProperty(arr, "id", {
        enumerable: false,
        value(id) {
            const wanted = String(id && id._id ? id._id : id);
            return (
                arr.find((item) => item && String(item._id || item.id || "") === wanted) || null
            );
        },
    });
    return arr;
};

const walkArrays = (value) => {
    if (Array.isArray(value)) {
        value.forEach(walkArrays);
        if (value.some((item) => item && typeof item === "object")) attachArrayId(value);
        return value;
    }
    if (isPlain(value)) {
        for (const item of Object.values(value)) walkArrays(item);
    }
    return value;
};

class Schema {
    constructor(definition = {}, options = {}) {
        this.__isSchema = true;
        this.definition = definition;
        this.options = options;
        this.hooks = { save: [], validate: [] };
        this.methods = {};
        this.statics = {};
        this.indexes = [];
    }
    pre(name, fn) {
        if (!this.hooks[name]) this.hooks[name] = [];
        this.hooks[name].push(fn);
    }
    index(fields, options = {}) {
        this.indexes.push({ fields, options });
    }
}
Schema.Types = {
    ObjectId: "ObjectId",
    Mixed: "Mixed",
};

const defType = (def) => {
    if (def == null) return null;
    if (isSchema(def)) return def;
    if (Array.isArray(def)) return def;
    if (typeof def === "object" && def.type !== undefined) return def.type;
    if (typeof def === "function") return def;
    if (isPlain(def) && !def.ref) return def;
    return def;
};

const defaultFromDef = (def) => {
    if (def == null) return undefined;
    if (isSchema(def)) {
        const nested = {};
        let any = false;
        for (const [key, child] of Object.entries(def.definition || {})) {
            const value = defaultFromDef(child);
            if (value !== undefined) {
                nested[key] = value;
                any = true;
            }
        }
        return any ? nested : undefined;
    }
    if (Array.isArray(def)) {
        if (def.length === 1 && isPlain(def[0]) && Object.prototype.hasOwnProperty.call(def[0], "default")) {
            return clone(typeof def[0].default === "function" ? def[0].default() : def[0].default);
        }
        return [];
    }
    if (typeof def !== "object") return undefined;
    if (Object.prototype.hasOwnProperty.call(def, "default")) {
        const raw = typeof def.default === "function" ? def.default() : def.default;
        return clone(raw);
    }
    if (isSchema(def.type)) return defaultFromDef(def.type);
    if (Array.isArray(def.type)) return [];
    if (isPlain(def) && def.type === undefined && !def.ref) {
        const nested = {};
        let any = false;
        for (const [key, child] of Object.entries(def)) {
            const value = defaultFromDef(child);
            if (value !== undefined) {
                nested[key] = value;
                any = true;
            }
        }
        return any ? nested : undefined;
    }
    return undefined;
};

const applyDefaults = (schema, data) => {
    const out = { ...(data || {}) };
    for (const [key, def] of Object.entries(schema.definition || {})) {
        if (out[key] === undefined) {
            const value = defaultFromDef(def);
            if (value !== undefined) out[key] = value;
        }
    }
    return out;
};

const castValue = (def, value) => {
    if (value === undefined || value === null) return value;
    const type = defType(def);
    const opts = def && typeof def === "object" && !isSchema(def) && !Array.isArray(def) ? def : {};
    if (type === String || type === "String") {
        let next = String(value);
        if (opts.trim) next = next.trim();
        if (opts.lowercase) next = next.toLowerCase();
        if (opts.uppercase) next = next.toUpperCase();
        return next;
    }
    if (type === Number || type === "Number") {
        const n = Number(value);
        return Number.isFinite(n) ? n : value;
    }
    if (type === Boolean || type === "Boolean") return Boolean(value);
    if (type === Date || type === "Date") {
        const d = value instanceof Date ? value : new Date(value);
        return Number.isNaN(d.getTime()) ? value : d;
    }
    if (type === "ObjectId" || type === Schema.Types.ObjectId) {
        if (value && typeof value === "object" && value._id) return String(value._id);
        return String(stringifyId(value));
    }
    return value;
};

const castDoc = (schema, data) => {
    if (!schema || !data || typeof data !== "object") return data;
    const out = Array.isArray(data) ? [...data] : { ...data };
    for (const [key, def] of Object.entries(schema.definition || {})) {
        if (out[key] === undefined) continue;
        const type = defType(def);
        if (isSchema(type) && isPlain(out[key])) {
            out[key] = castDoc(type, out[key]);
        } else if (Array.isArray(type) && Array.isArray(out[key])) {
            const itemDef = type[0];
            out[key] = out[key].map((item) => {
                if (isSchema(itemDef) && isPlain(item)) return castDoc(itemDef, item);
                if (isPlain(itemDef) && isPlain(item) && !itemDef.ref && itemDef.type && isSchema(itemDef.type)) {
                    return castDoc(itemDef.type, item);
                }
                if (isPlain(itemDef) && isPlain(item) && !itemDef.type && !itemDef.ref) return castDoc({ definition: itemDef }, item);
                return castValue(itemDef, item);
            });
        } else if (isPlain(def) && !def.type && !def.ref && isPlain(out[key])) {
            out[key] = castDoc({ definition: def }, out[key]);
        } else {
            out[key] = castValue(def, out[key]);
        }
    }
    return out;
};

const collectMeta = (definition, prefix, refs, dates, uniques) => {
    for (const [key, def] of Object.entries(definition || {})) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (def == null) continue;
        if (isSchema(def)) {
            collectMeta(def.definition, path, refs, dates, uniques);
            if (def.options && def.options._id !== false) dates.push(`${path}._id`);
            continue;
        }
        if (Array.isArray(def)) {
            const item = def[0];
            if (isSchema(item)) collectMeta(item.definition, path, refs, dates, uniques);
            else if (isPlain(item) && item.ref) refs[path] = item.ref;
            else if (isPlain(item) && (item.type === Date || item.type === "Date")) dates.push(path);
            else if (isPlain(item) && isPlain(item) && !item.type && !item.ref) {
                collectMeta(item, path, refs, dates, uniques);
            }
            continue;
        }
        if (typeof def !== "object") continue;
        if (def.ref) refs[path] = def.ref;
        if (def.type === Date || def.type === "Date") dates.push(path);
        if (def.unique) uniques.push({ fields: [path], sparse: Boolean(def.sparse) });
        if (isSchema(def.type)) collectMeta(def.type.definition, path, refs, dates, uniques);
        else if (Array.isArray(def.type)) {
            const item = def.type[0];
            if (isSchema(item)) collectMeta(item.definition, path, refs, dates, uniques);
            else if (isPlain(item) && item.ref) refs[path] = item.ref;
            else if (isPlain(item) && !item.type && !item.ref) collectMeta(item, path, refs, dates, uniques);
        } else if (isPlain(def.type) && !def.ref) {
            collectMeta(def.type, path, refs, dates, uniques);
        } else if (isPlain(def) && def.type === undefined && !def.ref) {
            collectMeta(def, path, refs, dates, uniques);
        }
    }
};

const ensureSubIds = (definition, data) => {
    if (!data || typeof data !== "object") return;
    for (const [key, def] of Object.entries(definition || {})) {
        const value = data[key];
        if (value == null) continue;
        if (isSchema(def) && isPlain(value)) {
            if (def.options && def.options._id !== false && !value._id) value._id = newId();
            ensureSubIds(def.definition, value);
        } else if (Array.isArray(def) && Array.isArray(value)) {
            const item = def[0];
            for (const row of value) {
                if (!isPlain(row)) continue;
                if (isSchema(item)) {
                    if ((!item.options || item.options._id !== false) && !row._id) row._id = newId();
                    ensureSubIds(item.definition, row);
                } else if (isPlain(item)) {
                    if (!row._id) row._id = newId();
                    ensureSubIds(item, row);
                }
            }
        } else if (isPlain(def) && Array.isArray(def.type) && Array.isArray(value)) {
            const item = def.type[0];
            for (const row of value) {
                if (!isPlain(row)) continue;
                if (!row._id) row._id = newId();
                if (isSchema(item)) ensureSubIds(item.definition, row);
                else if (isPlain(item)) ensureSubIds(item, row);
            }
        } else if (isPlain(def) && !def.type && !def.ref && isPlain(value)) {
            ensureSubIds(def, value);
        }
    }
};

const reviveDates = (data, paths) => {
    if (!data) return data;
    for (const path of paths) {
        const parts = path.split(".");
        const apply = (obj, idx) => {
            if (obj == null) return;
            const part = parts[idx];
            if (idx === parts.length - 1) {
                if (Array.isArray(obj)) {
                    obj.forEach((item) => {
                        if (item && item[part] && !(item[part] instanceof Date)) {
                            const d = new Date(item[part]);
                            if (!Number.isNaN(d.getTime())) item[part] = d;
                        }
                    });
                } else if (obj[part] && !(obj[part] instanceof Date)) {
                    const d = new Date(obj[part]);
                    if (!Number.isNaN(d.getTime())) obj[part] = d;
                }
                return;
            }
            const next = obj[part];
            if (Array.isArray(next)) next.forEach((item) => apply(item, idx + 1));
            else apply(next, idx + 1);
        };
        apply(data, 0);
    }
    if (data.createdAt && !(data.createdAt instanceof Date)) data.createdAt = new Date(data.createdAt);
    if (data.updatedAt && !(data.updatedAt instanceof Date)) data.updatedAt = new Date(data.updatedAt);
    return data;
};

const serialize = (value) => {
    if (value == null) return value;
    if (value instanceof Date) return value.toISOString();
    if (value instanceof ObjectId) return String(value);
    if (Array.isArray(value)) return value.map(serialize);
    if (typeof value === "object") {
        if (value._bsontype === "ObjectId") return String(value);
        const out = {};
        for (const [key, item] of Object.entries(value)) {
            if (typeof item === "function" || key.startsWith("__") || key === "__v") continue;
            out[key] = serialize(item);
        }
        return out;
    }
    return value;
};

const hiddenFields = (schema) => {
    const hidden = [];
    for (const [key, def] of Object.entries(schema.definition || {})) {
        if (def && def.select === false) hidden.push(key);
    }
    return hidden;
};

const applySelect = (doc, select, schema, populatePaths = []) => {
    if (!doc) return doc;
    const hidden = hiddenFields(schema);
    let next = { ...doc };
    if (select) {
        const parts = String(select).split(/\s+/).filter(Boolean);
        const plus = parts.filter((part) => part.startsWith("+")).map((part) => part.slice(1));
        const minus = parts.filter((part) => part.startsWith("-")).map((part) => part.slice(1));
        const only = parts.filter((part) => !part.startsWith("+") && !part.startsWith("-"));
        if (only.length) {
            const keep = new Set(["_id", ...only, ...populatePaths]);
            next = Object.fromEntries(Object.entries(next).filter(([key]) => keep.has(key)));
        }
        for (const field of minus) delete next[field];
        for (const field of hidden) {
            if (!plus.includes(field)) delete next[field];
        }
        return next;
    }
    for (const field of hidden) delete next[field];
    return next;
};

const stringifyDeep = (value) => {
    if (value instanceof ObjectId) return String(value);
    if (Array.isArray(value)) return value.map(stringifyDeep);
    if (value && typeof value === "object" && !(value instanceof Date) && !(value instanceof RegExp)) {
        const out = {};
        for (const [key, item] of Object.entries(value)) out[key] = stringifyDeep(item);
        return out;
    }
    return value;
};

const normalizeFilter = (filter) => stringifyDeep(clone(filter || {}));

const setPath = (obj, path, value, unset = false) => {
    const parts = String(path).split(".");
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i += 1) {
        const part = parts[i];
        if (cur[part] == null || typeof cur[part] !== "object") cur[part] = /^\d+$/.test(parts[i + 1]) ? [] : {};
        cur = cur[part];
    }
    const last = parts[parts.length - 1];
    if (unset) delete cur[last];
    else cur[last] = value;
};

const applyUpdate = (doc, update = {}, { inserting = false } = {}) => {
    const next = clone(doc);
    const hasOps = Object.keys(update).some((key) => key.startsWith("$"));
    if (!hasOps) {
        Object.assign(next, update);
        return next;
    }
    if (update.$set) {
        for (const [path, value] of Object.entries(update.$set)) setPath(next, path, value);
    }
    if (update.$unset) {
        for (const path of Object.keys(update.$unset)) setPath(next, path, undefined, true);
    }
    if (update.$inc) {
        for (const [path, value] of Object.entries(update.$inc)) {
            const cur = Number(getPath(next, path)) || 0;
            setPath(next, path, cur + Number(value));
        }
    }
    if (update.$max) {
        for (const [path, value] of Object.entries(update.$max)) {
            const cur = getPath(next, path);
            if (cur == null || Number(value) > Number(cur)) setPath(next, path, value);
        }
    }
    if (inserting && update.$setOnInsert) {
        for (const [path, value] of Object.entries(update.$setOnInsert)) {
            if (getPath(next, path) === undefined) setPath(next, path, value);
        }
    }
    return next;
};

const duplicateError = (field, value) => {
    const err = new Error(`Duplicate value for ${field}`);
    err.code = 11000;
    err.keyValue = { [field]: value };
    return err;
};

const touchCache = (collection) => {
    cache.invalidate(`${collection}:`);
    if (collection === "permissions") cache.invalidate("perm:");
    if (["leads", "bookings", "paymentrecords", "leadfollowups", "drivers", "vehicles", "customers", "vendors"].includes(collection)) {
        cache.invalidate("dashboard:");
        cache.invalidate("accounts:");
    }
};

const asDuplicate = (error) => {
    if (!error || error.code !== "23505") return error;
    const err = new Error("Duplicate value");
    err.code = 11000;
    err.keyValue = {};
    return err;
};

const withWriteLock = async (collection, fn) => {
    const client = await getPool().connect();
    try {
        await client.query("BEGIN");
        const result = await fn(client);
        await client.query("COMMIT");
        touchCache(collection);
        return result;
    } catch (error) {
        try {
            await client.query("ROLLBACK");
        } catch {
            // ignore rollback failure
        }
        throw asDuplicate(error);
    } finally {
        client.release();
    }
};

class Document {
    constructor(model, data, { isNew = false } = {}) {
        this.__model = model;
        this.__isNew = isNew;
        this.__original = clone(data);
        Object.assign(this, clone(data));
        walkArrays(this);
        for (const [name, fn] of Object.entries(model.schema.methods || {})) {
            this[name] = fn.bind(this);
        }
        Object.defineProperty(this, "id", {
            enumerable: false,
            get() {
                return this._id != null ? String(this._id) : undefined;
            },
        });
    }
    isModified(path) {
        if (this.__isNew) {
            if (!path) return true;
            return this[path] !== undefined;
        }
        if (!path) return JSON.stringify(serialize(this.toObject())) !== JSON.stringify(serialize(this.__original));
        return JSON.stringify(serialize(this[path])) !== JSON.stringify(serialize(this.__original?.[path]));
    }
    toObject() {
        const out = {};
        for (const [key, value] of Object.entries(this)) {
            if (key.startsWith("__") || typeof value === "function") continue;
            out[key] = clone(value);
        }
        return out;
    }
    toJSON() {
        return this.toObject();
    }
    async save() {
        await this.__model._saveDocument(this);
        return this;
    }
    async populate(path, select) {
        const specs = Array.isArray(path) ? path : [{ path, select }];
        for (const spec of specs) {
            if (typeof spec === "string") await populateDocs([this], this.__model, spec);
            else await populateDocs([this], this.__model, spec.path, spec.select, spec.populate);
        }
        return this;
    }
}

class Query {
    constructor(model, filter = {}, one = false) {
        this.model = model;
        this.filter = filter || {};
        this.one = one;
        this._select = "";
        this._populate = [];
        this._sort = null;
        this._skip = 0;
        this._limit = 0;
        this._lean = false;
    }
    select(sel) {
        this._select = sel || "";
        return this;
    }
    populate(path, select) {
        if (Array.isArray(path)) {
            for (const item of path) this.populate(item);
            return this;
        }
        if (path && typeof path === "object") {
            this._populate.push({ path: path.path, select: path.select, populate: path.populate });
        } else {
            this._populate.push({ path, select });
        }
        return this;
    }
    sort(spec) {
        this._sort = spec;
        return this;
    }
    skip(n) {
        this._skip = Number(n) || 0;
        return this;
    }
    limit(n) {
        this._limit = Number(n) || 0;
        return this;
    }
    lean() {
        this._lean = true;
        return this;
    }
    async distinct(field) {
        const values = await this.model._distinct(this.filter, field);
        return values;
    }
    async exec() {
        loadModels();
        const found = await this.model._find(this.filter, {
            sort: this._sort,
            skip: this._skip,
            limit: this.one ? 1 : this._limit,
            one: this.one,
        });
        let rows = found.rows;
        if (!found.pagedInSql) {
            if (this._sort) rows = sortRows(rows, this._sort);
            if (this._skip) rows = rows.slice(this._skip);
            const cap = this.one ? 1 : this._limit;
            if (cap) rows = rows.slice(0, cap);
        }
        if (!this.one && !this._limit && rows.length > 10000) {
            throw new Error(`Query on ${this.model.collectionName} returned too many rows; add a limit`);
        }
        const populatePaths = this._populate.map((item) => String(item.path).split(".")[0]);
        const prepared = rows.map((row) => clone(row));
        for (const pop of this._populate) {
            await populateDocs(prepared, this.model, pop.path, pop.select, pop.populate);
        }
        const selected = prepared.map((row) => applySelect(row, this._select, this.model.schema, populatePaths));
        const docs = selected.map((row) => {
            walkArrays(row);
            return this._lean ? row : new Document(this.model, row);
        });
        return this.one ? docs[0] || null : docs;
    }
    then(resolve, reject) {
        return this.exec().then(resolve, reject);
    }
    catch(reject) {
        return this.exec().catch(reject);
    }
}

let modelsLoaded = false;
const loadModels = () => {
    if (modelsLoaded) return;
    modelsLoaded = true;
    const fs = require("fs");
    const path = require("path");
    const dir = path.join(__dirname, "..", "models");
    for (const file of fs.readdirSync(dir)) {
        if (file.endsWith(".js")) require(path.join(dir, file));
    }
};

async function populateDocs(docs, model, path, select, nested) {
    loadModels();
    if (!docs || !docs.length || !path) return;
    const pathStr = String(path);
    const refName = (model && model.refs[pathStr]) || (model && model.refs[pathStr.split(".").pop()]) || "";
    const Ref = registry[refName];
    if (!Ref) return;

    const ids = new Set();
    const collect = (obj, parts) => {
        if (obj == null) return;
        if (!parts.length) {
            if (Array.isArray(obj)) {
                obj.forEach((item) => {
                    if (item == null) return;
                    ids.add(String(item._id || item));
                });
            } else ids.add(String(obj._id || obj));
            return;
        }
        const [head, ...rest] = parts;
        const next = obj[head];
        if (Array.isArray(next) && rest.length) next.forEach((item) => collect(item, rest));
        else collect(next, rest);
    };
    const parts = pathStr.split(".");
    docs.forEach((doc) => collect(doc, parts));
    const idList = [...ids].filter((id) => id && id !== "undefined" && id !== "null");
    if (!idList.length) return;

    const related = await Ref.find({ _id: { $in: idList } }).select(select || "");
    const map = new Map(related.map((row) => [String(row._id), row]));

    const assign = (obj, segs) => {
        if (obj == null) return;
        if (segs.length === 1) {
            const key = segs[0];
            const cur = obj[key];
            if (Array.isArray(cur)) {
                obj[key] = cur.map((id) => map.get(String(id && id._id ? id._id : id)) || id);
                attachArrayId(obj[key]);
            } else if (cur != null) {
                obj[key] = map.get(String(cur._id || cur)) || cur;
            }
            return;
        }
        const [head, ...rest] = segs;
        const next = obj[head];
        if (Array.isArray(next)) next.forEach((item) => assign(item, rest));
        else assign(next, rest);
    };
    docs.forEach((doc) => assign(doc, parts));

    if (nested) {
        const populated = [];
        docs.forEach((doc) => {
            const value = getPath(doc, pathStr);
            if (Array.isArray(value)) populated.push(...value.filter((item) => item && typeof item === "object"));
            else if (value && typeof value === "object") populated.push(value);
        });
        const nestedList = Array.isArray(nested) ? nested : [nested];
        for (const item of nestedList) {
            if (typeof item === "string") await populateDocs(populated, Ref, item);
            else await populateDocs(populated, Ref, item.path, item.select, item.populate);
        }
    }
}

const plural = (name) => {
    const special = {
        User: "users",
        Company: "companies",
        CarCategory: "carcategories",
        TripType: "triptypes",
        VendorType: "vendortypes",
        ApiSettings: "apisettings",
        PaymentRecord: "paymentrecords",
        LeadActivityLog: "leadactivitylogs",
        LeadFollowUp: "leadfollowups",
        FeedbackType: "feedbacktypes",
        LeadFeedback: "leadfeedbacks",
        QuotationCommunication: "quotationcommunications",
        InvoiceCommunication: "invoicecommunications",
        NotificationPreference: "notificationpreferences",
        LedgerEntry: "ledgerentries",
        CashBookOpening: "cashbookopenings",
    };
    if (special[name]) return special[name];
    return `${String(name).toLowerCase()}s`;
};

class Model {
    constructor(name, schema, collection) {
        this.modelName = name;
        this.schema = schema;
        this.collectionName = collection;
        this.collection = {
            name: collection,
            updateOne: (filter, update, options) => this.updateOne(filter, update, options),
            updateMany: (filter, update) => this.updateMany(filter, update),
            find: (filter) => this.find(filter),
        };
        this.refs = {};
        this.datePaths = [];
        this.uniques = [];
        collectMeta(schema.definition, "", this.refs, this.datePaths, this.uniques);
        for (const index of schema.indexes || []) {
            if (index.options && index.options.unique) {
                this.uniques.push({ fields: Object.keys(index.fields || {}), sparse: Boolean(index.options.sparse) });
            }
        }
        if (schema.options && schema.options.timestamps) {
            this.datePaths.push("createdAt", "updatedAt");
        }
    }
    _hydrate(row) {
        const data = reviveDates({ ...(row.data || {}), _id: row.id }, this.datePaths);
        walkArrays(data);
        return data;
    }
    async _all() {
        const table = assertTable(this.collectionName);
        const counted = await getPool().query(`SELECT COUNT(*)::int AS n FROM ${table}`);
        if ((counted.rows[0]?.n || 0) > 20000) {
            throw new Error(`Refusing full scan of ${table}; add a filter`);
        }
        const { rows } = await getPool().query(`SELECT id, data FROM ${table}`);
        return rows.map((row) => this._hydrate(row));
    }
    async _find(filter = {}, options = {}) {
        const table = assertTable(this.collectionName);
        const normalized = normalizeFilter(filter);
        const compiled = compileFilter(normalized);
        const params = [...compiled.params];
        let sql = `SELECT id, data FROM ${table} WHERE ${compiled.sql}`;
        let pagedInSql = false;
        const order = options.sort ? orderBySql(options.sort) : "";
        const canPage = compiled.complete && (!options.sort || order !== null);
        if (canPage) {
            if (order) sql += order;
            const limit = options.one ? 1 : Number(options.limit) || 0;
            const skip = options.one ? 0 : Number(options.skip) || 0;
            if (limit > 0) {
                params.push(limit);
                sql += ` LIMIT $${params.length}`;
            }
            if (skip > 0) {
                params.push(skip);
                sql += ` OFFSET $${params.length}`;
            }
            pagedInSql = true;
        } else if (!compiled.complete) {
            const counted = await getPool().query(`SELECT COUNT(*)::int AS n FROM ${table} WHERE ${compiled.sql}`, compiled.params);
            if ((counted.rows[0]?.n || 0) > 20000) {
                throw new Error(`Filter on ${table} is too broad for an in-memory scan`);
            }
        }
        const { rows } = await getPool().query(sql, params);
        let docs = rows.map((row) => this._hydrate(row));
        if (!compiled.complete) docs = docs.filter((row) => matchDoc(row, normalized));
        return { rows: docs, pagedInSql };
    }
    async _query(filter = {}) {
        const found = await this._find(filter);
        return found.rows;
    }
    async _distinct(filter = {}, field) {
        const normalized = normalizeFilter(filter);
        const compiled = compileFilter(normalized);
        if (compiled.complete && (field === "_id" || (isSafePath(field) && !String(field).includes(".")))) {
            const table = assertTable(this.collectionName);
            const expr = field === "_id" ? "id" : textExpr(field);
            const { rows } = await getPool().query(
                `SELECT DISTINCT ${expr} AS value FROM ${table} WHERE ${compiled.sql} AND ${expr} IS NOT NULL`,
                compiled.params
            );
            return rows.map((row) => row.value);
        }
        const rows = await this._query(filter);
        const values = [];
        for (const row of rows) {
            const value = getPath(row, field);
            if (value === undefined) continue;
            if (!values.some((item) => String(item) === String(value))) values.push(value);
        }
        return values;
    }
    async _assertUnique(data, client) {
        const db = client || getPool();
        const table = assertTable(this.collectionName);
        for (const rule of this.uniques) {
            const values = rule.fields.map((field) => getPath(data, field));
            const empty = values.some((value) => value == null || value === "");
            if (rule.sparse && empty) continue;
            if (values.some((value) => value == null || value === "")) continue;
            if (rule.fields.some((field) => !isSafePath(field))) {
                throw new Error("Unsafe unique field");
            }
            const params = [];
            const clauses = rule.fields.map((field, idx) => {
                params.push(String(values[idx]));
                return `${textExpr(field)} = $${params.length}`;
            });
            params.push(String(data._id || ""));
            const found = await db.query(
                `SELECT id FROM ${table} WHERE ${clauses.join(" AND ")} AND id <> $${params.length} LIMIT 1`,
                params
            );
            if (found.rows.length) throw duplicateError(rule.fields.join("+"), values.length === 1 ? values[0] : values);
        }
    }
    async _upsert(data, client) {
        const id = String(data._id);
        const payload = { ...data };
        delete payload._id;
        const db = client || getPool();
        await db.query(
            `INSERT INTO ${this.collectionName} (id, data, created_at, updated_at)
             VALUES ($1, $2::jsonb, NOW(), NOW())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
            [id, JSON.stringify(payload)]
        );
    }
    async _saveDocument(doc) {
        for (const hook of this.schema.hooks.validate || []) await hook.call(doc);
        for (const hook of this.schema.hooks.save || []) await hook.call(doc);
        let data = castDoc(this.schema, doc.toObject());
        data = applyDefaults(this.schema, data);
        data._id = String(data._id || newId());
        const hidden = hiddenFields(this.schema);
        ensureSubIds(this.schema.definition, data);
        const now = new Date().toISOString();
        if (this.schema.options.timestamps) {
            if (!data.createdAt) data.createdAt = doc.__isNew ? now : data.createdAt || now;
            data.updatedAt = now;
        }
        await withWriteLock(this.collectionName, async (client) => {
            if (!doc.__isNew) {
                const existing = await client.query(
                    `SELECT data FROM ${assertTable(this.collectionName)} WHERE id = $1 FOR UPDATE`,
                    [data._id]
                );
                const stored = existing.rows[0]?.data || {};
                for (const field of hidden) {
                    if (data[field] === undefined && stored[field] !== undefined) {
                        data[field] = stored[field];
                    }
                }
            }
            await this._assertUnique(data, client);
            await this._upsert(serialize(data), client);
        });
        const hydrated = reviveDates(clone(data), this.datePaths);
        Object.keys(doc).forEach((key) => {
            if (!key.startsWith("__")) delete doc[key];
        });
        Object.assign(doc, hydrated);
        walkArrays(doc);
        doc.__original = clone(doc.toObject());
        doc.__isNew = false;
        doc._id = data._id;
        if (data.createdAt) doc.createdAt = new Date(data.createdAt);
        if (data.updatedAt) doc.updatedAt = new Date(data.updatedAt);
    }
    find(filter = {}) {
        return new Query(this, filter, false);
    }
    findOne(filter = {}) {
        return new Query(this, filter, true);
    }
    findById(id) {
        if (id == null || id === "") return new Query(this, { _id: "__none__" }, true);
        return new Query(this, { _id: String(stringifyId(id._id || id)) }, true);
    }
    async create(payload) {
        const rows = Array.isArray(payload) ? payload : [payload];
        const created = [];
        for (const row of rows) {
            const data = applyDefaults(this.schema, clone(row) || {});
            data._id = String(data._id || newId());
            const doc = new Document(this, data, { isNew: true });
            await doc.save();
            created.push(doc);
        }
        return Array.isArray(payload) ? created : created[0];
    }
    async insertMany(rows) {
        return this.create(rows);
    }
    async countDocuments(filter = {}) {
        const normalized = normalizeFilter(filter);
        const compiled = compileFilter(normalized);
        if (compiled.complete) {
            const { rows } = await getPool().query(
                `SELECT COUNT(*)::int AS n FROM ${assertTable(this.collectionName)} WHERE ${compiled.sql}`,
                compiled.params
            );
            return rows[0]?.n || 0;
        }
        const rows = await this._query(filter);
        return rows.length;
    }
    async exists(filter = {}) {
        const found = await this._find(filter, { one: true, limit: 1 });
        const row = found.rows[0];
        return row ? { _id: row._id } : null;
    }
    async updateOne(filter, update, options = {}) {
        return withWriteLock(this.collectionName, async (client) => {
            const matches = (await this._query(filter)).slice(0, 1);
            if (!matches.length) {
                if (!options.upsert) return { matchedCount: 0, modifiedCount: 0, upsertedCount: 0 };
                let data = applyDefaults(this.schema, {});
                const plain = normalizeFilter(filter);
                for (const [key, value] of Object.entries(plain)) {
                    if (!key.startsWith("$") && (typeof value !== "object" || value == null || value instanceof Date)) {
                        setPath(data, key, value);
                    }
                }
                data = applyUpdate(data, update, { inserting: true });
                data._id = String(data._id || newId());
                if (this.schema.options.timestamps) {
                    const now = new Date().toISOString();
                    data.createdAt = data.createdAt || now;
                    data.updatedAt = now;
                }
                ensureSubIds(this.schema.definition, data);
                await this._assertUnique(data, client);
                await this._upsert(serialize(data), client);
                return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1, upsertedId: data._id };
            }
            const next = applyUpdate(matches[0], update);
            next._id = String(matches[0]._id);
            if (this.schema.options.timestamps) next.updatedAt = new Date().toISOString();
            await this._assertUnique(next, client);
            await this._upsert(serialize(next), client);
            return { matchedCount: 1, modifiedCount: 1, upsertedCount: 0 };
        });
    }
    async updateMany(filter, update) {
        return withWriteLock(this.collectionName, async (client) => {
            const matches = await this._query(filter);
            for (const row of matches) {
                const next = applyUpdate(row, update);
                next._id = String(row._id);
                if (this.schema.options.timestamps) next.updatedAt = new Date().toISOString();
                await this._upsert(serialize(next), client);
            }
            return { matchedCount: matches.length, modifiedCount: matches.length };
        });
    }
    async findOneAndUpdate(filter, update, options = {}) {
        return withWriteLock(this.collectionName, async (client) => {
            let matches = await this._query(filter);
            let current = matches[0] || null;
            if (!current && options.upsert) {
                let data = applyDefaults(this.schema, {});
                data = applyUpdate(data, update, { inserting: true });
                data._id = String(data._id || newId());
                ensureSubIds(this.schema.definition, data);
                await this._upsert(serialize(data), client);
                current = data;
                const fresh = await this.findById(data._id);
                return fresh;
            }
            if (!current) return null;
            const previous = clone(current);
            const next = applyUpdate(current, update);
            next._id = String(current._id);
            if (this.schema.options.timestamps) next.updatedAt = new Date().toISOString();
            await this._upsert(serialize(next), client);
            if (options.returnDocument === "after" || options.new) {
                return new Document(this, reviveDates(clone(next), this.datePaths));
            }
            return new Document(this, previous);
        });
    }
    findByIdAndUpdate(id, update, options = {}) {
        return this.findOneAndUpdate({ _id: String(stringifyId(id && id._id ? id._id : id)) }, update, options);
    }
    async findOneAndDelete(filter) {
        const doc = await this.findOne(filter);
        if (!doc) return null;
        await this.deleteOne({ _id: doc._id });
        return doc;
    }
    async findByIdAndDelete(id) {
        return this.findOneAndDelete({ _id: String(stringifyId(id && id._id ? id._id : id)) });
    }
    async deleteOne(filter) {
        const doc = await this.findOne(filter).lean();
        if (!doc) return { deletedCount: 0 };
        await getPool().query(`DELETE FROM ${assertTable(this.collectionName)} WHERE id = $1`, [String(doc._id)]);
        touchCache(this.collectionName);
        return { deletedCount: 1 };
    }
    async deleteMany(filter = {}) {
        const normalized = normalizeFilter(filter);
        const compiled = compileFilter(normalized);
        if (compiled.complete) {
            const result = await getPool().query(
                `DELETE FROM ${assertTable(this.collectionName)} WHERE ${compiled.sql}`,
                compiled.params
            );
            touchCache(this.collectionName);
            return { deletedCount: result.rowCount || 0 };
        }
        const docs = await this.find(filter).lean();
        for (const doc of docs) {
            await getPool().query(`DELETE FROM ${assertTable(this.collectionName)} WHERE id = $1`, [String(doc._id)]);
        }
        touchCache(this.collectionName);
        return { deletedCount: docs.length };
    }
    aggregate(pipeline) {
        loadModels();
        const promise = runPipeline(this.collectionName, pipeline, async (name, match) => {
            const model = collectionToModel[name];
            if (match && Object.keys(match).length) {
                if (model) return model._query(match);
            }
            if (model) return model._all();
            const table = assertTable(name);
            const { rows } = await getPool().query(`SELECT id, data FROM ${table}`);
            return rows.map((row) => ({ ...(row.data || {}), _id: row.id }));
        });
        return {
            then: (resolve, reject) => promise.then(resolve, reject),
            catch: (reject) => promise.catch(reject),
            toArray: () => promise,
        };
    }
}

const model = (name, schema) => {
    if (registry[name] && !schema) return registry[name];
    if (!schema) throw new Error(`Model ${name} is not registered`);
    const instance = new Model(name, schema, plural(name));
    registry[name] = instance;
    collectionToModel[instance.collectionName] = instance;
    return instance;
};

const connection = {
    collection: (name) => {
        const found = collectionToModel[name];
        return {
            updateOne: (filter, update, options) =>
                found ? found.updateOne(filter, update, options) : Promise.resolve({ modifiedCount: 0 }),
            updateMany: (filter, update) =>
                found ? found.updateMany(filter, update) : Promise.resolve({ modifiedCount: 0 }),
            find: (filter) => (found ? found.find(filter) : []),
            findOne: async (filter) => (found ? found.findOne(filter).lean() : null),
            aggregate: (pipeline) =>
                found
                    ? found.aggregate(pipeline)
                    : Object.assign(Promise.resolve([]), { toArray: async () => [] }),
            countDocuments: async (filter) => (found ? found.countDocuments(filter) : 0),
            insertOne: async (doc) => {
                if (!found) return null;
                const created = await found.create(doc);
                return { insertedId: created._id };
            },
            indexes: async () => [],
            dropIndex: async () => {},
            createIndex: async () => {},
        };
    },
};

const connect = async () => {
    await connectPg();
    loadModels();
};
const disconnect = async () => {
    await closePool();
};

module.exports = {
    Schema,
    model,
    Types,
    connection,
    models: registry,
    connect,
    disconnect,
};
