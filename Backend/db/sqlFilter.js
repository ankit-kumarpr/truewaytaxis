const PATH_RE = /^[A-Za-z_][A-Za-z0-9_]*(\.([A-Za-z_][A-Za-z0-9_]*|\d+))*$/;
const DATE_FIELD_RE = /(^|\.)(createdAt|updatedAt|.*Date|.*At)$/;
const NUMBER_FIELD_RE = /(^|\.)(sortOrder|revisionNumber|amount|.*Amount|totalReceived|nextNumber|padLength)$/;

const isSafePath = (path) => path === "_id" || PATH_RE.test(String(path || ""));

const partsOf = (path) => String(path).split(".");

const textExpr = (path) => {
    if (path === "_id") return "id";
    const parts = partsOf(path);
    if (parts.length === 1) return `(data->>'${parts[0]}')`;
    return `(data#>>'{${parts.join(",")}}')`;
};

const jsonbExpr = (path) => {
    if (path === "_id") return "to_jsonb(id)";
    const parts = partsOf(path);
    if (parts.length === 1) return `(data->'${parts[0]}')`;
    return `(data#>'{${parts.join(",")}}')`;
};

const isOperatorObject = (cond) =>
    Boolean(cond) &&
    typeof cond === "object" &&
    !Array.isArray(cond) &&
    !(cond instanceof Date) &&
    !(cond instanceof RegExp) &&
    Object.keys(cond).some((key) => key.startsWith("$"));

const push = (params, value) => {
    params.push(value);
    return `$${params.length}`;
};

const asText = (value) => {
    if (value instanceof Date) return value.toISOString();
    if (typeof value === "boolean") return value ? "true" : "false";
    if (value == null) return null;
    return String(value);
};

const isDateValue = (value) =>
    value instanceof Date || (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value));

const isNumberValue = (value) => typeof value === "number" && Number.isFinite(value);

const likeEscape = (value) => String(value).replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");

const unescapeLiteral = (pattern) => {
    let out = "";
    for (let i = 0; i < pattern.length; i += 1) {
        const ch = pattern[i];
        if (ch === "\\") {
            if (i + 1 >= pattern.length) return null;
            const next = pattern[i + 1];
            if ("\\.^$|?*+()[]{}".includes(next)) {
                out += next;
                i += 1;
                continue;
            }
            return null;
        }
        if (".^$|?*+()[]{}".includes(ch)) return null;
        out += ch;
    }
    return out;
};

const analyzeLiteralRegex = (pattern) => {
    let body = String(pattern || "");
    let anchoredStart = false;
    let anchoredEnd = false;
    if (body.startsWith("^")) {
        anchoredStart = true;
        body = body.slice(1);
    }
    if (body.endsWith("$") && !body.endsWith("\\$")) {
        anchoredEnd = true;
        body = body.slice(0, -1);
    }
    const literal = unescapeLiteral(body);
    if (literal == null) return null;
    return { literal, anchoredStart, anchoredEnd };
};

const scalarEquals = (path, value, params) => {
    const text = textExpr(path);
    const json = jsonbExpr(path);
    if (value == null) {
        return `(${json} IS NULL OR ${json} = 'null'::jsonb)`;
    }
    const textParam = push(params, asText(value));
    let sql = `(${text} = ${textParam}`;
    if (typeof value === "boolean") {
        sql += ` OR ${json} = to_jsonb(${push(params, value)}::boolean)`;
    } else if (isNumberValue(value)) {
        sql += ` OR (${json} = to_jsonb(${push(params, value)}::numeric))`;
    }
    sql += ` OR (jsonb_typeof(${json}) = 'array' AND ${json} ? ${textParam}))`;
    return sql;
};

const compareSql = (path, op, value, params) => {
    const text = textExpr(path);
    const sqlOp = { $gt: ">", $gte: ">=", $lt: "<", $lte: "<=" }[op];
    if (isDateValue(value)) {
        const iso = value instanceof Date ? value.toISOString() : new Date(value).toISOString();
        const param = push(params, iso);
        return `(${text} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' AND (${text})::timestamptz ${sqlOp} ${param}::timestamptz)`;
    }
    if (isNumberValue(value) || (typeof value === "string" && value !== "" && Number.isFinite(Number(value)) && !/^\d{4}-\d{2}-\d{2}/.test(value))) {
        const param = push(params, Number(value));
        return `(${text} ~ '^-?[0-9]+(\\.[0-9]+)?$' AND (${text})::numeric ${sqlOp} ${param}::numeric)`;
    }
    const param = push(params, asText(value));
    return `(${text} IS NOT NULL AND ${text} ${sqlOp} ${param})`;
};

