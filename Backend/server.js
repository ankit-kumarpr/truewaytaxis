require("dotenv").config();

const requiredSecrets = ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"];
const missing = requiredSecrets.filter((k) => !String(process.env[k] || "").trim());
if (missing.length) {
    console.error(`❌ Missing required env: ${missing.join(", ")}`);
    process.exit(1);
}
if (String(process.env.JWT_ACCESS_SECRET) === String(process.env.JWT_REFRESH_SECRET)) {
    console.error("❌ JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different");
    process.exit(1);
}

const app = require("./app");

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT} [${process.env.NODE_ENV || "development"}]`);
});

process.on("unhandledRejection", (reason) => {
    console.error(`[${new Date().toISOString()}] UNHANDLED REJECTION:`, reason);
    server.close(() => {
        console.error("Server closed due to unhandled rejection. Exiting...");
        process.exit(1);
    });
});

process.on("uncaughtException", (err) => {
    console.error(`[${new Date().toISOString()}] UNCAUGHT EXCEPTION:`, err.stack || err.message);
    server.close(() => {
        console.error("Server closed due to uncaught exception. Exiting...");
        process.exit(1);
    });
});

process.on("SIGTERM", () => {
    console.log(`[${new Date().toISOString()}] SIGTERM received. Shutting down gracefully...`);
    server.close(() => {
        console.log("Server closed. Goodbye.");
        process.exit(0);
    });
});
