const { getPath, matchDoc } = require("./match");

const clone = (v) => JSON.parse(JSON.stringify(v, (_k, val) => (val instanceof Date ? val.toISOString() : val)));

const evalExpr = (doc, expr) => {
    if (expr == null) return expr;
    if (expr === "$$ROOT") return doc;
    if (typeof expr === "string" && expr.startsWith("$")) return getPath(doc, expr.slice(1));
    if (typeof expr !== "object" || expr instanceof Date || Array.isArray(expr)) return expr;
    if (expr.$toString) return String(evalExpr(doc, expr.$toString) ?? "");
    if (expr.$ifNull) {
        const [a, b] = expr.$ifNull;
        const v = evalExpr(doc, a);
        return v == null || v === "" ? evalExpr(doc, b) : v;
    }
    if (expr.$subtract) {
        const [a, b] = expr.$subtract;
        return (Number(evalExpr(doc, a)) || 0) - (Number(evalExpr(doc, b)) || 0);
    }
    if (expr.$gt) {
        const [a, b] = expr.$gt;
        return evalExpr(doc, a) > evalExpr(doc, b);
    }
    if (expr.$gte) {
        const [a, b] = expr.$gte;
        return evalExpr(doc, a) >= evalExpr(doc, b);
    }
    if (expr.$lt) {
        const [a, b] = expr.$lt;
        return evalExpr(doc, a) < evalExpr(doc, b);
    }
    if (expr.$lte) {
        const [a, b] = expr.$lte;
        return evalExpr(doc, a) <= evalExpr(doc, b);
    }
    if (expr.$eq) {
        const [a, b] = expr.$eq;
        return String(evalExpr(doc, a)) === String(evalExpr(doc, b));
    }
    if (expr.$ne) {
        const [a, b] = expr.$ne;
        const left = evalExpr(doc, a);
        const right = evalExpr(doc, b);
        if (right == null) return left != null;
        return String(left) !== String(right);
    }
    if (expr.$and) return expr.$and.every((x) => evalExpr(doc, x));
    if (expr.$cond) {
        const [c, t, f] = expr.$cond;
        return evalExpr(doc, c) ? evalExpr(doc, t) : evalExpr(doc, f);
    }
    if (expr.$dateToString) {
        const d = new Date(evalExpr(doc, expr.$dateToString.date));
        if (Number.isNaN(d.getTime())) return "";
        const fmt = expr.$dateToString.format || "%Y-%m-%d";
        const pad = (n) => String(n).padStart(2, "0");
        const y = d.getUTCFullYear();
        const m = pad(d.getUTCMonth() + 1);
        const day = pad(d.getUTCDate());
        const hh = pad(d.getUTCHours());
        const mm = pad(d.getUTCMinutes());
        if (fmt === "%Y-%m-%d") return `${y}-${m}-${day}`;
        if (fmt === "%Y-%m-%dT%H:%M") return `${y}-${m}-${day}T${hh}:${mm}`;
        return d.toISOString();
    }
    return expr;
};

const groupKey = (doc, idExpr) => {
    if (idExpr == null) return null;
    if (typeof idExpr === "string" && idExpr.startsWith("$")) return getPath(doc, idExpr.slice(1));
    if (typeof idExpr === "object") {
        const keys = Object.keys(idExpr);
        if (keys.some((key) => key.startsWith("$"))) return evalExpr(doc, idExpr);
        const out = {};
        for (const [k, v] of Object.entries(idExpr)) out[k] = evalExpr(doc, v);
        return out;
    }
    return idExpr;
};

const keyStr = (v) => JSON.stringify(v);

const applyGroup = (rows, spec) => {
    const map = new Map();
    for (const row of rows) {
        const id = groupKey(row, spec._id);
        const k = keyStr(id);
        if (!map.has(k)) {
            const acc = { _id: id };
            for (const [field, op] of Object.entries(spec)) {
                if (field === "_id") continue;
                if (op.$sum !== undefined) acc[field] = 0;
                else if (op.$first !== undefined) acc[field] = undefined;
                else if (op.$addToSet !== undefined) acc[field] = [];
                else acc[field] = null;
            }
            map.set(k, acc);
        }
        const acc = map.get(k);
        for (const [field, op] of Object.entries(spec)) {
            if (field === "_id") continue;
            if (op.$sum !== undefined) {
                const add = op.$sum === 1 ? 1 : Number(evalExpr(row, op.$sum)) || 0;
                acc[field] += add;
            } else if (op.$first !== undefined && acc[field] === undefined) {
                acc[field] = evalExpr(row, op.$first);
            } else if (op.$addToSet !== undefined) {
                const val = evalExpr(row, op.$addToSet);
                if (!acc[field].some((x) => keyStr(x) === keyStr(val))) acc[field].push(val);
            }
        }
    }
    return [...map.values()];
};

const applyProject = (row, spec) => {
    const out = {};
    const includeId = spec._id !== 0;
    if (includeId) out._id = row._id;
    for (const [field, expr] of Object.entries(spec)) {
        if (field === "_id") continue;
        if (expr === 1 || expr === true) out[field] = getPath(row, field);
        else if (expr === 0 || expr === false) continue;
        else out[field] = evalExpr(row, expr);
    }
    return out;
};