const regexSql = (path, raw, options, params) => {
    const pattern = raw instanceof RegExp ? raw.source : String(raw);
    const flags = options || (raw instanceof RegExp ? raw.flags : "") || "";
    const insensitive = String(flags).includes("i");
    const text = textExpr(path);
    const json = jsonbExpr(path);
    const literal = analyzeLiteralRegex(pattern);
    let predicate;
    if (literal) {
        const escaped = likeEscape(literal.literal);
        let like = escaped;
        if (!literal.anchoredStart) like = `%${like}`;
        if (!literal.anchoredEnd) like = `${like}%`;
        if (literal.anchoredStart && literal.anchoredEnd && !insensitive) {
            predicate = `${text} = ${push(params, literal.literal)}`;
        } else {
            const param = push(params, like);
            const op = insensitive ? "ILIKE" : "LIKE";
            predicate = `${text} ${op} ${param} ESCAPE '\\'`;
        }
    } else {
        const param = push(params, pattern);
        predicate = `${text} ${insensitive ? "~*" : "~"} ${param}`;
    }
    return `(${predicate} OR (jsonb_typeof(${json}) = 'array' AND EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(${json}) AS elem(value)
        WHERE elem.value ${insensitive ? "~*" : "~"} ${push(params, pattern)}
    )))`;
};

const inSql = (path, list, params, negate = false) => {
    const values = (Array.isArray(list) ? list : []).map(asText).filter((item) => item != null);
    if (!values.length) return negate ? "TRUE" : "FALSE";
    const text = textExpr(path);
    const json = jsonbExpr(path);
    const param = push(params, values);
    const hit = `(${text} = ANY(${param}::text[]) OR (jsonb_typeof(${json}) = 'array' AND ${json} ?| ${param}::text[]))`;
    if (!negate) return hit;
    return `(${json} IS NULL OR NOT ${hit})`;
};

const existsSql = (path, wanted) => {
    const json = jsonbExpr(path);
    return wanted ? `${json} IS NOT NULL` : `${json} IS NULL`;
};

const numericExpr = (expr, params) => {
    if (typeof expr === "number" && Number.isFinite(expr)) {
        return `${push(params, expr)}::numeric`;
    }
    if (typeof expr === "string" && expr.startsWith("$") && isSafePath(expr.slice(1))) {
        return `COALESCE(NULLIF(${textExpr(expr.slice(1))}, ''), '0')::numeric`;
    }
    if (!expr || typeof expr !== "object") return null;
    if (expr.$subtract && Array.isArray(expr.$subtract) && expr.$subtract.length === 2) {
        const left = numericExpr(expr.$subtract[0], params);
        const right = numericExpr(expr.$subtract[1], params);
        if (!left || !right) return null;
        return `(${left} - ${right})`;
    }
    if (expr.$ifNull && Array.isArray(expr.$ifNull) && expr.$ifNull.length === 2) {
        const left = numericExpr(expr.$ifNull[0], params);
        const right = numericExpr(expr.$ifNull[1], params);
        if (!left || !right) return null;
        return `COALESCE(${left}, ${right})`;
    }
    return null;
};

const compileExpr = (expr, params) => {
    if (!expr || typeof expr !== "object") return null;
    for (const op of ["$gt", "$gte", "$lt", "$lte", "$eq", "$ne"]) {
        if (!expr[op]) continue;
        const [leftRaw, rightRaw] = expr[op];
        const left = numericExpr(leftRaw, params);
        const right = numericExpr(rightRaw, params);
        if (!left || !right) return null;
        const sqlOp = { $gt: ">", $gte: ">=", $lt: "<", $lte: "<=", $eq: "=", $ne: "<>" }[op];
        return `(${left} ${sqlOp} ${right})`;
    }
    if (expr.$and && Array.isArray(expr.$and)) {
        const parts = [];
        for (const item of expr.$and) {
            const sql = compileExpr(item, params);
            if (!sql) return null;
            parts.push(sql);
        }
        return parts.length ? `(${parts.join(" AND ")})` : "TRUE";
    }
    return null;
};

