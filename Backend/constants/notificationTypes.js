/** Admin in-app notification types only (not customer email/WA/SMS). */
const NOTIFICATION_TYPES = [
    "LEADS",
    "PAYMENTS",
    "DRIVERS",
    "VEHICLES",
    "VENDORS",
    "BOOKINGS",
];

const DEFAULT_PREFERENCES = {
    leads: true,
    payments: true,
    drivers: true,
    vehicles: true,
    vendors: true,
    bookings: true,
};

/** Map type enum → preference key */
const typeToPrefKey = (type) => {
    const t = String(type || "").toUpperCase();
    const map = {
        LEADS: "leads",
        PAYMENTS: "payments",
        DRIVERS: "drivers",
        VEHICLES: "vehicles",
        VENDORS: "vendors",
        BOOKINGS: "bookings",
    };
    return map[t] || null;
};

module.exports = {
    NOTIFICATION_TYPES,
    DEFAULT_PREFERENCES,
    typeToPrefKey,
};
