const odm = require("../db/odm");
const { NOTIFICATION_TYPES } = require("../constants/notificationTypes");

const notificationSchema = new odm.Schema(
    {
        user: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        type: {
            type: String,
            enum: NOTIFICATION_TYPES,
            required: true,
            index: true,
        },
        title: { type: String, required: true, trim: true },
        message: { type: String, default: "", trim: true },
        link: { type: String, default: "", trim: true },
        meta: { type: odm.Schema.Types.Mixed, default: null },
        read: { type: Boolean, default: false, index: true },
        readAt: { type: Date, default: null },
        /** Actor who caused the event (optional) */
        createdBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ user: 1, read: 1, createdAt: -1 });

module.exports = odm.model("Notification", notificationSchema);
