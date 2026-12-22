const { stringifyId } = require("./ids");

const getPath = (obj, path) => {
    if (!path) return obj;
    const parts = String(path).split(".");
    let cur = obj;
    for (const part of parts) {
        if (cur == null) return undefined;
        cur = cur[part];
    }
    return cur;
};

const asTime = (value) => {
    if (value instanceof Date) return value.getTime();
    if (typeof value === "string" || typeof value === "number") {
        const t = new Date(value).getTime();
        return Number.isNaN(t) ? null : t;
    }
    return null;
};

const looseEq = (a, b) => {
    const left = stringifyId(a);
    const right = stringifyId(b);
    if (left == null && right == null) return true;
    if (left instanceof Date || right instanceof Date) {
        return asTime(left) === asTime(right);
    }
    if (typeof left === "object" || typeof right === "object") {
        try {
            return JSON.stringify(left) === JSON.stringify(right);
        } catch {
            return false;
        }
    }
    return String(left) === String(right) || left === right;
};

const containsValue = (value, expected) => {
    if (!Array.isArray(value)) return looseEq(value, expected);
    return value.some((item) => looseEq(item, expected));
};

const cmp = (a, b) => {
    const ta = asTime(a);
    const tb = asTime(b);
    if (ta != null && tb != null && (a instanceof Date || b instanceof Date || typeof a === "string" || typeof b === "string")) {
        if (typeof a !== "number" && typeof b !== "number") return ta - tb;
    }
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb) && a !== "" && b !== "") return na - nb;
    return String(a ?? "").localeCompare(String(b ?? ""));
};

const matchRegex = (value, cond) => {
    const pattern = cond.$regex instanceof RegExp ? cond.$regex.source : String(cond.$regex);
    const flags = cond.$options || (cond.$regex instanceof RegExp ? cond.$regex.flags : "");
    const re = new RegExp(pattern, flags);
    if (Array.isArray(value)) return value.some((v) => re.test(String(v ?? "")));
    return re.test(String(value ?? ""));
};

const matchOperators = (value, cond) => {
    if (cond.$eq !== undefined && !looseEq(value, cond.$eq)) return false;
    if (cond.$ne !== undefined) {
        if (cond.$ne == null) {
            if (value == null) return false;
        } else if (containsValue(value, cond.$ne)) {
            return false;
        }
    }
    if (cond.$in) {
        const list = cond.$in.map(stringifyId);
        const vals = Array.isArray(value) ? value.map(stringifyId) : [stringifyId(value)];
        if (!vals.some((v) => list.some((x) => looseEq(v, x)))) return false;
    }
    if (cond.$nin) {
        const list = cond.$nin.map(stringifyId);
        const vals = Array.isArray(value) ? value : [value];
        if (vals.some((v) => list.some((x) => looseEq(v, x)))) return false;
    }
    if (cond.$gt !== undefined && !(cmp(value, cond.$gt) > 0)) return false;
    if (cond.$gte !== undefined && !(cmp(value, cond.$gte) >= 0)) return false;
    if (cond.$lt !== undefined && !(cmp(value, cond.$lt) < 0)) return false;
    if (cond.$lte !== undefined && !(cmp(value, cond.$lte) <= 0)) return false;
    if (cond.$exists !== undefined) {
        const exists = value !== undefined;
        if (Boolean(cond.$exists) !== exists) return false;
    }
    if (cond.$regex !== undefined && !matchRegex(value, cond)) return false;
    if (cond.$not) return !matchValue(value, cond.$not);
    if (cond.$size !== undefined) {
        if (!Array.isArray(value) || value.length !== Number(cond.$size)) return false;
    }
    return true;
};

const isOperatorObject = (cond) =>
    cond &&
    typeof cond === "object" &&
    !Array.isArray(cond) &&
    !(cond instanceof Date) &&
    !(cond instanceof RegExp) &&
    Object.keys(cond).some((k) => k.startsWith("$"));

function matchValue(value, cond) {
    if (cond instanceof RegExp) return matchRegex(value, { $regex: cond });
    if (isOperatorObject(cond)) return matchOperators(value, cond);
    if (Array.isArray(cond)) return looseEq(value, cond);
    if (Array.isArray(value) && (cond == null || typeof cond !== "object")) return containsValue(value, cond);
    return looseEq(value, cond);
}

const matchDoc = (doc, filter = {}) => {
    if (!filter || typeof filter !== "object") return true;
    if (filter.$and && !filter.$and.every((f) => matchDoc(doc, f))) return false;
    if (filter.$or && !filter.$or.some((f) => matchDoc(doc, f))) return false;
    if (filter.$nor && filter.$nor.some((f) => matchDoc(doc, f))) return false;
    if (filter.$expr) {
        const { evalExpr } = require("./aggregate");
        if (!evalExpr(doc, filter.$expr)) return false;
    }
    for (const [key, cond] of Object.entries(filter)) {
        if (key.startsWith("$")) continue;
        const value = key === "_id" ? doc._id : getPath(doc, key);
        if (!matchValue(value, cond)) return false;
    }
    return true;
};

module.exports = {
    getPath,
    matchDoc,
    looseEq,
    stringifyId,
};
