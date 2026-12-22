const odm = require("../db/odm");
const { DEFAULT_PREFERENCES } = require("../constants/notificationTypes");

const notificationPreferenceSchema = new odm.Schema(
    {
        user: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true,
            index: true,
        },
        /** Admin in-app toggles only */
        leads: { type: Boolean, default: DEFAULT_PREFERENCES.leads },
        payments: { type: Boolean, default: DEFAULT_PREFERENCES.payments },
        drivers: { type: Boolean, default: DEFAULT_PREFERENCES.drivers },
        vehicles: { type: Boolean, default: DEFAULT_PREFERENCES.vehicles },
        vendors: { type: Boolean, default: DEFAULT_PREFERENCES.vendors },
        bookings: { type: Boolean, default: DEFAULT_PREFERENCES.bookings },
    },
    { timestamps: true }
);

module.exports = odm.model("NotificationPreference", notificationPreferenceSchema);
