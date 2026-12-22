const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const otherChargeItemSchema = {
    name: { type: String, default: "", trim: true },
    amount: { type: Number, default: 0, min: 0 },
};

/**
 * Normalize named other-charge rows.
 * Empty name + 0 amount rows are dropped.
 * Legacy amount-only → [{ name: "Other", amount }].
 */
const normalizeOtherChargeItems = (raw, fallbackAmount = null) => {
    if (Array.isArray(raw)) {
        return raw
            .map((row) => {
                const name = String(row?.name || "").trim();
                const amount = round2(Math.max(0, Number(row?.amount) || 0));
                return { name, amount };
            })
            .filter((row) => row.name || row.amount > 0)
            .map((row) => ({
                name: row.name || "Other",
                amount: row.amount,
            }));
    }
    const amt = round2(Math.max(0, Number(fallbackAmount) || 0));
    if (amt > 0) return [{ name: "Other", amount: amt }];
    return [];
};

const sumOtherChargeItems = (items) =>
    round2(
        (Array.isArray(items) ? items : []).reduce(
            (sum, row) => sum + (Number(row?.amount) || 0),
            0
        )
    );

const publicOtherChargeItems = (items, fallbackAmount = null) =>
    normalizeOtherChargeItems(items, fallbackAmount);

/**
 * Apply otherChargeItems / otherCharges from a request body onto a doc-like target.
 * Returns true if anything changed.
 */
const applyOtherChargesFromBody = (target, body = {}, { allowNull = false } = {}) => {
    if (!target || !body || typeof body !== "object") return false;
    const hasItems = body.otherChargeItems !== undefined;
    const hasAmount = body.otherCharges !== undefined;
    if (!hasItems && !hasAmount) return false;

    if (hasItems) {
        if (body.otherChargeItems == null) {
            target.otherChargeItems = [];
            target.otherCharges = allowNull ? null : 0;
            return true;
        }
        const items = normalizeOtherChargeItems(body.otherChargeItems);
        target.otherChargeItems = items;
        target.otherCharges = sumOtherChargeItems(items);
        return true;
    }

    if (body.otherCharges === "" || body.otherCharges == null) {
        target.otherCharges = allowNull ? null : 0;
        target.otherChargeItems = [];
        return true;
    }
    const n = Number(body.otherCharges);
    if (!Number.isFinite(n) || n < 0) {
        const err = new Error("Other charges must be a non-negative number");
        err.status = 400;
        throw err;
    }
    const amount = round2(n);
    const existing = normalizeOtherChargeItems(target.otherChargeItems);
    if (existing.length && Math.abs(sumOtherChargeItems(existing) - amount) < 0.001) {
        target.otherCharges = amount;
        return true;
    }
    target.otherCharges = amount;
    target.otherChargeItems = amount > 0 ? [{ name: "Other", amount }] : [];
    return true;
};

const pickOtherChargeItems = (...sources) => {
    for (const src of sources) {
        if (!src) continue;
        const items = Array.isArray(src)
            ? src
            : Array.isArray(src.otherChargeItems)
              ? src.otherChargeItems
              : null;
        if (items && items.length) return normalizeOtherChargeItems(items);
        const amount =
            src && typeof src === "object" && !Array.isArray(src)
                ? src.otherCharges
                : null;
        if (amount != null && Number(amount) > 0) {
            return normalizeOtherChargeItems(null, amount);
        }
    }
    return [];
};

module.exports = {
    otherChargeItemSchema,
    normalizeOtherChargeItems,
    sumOtherChargeItems,
    publicOtherChargeItems,
    applyOtherChargesFromBody,
    pickOtherChargeItems,
};
