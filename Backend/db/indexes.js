const BTREE = {
    users: ["email", "phone", "uniqueId", "status", "designation", "department", "createdAt"],
    departments: ["name", "status"],
    designations: ["name", "department", "status"],
    permissions: ["key", "groupKey", "status", "sortOrder"],
    vendortypes: ["name", "status"],
    vendors: ["name", "phone", "uniqueId", "code", "vendorType", "status", "createdAt"],
    drivers: ["name", "phone", "uniqueId", "code", "vendor", "status", "availability", "verificationStatus", "createdAt"],
    vehicles: ["vehicleNumber", "uniqueId", "code", "category", "status", "availability", "vendor", "driver", "createdAt"],
    carcategories: ["name", "status"],
    triptypes: ["name", "status"],
    zones: ["name", "status"],
    customers: ["name", "phone", "email", "uniqueId", "code", "customerType", "status", "convertedFromLead", "createdAt"],
    leads: ["name", "phone", "email", "uniqueId", "code", "status", "leadSource", "tripType", "travelDate", "assignedTo", "zone", "booking", "convertedCustomer", "createdAt"],
    quotations: ["lead", "uniqueId", "code", "status", "isDeleted", "revisionNumber", "createdAt"],
    bookings: ["lead", "uniqueId", "code", "status", "travelDate", "paymentStatus", "assignmentStatus", "tripStatus", "vendor", "driver", "vehicle", "driverPayoutStatus", "createdAt"],
    paymentrecords: ["lead", "booking", "paidTo", "paymentMethod", "paymentDate", "isVoid", "createdAt"],
    invoices: ["lead", "uniqueId", "code", "status", "isDeleted", "createdAt"],
    leadfollowups: ["lead", "status", "followUpDate", "nextFollowUpDate", "isDeleted"],
    feedbacktypes: ["name", "status", "createdAt"],
    leadfeedbacks: ["lead", "feedbackType", "rating", "feedbackDate", "createdAt", "createdBy"],
    leadactivitylogs: ["lead", "createdAt"],
    quotationcommunications: ["quotation", "createdAt"],
    invoicecommunications: ["invoice", "createdAt"],
    notifications: ["user", "read", "type", "createdAt"],
    notificationpreferences: ["user"],
    ledgerentries: ["entryDate", "method", "isVoid", "direction", "paymentRecord", "source", "createdAt"],
    cashbookopenings: ["asOfDate", "method"],
    apisettings: ["key"],
    companies: ["name"],
};

const COMPOUND = [
    ["notifications", ["user", "read", "createdAt"]],
    ["notifications", ["user", "createdAt"]],
    ["leads", ["status", "createdAt"]],
    ["leads", ["zone", "createdAt"]],
    ["leads", ["assignedTo", "createdAt"]],
    ["bookings", ["status", "travelDate"]],
    ["paymentrecords", ["isVoid", "paymentDate"]],
    ["leadfollowups", ["lead", "followUpDate"]],
    ["leadfeedbacks", ["lead", "feedbackDate"]],
    ["leadfeedbacks", ["feedbackType", "feedbackDate"]],
    ["leadfeedbacks", ["rating", "feedbackDate"]],
    ["leadfollowups", ["status", "followUpDate"]],
    ["leadactivitylogs", ["lead", "createdAt"]],
    ["quotations", ["lead", "revisionNumber"]],
    ["ledgerentries", ["method", "isVoid", "entryDate"]],
    ["zones", ["status", "assignedEmployees"]],
];

