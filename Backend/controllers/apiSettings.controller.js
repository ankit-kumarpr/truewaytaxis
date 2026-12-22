const ApiSettings = require("../models/ApiSettings");
const { encryptSecret, decryptSecret } = require("../utils/secretCrypto");
const {
    sanitizeMiddle,
    ensureIdSeriesDefaults,
    seriesPublic,
    DEFAULTS,
    SERIES_KINDS,
} = require("../utils/idSeries");

const DEFAULT_REGCHECK_BASE = "https://www.regcheck.org.uk/api/reg.asmx";

const getOrCreate = async () => {
    let doc = await ApiSettings.findOne({ key: "default" });
    if (!doc) {
        doc = await ApiSettings.create({
            key: "default",
            email: {
                senderEmail: process.env.SMTP_USER || process.env.MAIL_FROM || "",
                senderPasswordEnc: process.env.SMTP_PASS
                    ? encryptSecret(process.env.SMTP_PASS)
                    : "",
            },
            razorpay: {
                keyId: process.env.RAZORPAY_KEY_ID || "",
                keySecretEnc: process.env.RAZORPAY_KEY_SECRET
                    ? encryptSecret(process.env.RAZORPAY_KEY_SECRET)
                    : "",
            },
            regCheck: {
                username: process.env.REGCHECK_USERNAME || "",
                baseUrl: process.env.REGCHECK_BASE_URL || DEFAULT_REGCHECK_BASE,
            },
            idSeries: {
                employee: { ...DEFAULTS.employee },
                vendor: { ...DEFAULTS.vendor },
                driver: { ...DEFAULTS.driver },
                vehicle: { ...DEFAULTS.vehicle },
                lead: { ...DEFAULTS.lead },
                customer: { ...DEFAULTS.customer },
                quotation: { ...DEFAULTS.quotation },
                booking: { ...DEFAULTS.booking },
            },
        });
    } else {
        let dirty = false;
        ensureIdSeriesDefaults(doc);
        if (!doc.regCheck) {
            doc.regCheck = {
                username: process.env.REGCHECK_USERNAME || "",
                baseUrl: process.env.REGCHECK_BASE_URL || DEFAULT_REGCHECK_BASE,
            };
            dirty = true;
        } else {
            if (!doc.regCheck.username && process.env.REGCHECK_USERNAME) {
                doc.regCheck.username = process.env.REGCHECK_USERNAME;
                dirty = true;
            }
            if (!doc.regCheck.baseUrl) {
                doc.regCheck.baseUrl =
                    process.env.REGCHECK_BASE_URL || DEFAULT_REGCHECK_BASE;
                dirty = true;
            }
        }
        if (!doc.maps) {
            doc.maps = { googleMapsApiKeyEnc: "", geoapifyApiKeyEnc: "" };
            dirty = true;
        } else if (doc.maps.googleMapsApiKeyEnc == null) {
            doc.maps.googleMapsApiKeyEnc = "";
            dirty = true;
        }
        // Drop legacy RapidAPI block if present (schema may still have leftover data)
        if (doc.rapidApi != null) {
            doc.rapidApi = undefined;
            dirty = true;
        }
        if (
            !doc.idSeries?.vehicle?.middle ||
            !doc.idSeries?.lead?.middle ||
            !doc.idSeries?.customer?.middle
        ) {
            ensureIdSeriesDefaults(doc);
            dirty = true;
        }
        if (dirty) await doc.save();
    }
    return doc;
};

const toPublic = (doc) => {
    const email = doc.email || {};
    const razorpay = doc.razorpay || {};
    const regCheck = doc.regCheck || {};
    const maps = doc.maps || {};
    return {
        _id: doc._id,
        email: {
            senderEmail: email.senderEmail || "",
            hasPassword: Boolean(email.senderPasswordEnc),
            passwordHint: email.senderPasswordEnc ? "••••••••••••" : "",
        },
        razorpay: {
            keyId: razorpay.keyId || "",
            hasSecret: Boolean(razorpay.keySecretEnc),
            secretHint: razorpay.keySecretEnc ? "••••••••••••" : "",
        },
        regCheck: {
            username: regCheck.username || "",
            baseUrl: regCheck.baseUrl || DEFAULT_REGCHECK_BASE,
            configured: Boolean(regCheck.username),
        },
        maps: {
            hasGoogleMapsApiKey: Boolean(
                maps.googleMapsApiKeyEnc || process.env.GOOGLE_MAPS_API_KEY
            ),
            googleMapsApiKeyHint: maps.googleMapsApiKeyEnc ? "••••••••••••" : "",
            hasGeoapifyApiKey: Boolean(maps.geoapifyApiKeyEnc),
            geoapifyApiKeyHint: maps.geoapifyApiKeyEnc ? "••••••••••••" : "",
            configured: Boolean(
                maps.googleMapsApiKeyEnc ||
                    process.env.GOOGLE_MAPS_API_KEY ||
                    maps.geoapifyApiKeyEnc ||
                    process.env.GEOAPIFY_API_KEY
            ),
        },
        idSeries: seriesPublic(doc),
        updatedAt: doc.updatedAt,
        createdAt: doc.createdAt,
    };
};

/** GET /admin/api-settings — secrets never returned in plain text */
const getApiSettings = async (req, res, next) => {
    try {
        const doc = await getOrCreate();
        res.status(200).json({ success: true, data: toPublic(doc) });
    } catch (error) {
        next(error);
    }
};

/**
 * PUT /admin/api-settings
 * Body: { email, razorpay, regCheck, maps, idSeries }
 */
