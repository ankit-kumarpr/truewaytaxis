const { compileFilter, textExpr, assertTable, isSafePath } = require("./sqlFilter");

const groupExpr = (idExpr) => {
    if (idExpr == null) return { sql: "NULL", alias: "_id" };
    if (typeof idExpr === "string" && idExpr.startsWith("$") && isSafePath(idExpr.slice(1))) {
        return { sql: textExpr(idExpr.slice(1)), alias: "_id" };
    }
    if (idExpr && typeof idExpr === "object" && idExpr.$dateToString) {
        const dateExpr = idExpr.$dateToString.date;
        const format = idExpr.$dateToString.format || "%Y-%m-%d";
        if (typeof dateExpr !== "string" || !dateExpr.startsWith("$") || !isSafePath(dateExpr.slice(1))) return null;
        if (format !== "%Y-%m-%d" && format !== "%Y-%m-%dT%H:%M") return null;
        const text = textExpr(dateExpr.slice(1));
        const pattern = format === "%Y-%m-%d" ? "YYYY-MM-DD" : 'YYYY-MM-DD"T"HH24:MI';
        return {
            sql: `CASE WHEN ${text} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN to_char((${text})::timestamptz AT TIME ZONE 'UTC', '${pattern}') ELSE '' END`,
            alias: "_id",
        };
    }
    return null;
};

const sumExpr = (spec) => {
    if (spec === 1) return "1";
    if (typeof spec === "string" && spec.startsWith("$") && isSafePath(spec.slice(1))) {
        return `COALESCE(NULLIF(${textExpr(spec.slice(1))}, ''), '0')::numeric`;
    }
    return null;
};

const canSqlAggregate = (pipeline = []) => {
    const stages = [...pipeline];
    if (!stages.length) return false;
    let i = 0;
    if (stages[i] && stages[i].$match) i += 1;
    if (stages[i] && stages[i].$count) return i === stages.length - 1;
    if (!stages[i] || !stages[i].$group) return false;
    const group = stages[i].$group;
    if (!groupExpr(group._id)) return false;
    for (const [field, op] of Object.entries(group)) {
        if (field === "_id") continue;
        if (!op || op.$sum === undefined || sumExpr(op.$sum) == null) return false;
    }
    i += 1;
    while (i < stages.length) {
        const stage = stages[i];
        if (stage.$sort || stage.$limit || stage.$skip || stage.$project) {
            i += 1;
            continue;
        }
        return false;
    }
    return true;
};

const trySqlAggregate = async (collection, pipeline, query) => {
    if (!canSqlAggregate(pipeline)) return null;
    const table = assertTable(collection);
    const stages = [...pipeline];
    let idx = 0;
    let where = "TRUE";
    let params = [];
    if (stages[idx] && stages[idx].$match) {
        const compiled = compileFilter(stages[idx].$match, params);
        if (!compiled.complete) return null;
        where = compiled.sql;
        params = compiled.params;
        idx += 1;
    }

    if (stages[idx] && stages[idx].$count) {
        const { rows } = await query(`SELECT COUNT(*)::int AS n FROM ${table} WHERE ${where}`, params);
        return [{ [stages[idx].$count]: rows[0]?.n || 0 }];
    }

    const group = stages[idx].$group;
    const grouped = groupExpr(group._id);
    const select = [`${grouped.sql} AS "_id"`];
    for (const [field, op] of Object.entries(group)) {
        if (field === "_id") continue;
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(field)) return null;
        select.push(`COALESCE(SUM(${sumExpr(op.$sum)}), 0) AS "${field}"`);
    }
    idx += 1;

    let sql = `SELECT ${select.join(", ")} FROM ${table} WHERE ${where} GROUP BY 1`;
    let sortStage = null;
    let skip = 0;
    let limit = 0;
    for (; idx < stages.length; idx += 1) {
        const stage = stages[idx];
        if (stage.$sort) sortStage = stage.$sort;
        else if (stage.$skip) skip = Number(stage.$skip) || 0;
        else if (stage.$limit) limit = Number(stage.$limit) || 0;
    }

    const { rows } = await query(sql, params);
    let out = rows.map((row) => {
        const item = { _id: row._id };
        for (const field of Object.keys(group)) {
            if (field === "_id") continue;
            item[field] = Number(row[field]) || 0;
        }
        return item;
    });

    if (sortStage) {
        const entries = Object.entries(sortStage);
        out.sort((a, b) => {
            for (const [path, dir] of entries) {
                const av = path === "_id" ? a._id : a[path];
                const bv = path === "_id" ? b._id : b[path];
                if (av == null && bv == null) continue;
                if (av == null) return 1;
                if (bv == null) return -1;
                const c = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
                if (c) return dir < 0 ? -c : c;
            }
            return 0;
        });
    }
    if (skip) out = out.slice(skip);
    if (limit) out = out.slice(0, limit);
    return out;
};

module.exports = { trySqlAggregate, canSqlAggregate };
