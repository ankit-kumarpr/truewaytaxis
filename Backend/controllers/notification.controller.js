const odm = require("../db/odm");
const Notification = require("../models/Notification");
const {
    getOrCreatePrefs,
    prefsToPublic,
    toPublicNotification,
    DEFAULT_PREFERENCES,
} = require("../services/notification.service");

const parsePagination = (page, limit) => {
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
    return { pageNum, limitNum, skip: (pageNum - 1) * limitNum };
};

/** GET /admin/notifications */
const listNotifications = async (req, res, next) => {
    try {
        const userId = req.user?._id;
        if (!userId) {
            return res.status(401).json({ success: false, message: "Unauthorized" });
        }
        const { page = 1, limit = 20, type, unread } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);
        const filter = { user: userId };
        if (type) filter.type = String(type).toUpperCase();
        if (unread === "true" || unread === "1") filter.read = false;
        else if (unread === "false" || unread === "0") filter.read = true;

        const [total, unreadCount, rows] = await Promise.all([
            Notification.countDocuments(filter),
            Notification.countDocuments({ user: userId, read: false }),
            Notification.find(filter)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limitNum),
        ]);

        res.status(200).json({
            success: true,
            data: rows.map(toPublicNotification),
            unreadCount,
            pagination: {
                total,
                page: pageNum,
                limit: limitNum,
                pages: Math.max(1, Math.ceil(total / limitNum)),
            },
        });
    } catch (error) {
        next(error);
    }
};

/** GET /admin/notifications/unread-count */
const getUnreadCount = async (req, res, next) => {
    try {
        const userId = req.user?._id;
        const unreadCount = await Notification.countDocuments({
            user: userId,
            read: false,
        });
        res.status(200).json({ success: true, data: { unreadCount } });
    } catch (error) {
        next(error);
    }
};

/** POST /admin/notifications/:id/read */
const markRead = async (req, res, next) => {
    try {
        const id = req.params.id;
        if (!odm.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, message: "Invalid id" });
        }
        const row = await Notification.findOne({ _id: id, user: req.user._id });
        if (!row) {
            return res.status(404).json({ success: false, message: "Not found" });
        }
        if (!row.read) {
            row.read = true;
            row.readAt = new Date();
            await row.save();
        }
        res.status(200).json({ success: true, data: toPublicNotification(row) });
    } catch (error) {
        next(error);
    }
};

/** POST /admin/notifications/read-all */
const markAllRead = async (req, res, next) => {
    try {
        const result = await Notification.updateMany(
            { user: req.user._id, read: false },
            { $set: { read: true, readAt: new Date() } }
        );
        res.status(200).json({
            success: true,
            data: { modified: result.modifiedCount || 0 },
            message: "All marked as read",
        });
    } catch (error) {
        next(error);
    }
};

/** DELETE /admin/notifications/:id */
const deleteNotification = async (req, res, next) => {
    try {
        const id = req.params.id;
        if (!odm.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, message: "Invalid id" });
        }
        const result = await Notification.deleteOne({ _id: id, user: req.user._id });
        if (!result.deletedCount) {
            return res.status(404).json({ success: false, message: "Not found" });
        }
        res.status(200).json({ success: true, message: "Deleted" });
    } catch (error) {
        next(error);
    }
};

/** DELETE /admin/notifications — clear all for current user */
const deleteAllNotifications = async (req, res, next) => {
    try {
        const result = await Notification.deleteMany({ user: req.user._id });
        res.status(200).json({
            success: true,
            data: { deleted: result.deletedCount || 0 },
            message: "All notifications deleted",
        });
    } catch (error) {
        next(error);
    }
};

/** GET /admin/notifications/preferences */
const getPreferences = async (req, res, next) => {
    try {
        const pref = await getOrCreatePrefs(req.user._id);
        res.status(200).json({
            success: true,
            data: prefsToPublic(pref),
            meta: {
                labels: {
                    leads: "Leads (create → complete)",
                    payments: "Payments & amounts",
                    drivers: "Drivers",
                    vehicles: "Vehicles",
                    vendors: "Vendors",
                    bookings: "Bookings / trips",
                },
                note: "Admin in-app only. Customer email/WhatsApp/SMS are unchanged.",
            },
        });
    } catch (error) {
        next(error);
    }
};

/** PUT /admin/notifications/preferences */
const updatePreferences = async (req, res, next) => {
    try {
        const pref = await getOrCreatePrefs(req.user._id);
        const body = req.body || {};
        for (const key of Object.keys(DEFAULT_PREFERENCES)) {
            if (typeof body[key] === "boolean") {
                pref[key] = body[key];
            }
        }
        await pref.save();
        res.status(200).json({
            success: true,
            data: prefsToPublic(pref),
            message: "Notification preferences saved",
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    listNotifications,
    getUnreadCount,
    markRead,
    markAllRead,
    deleteNotification,
    deleteAllNotifications,
    getPreferences,
    updatePreferences,
};