const updateApiSettings = async (req, res, next) => {
    try {
        const body = req.body || {};
        const doc = await getOrCreate();
        ensureIdSeriesDefaults(doc);

        const emailIn = body.email && typeof body.email === "object" ? body.email : {};
        if (emailIn.senderEmail != null) {
            doc.email.senderEmail = String(emailIn.senderEmail).trim().toLowerCase();
        }
        if (emailIn.senderPassword != null && String(emailIn.senderPassword).trim() !== "") {
            doc.email.senderPasswordEnc = encryptSecret(String(emailIn.senderPassword).trim());
        }
        if (emailIn.clearPassword === true || emailIn.clearPassword === "1") {
            doc.email.senderPasswordEnc = "";
        }

        const rpIn = body.razorpay && typeof body.razorpay === "object" ? body.razorpay : {};
        if (rpIn.keyId != null) {
            doc.razorpay.keyId = String(rpIn.keyId).trim();
        }
        if (rpIn.keySecret != null && String(rpIn.keySecret).trim() !== "") {
            doc.razorpay.keySecretEnc = encryptSecret(String(rpIn.keySecret).trim());
        }
        if (rpIn.clearSecret === true || rpIn.clearSecret === "1") {
            doc.razorpay.keySecretEnc = "";
        }

        if (!doc.regCheck) {
            doc.regCheck = {
                username: "",
                baseUrl: DEFAULT_REGCHECK_BASE,
            };
        }
        const rcIn = body.regCheck && typeof body.regCheck === "object" ? body.regCheck : {};
        if (rcIn.username != null) {
            doc.regCheck.username = String(rcIn.username).trim();
        }
        if (rcIn.baseUrl != null) {
            const base = String(rcIn.baseUrl).trim().replace(/\/$/, "");
            doc.regCheck.baseUrl = base || DEFAULT_REGCHECK_BASE;
        }

        if (!doc.maps) {
            doc.maps = { googleMapsApiKeyEnc: "", geoapifyApiKeyEnc: "" };
        }
        const mapsIn = body.maps && typeof body.maps === "object" ? body.maps : {};
        if (mapsIn.googleMapsApiKey != null && String(mapsIn.googleMapsApiKey).trim() !== "") {
            doc.maps.googleMapsApiKeyEnc = encryptSecret(String(mapsIn.googleMapsApiKey).trim());
        }
        if (mapsIn.clearGoogleMapsApiKey === true || mapsIn.clearGoogleMapsApiKey === "1") {
            doc.maps.googleMapsApiKeyEnc = "";
        }
        if (mapsIn.geoapifyApiKey != null && String(mapsIn.geoapifyApiKey).trim() !== "") {
            doc.maps.geoapifyApiKeyEnc = encryptSecret(String(mapsIn.geoapifyApiKey).trim());
        }
        if (mapsIn.clearGeoapifyApiKey === true || mapsIn.clearGeoapifyApiKey === "1") {
            doc.maps.geoapifyApiKeyEnc = "";
        }

        const seriesIn = body.idSeries && typeof body.idSeries === "object" ? body.idSeries : {};
        for (const kind of SERIES_KINDS) {
            const incoming = seriesIn[kind];
            if (!incoming || typeof incoming !== "object") continue;
            const def = DEFAULTS[kind];
            if (incoming.middle != null) {
                doc.idSeries[kind].middle = sanitizeMiddle(incoming.middle, def.middle);
            }
            doc.idSeries[kind].prefix = "TW";
            if (incoming.nextNumber != null && incoming.nextNumber !== "") {
                const n = parseInt(incoming.nextNumber, 10);
                if (!Number.isFinite(n) || n < 1) {
                    return res.status(400).json({
                        success: false,
                        message: `${kind} next number must be >= 1`,
                    });
                }
                doc.idSeries[kind].nextNumber = n;
            }
            if (incoming.padLength != null && incoming.padLength !== "") {
                const p = parseInt(incoming.padLength, 10);
                if (!Number.isFinite(p) || p < 3 || p > 8) {
                    return res.status(400).json({
                        success: false,
                        message: "Pad length must be between 3 and 8",
                    });
                }
                doc.idSeries[kind].padLength = p;
            }
        }

        doc.updatedBy = req.user?._id || null;
        await doc.save();

        res.status(200).json({
            success: true,
            message: "API settings saved",
            data: toPublic(doc),
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Internal helper for other services (mailer / payments / RC) — decrypts secrets.
 * Not exposed as a public route.
 */
const resolveApiCredentials = async () => {
    const doc = await getOrCreate();
    return {
        email: {
            senderEmail: doc.email?.senderEmail || "",
            senderPassword: decryptSecret(doc.email?.senderPasswordEnc || ""),
        },
        razorpay: {
            keyId: doc.razorpay?.keyId || "",
            keySecret: decryptSecret(doc.razorpay?.keySecretEnc || ""),
        },
        regCheck: {
            username: doc.regCheck?.username || process.env.REGCHECK_USERNAME || "",
            baseUrl:
                doc.regCheck?.baseUrl ||
                process.env.REGCHECK_BASE_URL ||
                DEFAULT_REGCHECK_BASE,
        },
        maps: {
            googleMapsApiKey:
                decryptSecret(doc.maps?.googleMapsApiKeyEnc || "") ||
                process.env.GOOGLE_MAPS_API_KEY ||
                "",
            geoapifyApiKey:
                decryptSecret(doc.maps?.geoapifyApiKeyEnc || "") ||
                process.env.GEOAPIFY_API_KEY ||
                "",
        },
    };
};

module.exports = {
    getApiSettings,
    updateApiSettings,
    resolveApiCredentials,
};