const UNIQUE = [
    ["users", ["email"]],
    ["users", ["phone"]],
    ["users", ["uniqueId"]],
    ["leads", ["code"]],
    ["leads", ["uniqueId"]],
    ["customers", ["code"]],
    ["customers", ["uniqueId"]],
    ["quotations", ["code"]],
    ["quotations", ["uniqueId"]],
    ["bookings", ["code"]],
    ["bookings", ["uniqueId"]],
    ["bookings", ["lead"]],
    ["invoices", ["code"]],
    ["invoices", ["uniqueId"]],
    ["drivers", ["code"]],
    ["drivers", ["uniqueId"]],
    ["vehicles", ["code"]],
    ["vehicles", ["uniqueId"]],
    ["vehicles", ["vehicleNumber"]],
    ["vendors", ["code"]],
    ["vendors", ["uniqueId"]],
    ["permissions", ["key"]],
    ["departments", ["name"]],
    ["designations", ["name", "department"]],
    ["carcategories", ["name"]],
    ["triptypes", ["name"]],
    ["feedbacktypes", ["name"]],
    ["vendortypes", ["name"]],
    ["zones", ["name"]],
    ["apisettings", ["key"]],
    ["notificationpreferences", ["user"]],
    ["cashbookopenings", ["asOfDate", "method"]],
    ["companies", ["code"]],
];

const TRIGRAM = {
    leads: ["name", "phone", "email", "uniqueId", "code", "pickupLocation", "dropLocation"],
    customers: ["name", "phone", "altPhone", "email", "uniqueId"],
    bookings: ["uniqueId", "code", "customerName", "customerPhone"],
    quotations: ["uniqueId", "code"],
    leadfeedbacks: ["comment"],
    feedbacktypes: ["name", "description"],
    invoices: ["uniqueId", "code"],
    drivers: ["name", "phone", "uniqueId"],
    vendors: ["name", "phone", "uniqueId"],
    vehicles: ["vehicleNumber", "uniqueId", "makerModel"],
    users: ["name", "email", "phone"],
};

const fieldExpr = (field) => `(data->>'${field}')`;

const indexName = (table, parts, suffix) => {
    const raw = `${table}_${parts.join("_")}_${suffix}`.replace(/[^a-z0-9_]/gi, "_");
    return raw.slice(0, 63);
};

const ensurePerformanceIndexes = async (db) => {
    const { COLLECTIONS } = require("./pg");
    let trgm = false;
    try {
        await db.query("CREATE EXTENSION IF NOT EXISTS pg_trgm");
        trgm = true;
    } catch (error) {
        console.warn("pg_trgm unavailable, search indexes skipped:", error.message);
    }

    for (const table of COLLECTIONS) {
        for (const field of BTREE[table] || []) {
            await db.query(
                `CREATE INDEX IF NOT EXISTS ${indexName(table, [field], "btree")} ON ${table} (${fieldExpr(field)})`
            );
        }
    }

    for (const [table, fields] of COMPOUND) {
        const cols = fields.map(fieldExpr).join(", ");
        await db.query(
            `CREATE INDEX IF NOT EXISTS ${indexName(table, fields, "cmp")} ON ${table} (${cols})`
        );
    }

    for (const [table, fields] of UNIQUE) {
        const cols = fields.map(fieldExpr).join(", ");
        const present = fields
            .map((field) => `COALESCE(${fieldExpr(field)}, '') <> ''`)
            .join(" AND ");
        try {
            await db.query(
                `CREATE UNIQUE INDEX IF NOT EXISTS ${indexName(table, fields, "uq")} ON ${table} (${cols}) WHERE ${present}`
            );
        } catch (error) {
            console.warn(`Unique index skipped for ${table} (${fields.join(", ")}):`, error.message);
        }
    }

    await db.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS ledgerentries_payment_active_uq
        ON ledgerentries ((data->>'paymentRecord'))
        WHERE COALESCE(data->>'paymentRecord', '') <> ''
          AND COALESCE(data->>'isVoid', 'false') = 'false'
          AND data->>'source' = 'PAYMENT'
    `).catch((error) => {
        console.warn("Ledger unique index skipped:", error.message);
    });

    if (!trgm) return;
    for (const [table, fields] of Object.entries(TRIGRAM)) {
        for (const field of fields) {
            try {
                await db.query(
                    `CREATE INDEX IF NOT EXISTS ${indexName(table, [field], "trgm")} ON ${table} USING GIN (${fieldExpr(field)} gin_trgm_ops)`
                );
            } catch (error) {
                console.warn(`Trigram index skipped for ${table}.${field}:`, error.message);
            }
        }
    }
};

module.exports = { ensurePerformanceIndexes };
