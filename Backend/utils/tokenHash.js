const crypto = require("crypto");

/** Store refresh tokens hashed at rest (SHA-256 hex). */
const hashToken = (token) =>
    crypto.createHash("sha256").update(String(token || "")).digest("hex");

const timingSafeEqualStr = (a, b) => {
    try {
        const bufA = Buffer.from(String(a || ""), "utf8");
        const bufB = Buffer.from(String(b || ""), "utf8");
        if (bufA.length !== bufB.length) return false;
        return crypto.timingSafeEqual(bufA, bufB);
    } catch {
        return false;
    }
};

/**
 * Match incoming refresh JWT against DB value.
 * Supports legacy plaintext JWT until next login/refresh rotates to hash.
 */
const matchesStoredRefreshToken = (incoming, stored) => {
    if (!incoming || !stored) return false;
    const incomingHash = hashToken(incoming);
    if (timingSafeEqualStr(stored, incomingHash)) return true;
    // Legacy: raw JWT was stored before hashing was introduced
    if (String(stored).split(".").length === 3 && stored === incoming) return true;
    return false;
};

module.exports = {
    hashToken,
    timingSafeEqualStr,
    matchesStoredRefreshToken,
};
