const crypto = require("crypto");

const ALGO = "aes-256-gcm";
const SALT = "trueway-api-settings-v1";

const getKey = () => {
    const secret = process.env.JWT_ACCESS_SECRET || process.env.API_SETTINGS_SECRET;
    if (!secret) {
        throw new Error("JWT_ACCESS_SECRET is required to encrypt API settings");
    }
    return crypto.scryptSync(String(secret), SALT, 32);
};

/** @returns {string} iv:tag:cipher hex */
const encryptSecret = (plain) => {
    if (plain == null || plain === "") return "";
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGO, getKey(), iv);
    const enc = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
};

const decryptSecret = (payload) => {
    if (!payload) return "";
    const parts = String(payload).split(":");
    if (parts.length !== 3) return "";
    const [ivHex, tagHex, dataHex] = parts;
    try {
        const decipher = crypto.createDecipheriv(ALGO, getKey(), Buffer.from(ivHex, "hex"));
        decipher.setAuthTag(Buffer.from(tagHex, "hex"));
        const out = Buffer.concat([
            decipher.update(Buffer.from(dataHex, "hex")),
            decipher.final(),
        ]);
        return out.toString("utf8");
    } catch {
        return "";
    }
};

module.exports = { encryptSecret, decryptSecret };