const compileCondition = (path, cond, params) => {
    if (!isSafePath(path)) return null;
    if (cond instanceof RegExp) return regexSql(path, cond, cond.flags, params);
    if (!isOperatorObject(cond)) return scalarEquals(path, cond, params);

    const parts = [];
    if (cond.$eq !== undefined) parts.push(scalarEquals(path, cond.$eq, params));
    if (cond.$ne !== undefined) {
        if (cond.$ne == null) {
            const json = jsonbExpr(path);
            parts.push(`(${json} IS NOT NULL AND ${json} <> 'null'::jsonb)`);
        } else {
            parts.push(`NOT (${scalarEquals(path, cond.$ne, params)})`);
        }
    }
    if (cond.$in) parts.push(inSql(path, cond.$in, params, false));
    if (cond.$nin) parts.push(inSql(path, cond.$nin, params, true));
    for (const op of ["$gt", "$gte", "$lt", "$lte"]) {
        if (cond[op] !== undefined) parts.push(compareSql(path, op, cond[op], params));
    }
    if (cond.$exists !== undefined) parts.push(existsSql(path, Boolean(cond.$exists)));
    if (cond.$regex !== undefined) parts.push(regexSql(path, cond.$regex, cond.$options, params));
    if (cond.$size !== undefined) {
        const json = jsonbExpr(path);
        parts.push(`(jsonb_typeof(${json}) = 'array' AND jsonb_array_length(${json}) = ${push(params, Number(cond.$size) || 0)})`);
    }
    if (cond.$not !== undefined) {
        const inner = compileCondition(path, cond.$not, params);
        if (!inner) return null;
        parts.push(`NOT (${inner})`);
    }
    const known = new Set(["$eq", "$ne", "$in", "$nin", "$gt", "$gte", "$lt", "$lte", "$exists", "$regex", "$options", "$size", "$not"]);
    if (Object.keys(cond).some((key) => key.startsWith("$") && !known.has(key))) return null;
    if (!parts.length) return null;
    return parts.length === 1 ? parts[0] : `(${parts.join(" AND ")})`;
};

const compileFilter = (filter = {}, params = []) => {
    if (!filter || typeof filter !== "object" || Array.isArray(filter)) {
        return { sql: "TRUE", params, complete: true };
    }
    const clauses = [];
    let complete = true;

    if (filter.$and) {
        if (!Array.isArray(filter.$and)) complete = false;
        else {
            for (const item of filter.$and) {
                const nested = compileFilter(item, params);
                clauses.push(`(${nested.sql})`);
                if (!nested.complete) complete = false;
            }
        }
    }

    if (filter.$or) {
        if (!Array.isArray(filter.$or) || !filter.$or.length) {
            clauses.push("FALSE");
        } else {
            const branches = [];
            let orComplete = true;
            const snapshot = params.length;
            for (const item of filter.$or) {
                const nested = compileFilter(item, params);
                if (!nested.complete) orComplete = false;
                branches.push(`(${nested.sql})`);
            }
            if (orComplete) clauses.push(`(${branches.join(" OR ")})`);
            else {
                params.length = snapshot;
                complete = false;
            }
        }
    }

    if (filter.$nor) {
        if (!Array.isArray(filter.$nor)) complete = false;
        else {
            const branches = [];
            let norComplete = true;
            const snapshot = params.length;
            for (const item of filter.$nor) {
                const nested = compileFilter(item, params);
                if (!nested.complete) norComplete = false;
                branches.push(`(${nested.sql})`);
            }
            if (norComplete) clauses.push(`NOT (${branches.join(" OR ") || "FALSE"})`);
            else {
                params.length = snapshot;
                complete = false;
            }
        }
    }

    if (filter.$expr) {
        const exprSql = compileExpr(filter.$expr, params);
        if (exprSql) clauses.push(exprSql);
        else complete = false;
    }

    for (const [key, cond] of Object.entries(filter)) {
        if (key.startsWith("$")) continue;
        const sql = compileCondition(key, cond, params);
        if (!sql) {
            complete = false;
            continue;
        }
        clauses.push(sql);
    }

    return {
        sql: clauses.length ? clauses.join(" AND ") : "TRUE",
        params,
        complete,
    };
};

const normalizeSort = (spec) => {
    if (!spec) return [];
    if (typeof spec === "string") {
        return spec
            .split(/\s+/)
            .filter(Boolean)
            .map((part) => (part.startsWith("-") ? [part.slice(1), -1] : [part.replace(/^\+/, ""), 1]));
    }
    return Object.entries(spec);
};

const orderBySql = (spec) => {
    const entries = normalizeSort(spec);
    if (!entries.length) return "";
    const parts = [];
    for (const [path, dir] of entries) {
        if (!isSafePath(path)) return null;
        const direction = Number(dir) < 0 ? "DESC" : "ASC";
        const text = textExpr(path);
        const leaf = partsOf(path).pop();
        if (DATE_FIELD_RE.test(path) || DATE_FIELD_RE.test(leaf)) {
            parts.push(`CASE WHEN ${text} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN (${text})::timestamptz END ${direction} NULLS LAST`);
        } else if (NUMBER_FIELD_RE.test(path) || NUMBER_FIELD_RE.test(leaf)) {
            parts.push(`CASE WHEN ${text} ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (${text})::numeric END ${direction} NULLS LAST`);
        } else {
            parts.push(`${text} ${direction} NULLS LAST`);
        }
    }
    return parts.length ? ` ORDER BY ${parts.join(", ")}` : "";
};

const assertTable = (name) => {
    if (!/^[a-z][a-z0-9_]*$/.test(String(name || ""))) {
        throw new Error("Invalid collection name");
    }
    return name;
};

module.exports = {
    isSafePath,
    textExpr,
    jsonbExpr,
    compileFilter,
    orderBySql,
    assertTable,
};
