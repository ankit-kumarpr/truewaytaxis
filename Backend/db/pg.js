const { Pool } = require("pg");
const { ensurePerformanceIndexes } = require("./indexes");

let pool = null;

const COLLECTIONS = [
    "users",
    "departments",
    "designations",
    "permissions",
    "vendortypes",
    "vendors",
    "drivers",
    "vehicles",
    "carcategories",
    "triptypes",
    "zones",
    "customers",
    "leads",
    "quotations",
    "bookings",
    "paymentrecords",
    "invoices",
    "leadfollowups",
    "feedbacktypes",
    "leadfeedbacks",
    "leadactivitylogs",
    "quotationcommunications",
    "invoicecommunications",
    "notifications",
    "notificationpreferences",
    "ledgerentries",
    "cashbookopenings",
    "apisettings",
    "companies",
];

const getPool = () => {
    if (!pool) {
        const url = process.env.DATABASE_URL;
        if (!url) {
            throw new Error("DATABASE_URL missing — set PostgreSQL connection for NewTrueway");
        }
        const max = Math.min(Math.max(Number(process.env.PG_POOL_MAX) || 40, 10), 80);
        pool = new Pool({
            connectionString: url,
            max,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 10000,
            options: "-c statement_timeout=20000 -c idle_in_transaction_session_timeout=30000",
        });
        pool.on("error", (error) => {
            console.error("PostgreSQL pool error:", error.message);
        });
    }
    return pool;
};

const ensureSchema = async () => {
    const db = getPool();
    for (const name of COLLECTIONS) {
        await db.query(`
            CREATE TABLE IF NOT EXISTS ${name} (
                id TEXT PRIMARY KEY,
                data JSONB NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `);
        await db.query(
            `CREATE INDEX IF NOT EXISTS ${name}_data_gin ON ${name} USING GIN (data)`
        );
    }
    await ensurePerformanceIndexes(db);
};

const connectDB = async () => {
    const db = getPool();
    await db.query("SELECT 1");
    await ensureSchema();
};

const closePool = async () => {
    if (!pool) return;
    await pool.end();
    pool = null;
};

module.exports = {
    COLLECTIONS,
    getPool,
    ensureSchema,
    connectDB,
    closePool,
};
