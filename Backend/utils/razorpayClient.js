const Razorpay = require("razorpay");
const crypto = require("crypto");
const ApiSettings = require("../models/ApiSettings");
const { decryptSecret } = require("./secretCrypto");

const getRazorpayConfig = async () => {
    let keyId = process.env.RAZORPAY_KEY_ID || "";
    let keySecret = process.env.RAZORPAY_KEY_SECRET || "";

    try {
        const doc = await ApiSettings.findOne({ key: "default" }).lean();
        if (doc?.razorpay?.keyId) keyId = doc.razorpay.keyId;
        if (doc?.razorpay?.keySecretEnc) {
            const decrypted = decryptSecret(doc.razorpay.keySecretEnc);
            if (decrypted) keySecret = decrypted;
        }
    } catch {
        /* env fallback */
    }

    return {
        configured: Boolean(keyId && keySecret),
        keyId,
        keySecret,
    };
};

const getRazorpayInstance = async () => {
    const cfg = await getRazorpayConfig();
    if (!cfg.configured) {
        const err = new Error(
            "Razorpay is not configured. Add Key ID and Secret in API Keys settings (or .env)."
        );
        err.status = 400;
        err.code = "RAZORPAY_NOT_CONFIGURED";
        throw err;
    }
    return {
        instance: new Razorpay({ key_id: cfg.keyId, key_secret: cfg.keySecret }),
        keyId: cfg.keyId,
    };
};

const verifyPaymentSignature = async ({ orderId, paymentId, signature }) => {
    const cfg = await getRazorpayConfig();
    if (!cfg.configured) return false;
    const body = `${orderId}|${paymentId}`;
    const expected = crypto
        .createHmac("sha256", cfg.keySecret)
        .update(body)
        .digest("hex");
    const got = String(signature || "");
    try {
        const a = Buffer.from(expected, "utf8");
        const b = Buffer.from(got, "utf8");
        if (a.length !== b.length) return false;
        return crypto.timingSafeEqual(a, b);
    } catch {
        return false;
    }
};

module.exports = {
    getRazorpayConfig,
    getRazorpayInstance,
    verifyPaymentSignature,
};
