const store = new Map();

const now = () => Date.now();

const get = (key) => {
    const hit = store.get(key);
    if (!hit) return undefined;
    if (hit.expiresAt <= now()) {
        store.delete(key);
        return undefined;
    }
    return hit.value;
};

const set = (key, value, ttlMs = 30000) => {
    store.set(key, { value, expiresAt: now() + Math.max(250, Number(ttlMs) || 0) });
    return value;
};

const invalidate = (prefix = "") => {
    if (!prefix) {
        store.clear();
        return;
    }
    for (const key of store.keys()) {
        if (key === prefix || key.startsWith(prefix)) store.delete(key);
    }
};

const wrap = async (key, ttlMs, loader) => {
    const hit = get(key);
    if (hit !== undefined) return hit;
    const value = await loader();
    set(key, value, ttlMs);
    return value;
};

module.exports = { get, set, invalidate, wrap };
