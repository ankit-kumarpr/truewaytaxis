const { connectDB: connectPg } = require("../db/pg");

const connectDB = async () => {
    try {
        await connectPg();
        console.log("✅ PostgreSQL database NewTrueway connected successfully.");
        try {
            const { seedFromDefaults } = require("../controllers/permission.controller");
            const upserted = await seedFromDefaults(null);
            if (upserted) {
                console.log(`✅ Permission catalog synced (${upserted} upserted/updated).`);
            }
            const { seedFeedbackTypes } = require("../utils/seedFeedbackTypes");
            const seededTypes = await seedFeedbackTypes();
            if (seededTypes) {
                console.log(`✅ Default feedback types created (${seededTypes}).`);
            }
        } catch (seedErr) {
            console.warn("Permission catalog sync skipped:", seedErr.message);
        }
    } catch (error) {
        console.error("❌ PostgreSQL connection error:", error.message);
        process.exit(1);
    }
};

module.exports = { connectDB };
