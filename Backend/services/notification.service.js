const User = require("../models/User");
const Notification = require("../models/Notification");
const NotificationPreference = require("../models/NotificationPreference");
const {
    NOTIFICATION_TYPES,
    DEFAULT_PREFERENCES,
    typeToPrefKey,
} = require("../constants/notificationTypes");

/**
 * Admin in-app alerts only.
 * Does NOT send customer email / WhatsApp / SMS.
 */
const getOrCreatePrefs = async (userId) => {
    let pref = await NotificationPreference.findOne({ user: userId });
    if (!pref) {
        pref = await NotificationPreference.create({
            user: userId,
            ...DEFAULT_PREFERENCES,
        });
    }
    return pref;
};

const prefsToPublic = (pref) => ({
    leads: Boolean(pref?.leads ?? DEFAULT_PREFERENCES.leads),
    payments: Boolean(pref?.payments ?? DEFAULT_PREFERENCES.payments),
    drivers: Boolean(pref?.drivers ?? DEFAULT_PREFERENCES.drivers),
    vehicles: Boolean(pref?.vehicles ?? DEFAULT_PREFERENCES.vehicles),
    vendors: Boolean(pref?.vendors ?? DEFAULT_PREFERENCES.vendors),
    bookings: Boolean(pref?.bookings ?? DEFAULT_PREFERENCES.bookings),
});

const isTypeEnabled = (prefs, type) => {
    const key = typeToPrefKey(type);
    if (!key) return false;
    return prefs[key] !== false;
};

/**
 * Fan-out to ACTIVE admin users whose preference for `type` is on.
 * Actor is included (so solo / self-test also sees the bell badge).
 * @param {string} type - LEADS | PAYMENTS | …
 * @param {{ title, message?, link?, meta?, excludeUserId?, createdBy? }} payload
 *   `excludeUserId` is kept for meta only (no longer skips delivery).
 */
const notifyAdmins = async (type, payload = {}) => {
    try {
        const t = String(type || "").toUpperCase();
        if (!NOTIFICATION_TYPES.includes(t)) return { created: 0 };

        const title = String(payload.title || "").trim();
        if (!title) return { created: 0 };

        const users = await User.find({
            userType: "ADMIN",
            status: "ACTIVE",
        })
            .select("_id")
            .lean();

        if (!users.length) return { created: 0 };

        let created = 0;
        const docs = [];
        const actorId = payload.createdBy || payload.excludeUserId || null;

        for (const u of users) {
            const pref = await getOrCreatePrefs(u._id);
            const publicPrefs = prefsToPublic(pref);
            if (!isTypeEnabled(publicPrefs, t)) continue;

            docs.push({
                user: u._id,
                type: t,
                title,
                message: String(payload.message || "").trim(),
                link: String(payload.link || "").trim(),
                meta: payload.meta || null,
                createdBy: actorId,
                read: false,
            });
        }

        if (docs.length) {
            await Notification.insertMany(docs, { ordered: false });
            created = docs.length;
        }
        return { created };
    } catch (err) {
        // Never break main business flow because of notifications
        console.error("[notifyAdmins]", err?.message || err);
        return { created: 0, error: err?.message };
    }
};

const toPublicNotification = (doc) => {
    if (!doc) return null;
    const o = doc.toObject ? doc.toObject() : { ...doc };
    return {
        id: String(o._id),
        type: o.type,
        title: o.title || "",
        message: o.message || "",
        link: o.link || "",
        meta: o.meta || null,
        read: Boolean(o.read),
        createdAt: o.createdAt ? new Date(o.createdAt).toISOString() : null,
        readAt: o.readAt ? new Date(o.readAt).toISOString() : null,
    };
};

module.exports = {
    getOrCreatePrefs,
    prefsToPublic,
    isTypeEnabled,
    notifyAdmins,
    toPublicNotification,
    NOTIFICATION_TYPES,
    DEFAULT_PREFERENCES,
};