const sortRows = (rows, spec) => {
    const entries = Object.entries(spec || {});
    return [...rows].sort((a, b) => {
        for (const [path, dir] of entries) {
            const av = getPath(a, path);
            const bv = getPath(b, path);
            if (av == null && bv == null) continue;
            if (av == null) return 1;
            if (bv == null) return -1;
            const at = new Date(av).getTime();
            const bt = new Date(bv).getTime();
            let c = 0;
            if (!Number.isNaN(at) && !Number.isNaN(bt) && String(av).length > 8) c = at - bt;
            else if (typeof av === "number" && typeof bv === "number") c = av - bv;
            else c = String(av).localeCompare(String(bv));
            if (c) return dir < 0 ? -c : c;
        }
        return 0;
    });
};

const lookupForeign = async (rows, lookup, loadCollection) => {
    const keys = new Set();
    for (const row of rows) {
        const local = getPath(row, lookup.localField);
        if (Array.isArray(local)) local.forEach((item) => item != null && keys.add(String(item._id || item)));
        else if (local != null && local !== "") keys.add(String(local._id || local));
    }
    const values = [...keys];
    if (!values.length) return [];
    const field = lookup.foreignField === "_id" ? "_id" : lookup.foreignField;
    const match = field === "_id" ? { _id: { $in: values } } : { [field]: { $in: values } };
    return loadCollection(lookup.from, match);
};

const runPipeline = async (collection, pipeline, loadCollection) => {
    const { trySqlAggregate } = require("./sqlAggregate");
    const { getPool } = require("./pg");
    if (
        collection !== "__tmp" &&
        (!pipeline || !pipeline.length || pipeline.every((stage) => !stage.$lookup && !stage.$facet && !stage.$unwind && !stage.$addFields))
    ) {
        const sqlRows = await trySqlAggregate(collection, pipeline, (sql, params) => getPool().query(sql, params));
        if (sqlRows) return sqlRows;
    }

    const firstMatch = pipeline && pipeline[0] && pipeline[0].$match ? pipeline[0].$match : null;
    let rows = (await loadCollection(collection, firstMatch)).map(clone);
    const stages = firstMatch ? pipeline.slice(1) : pipeline || [];
    if (firstMatch) rows = rows.filter((r) => matchDoc(r, firstMatch));
    for (const stage of stages) {
        if (stage.$match) rows = rows.filter((r) => matchDoc(r, stage.$match));
        else if (stage.$lookup) {
            const foreign = await lookupForeign(rows, stage.$lookup, loadCollection);
            rows = rows.map((r) => {
                const local = getPath(r, stage.$lookup.localField);
                const matched = foreign.filter((f) => String(getPath(f, stage.$lookup.foreignField)) === String(local && local._id ? local._id : local));
                return { ...r, [stage.$lookup.as]: matched.map(clone) };
            });
        } else if (stage.$addFields) {
            rows = rows.map((r) => {
                const next = { ...r };
                for (const [k, expr] of Object.entries(stage.$addFields)) {
                    if (expr && expr.$arrayElemAt) {
                        const [arrExpr, idx] = expr.$arrayElemAt;
                        const arr = evalExpr(next, arrExpr) || [];
                        next[k] = arr[idx] || null;
                    } else next[k] = evalExpr(next, expr);
                }
                return next;
            });
        } else if (stage.$unwind) {
            const path = String(stage.$unwind).replace(/^\$/, "");
            const next = [];
            for (const r of rows) {
                const arr = getPath(r, path);
                if (!Array.isArray(arr) || !arr.length) continue;
                for (const item of arr) {
                    const copy = clone(r);
                    const parts = path.split(".");
                    let cur = copy;
                    for (let i = 0; i < parts.length - 1; i += 1) cur = cur[parts[i]];
                    cur[parts[parts.length - 1]] = item;
                    next.push(copy);
                }
            }
            rows = next;
        } else if (stage.$sort) rows = sortRows(rows, stage.$sort);
        else if (stage.$skip) rows = rows.slice(Number(stage.$skip) || 0);
        else if (stage.$limit) rows = rows.slice(0, Number(stage.$limit) || 0);
        else if (stage.$group) rows = applyGroup(rows, stage.$group);
        else if (stage.$project) rows = rows.map((r) => applyProject(r, stage.$project));
        else if (stage.$count) rows = [{ [stage.$count]: rows.length }];
        else if (stage.$facet) {
            const out = {};
            for (const [name, sub] of Object.entries(stage.$facet)) {
                out[name] = await runPipelineFromRows(rows, sub, loadCollection);
            }
            rows = [out];
        }
    }
    return rows;
};

const runPipelineFromRows = async (input, pipeline, loadCollection) => {
    let rows = input.map(clone);
    for (const stage of pipeline || []) {
        const wrapped = await runPipeline("__tmp", [stage], async (name, match) =>
            name === "__tmp" ? rows : loadCollection(name, match)
        );
        rows = wrapped;
    }
    return rows;
};

module.exports = { runPipeline, evalExpr, sortRows };
