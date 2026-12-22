require("dotenv").config();
const express = require("express");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const helmet = require("helmet");
const compression = require("compression");
const { connectDB } = require("./config/db");
const setupSwagger = require("./config/swagger");

const app = express();

app.set("trust proxy", 1);

connectDB();
setupSwagger(app);

app.use(
    helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'"],
                styleSrc: ["'self'", "'unsafe-inline'"],
                imgSrc: ["'self'", "data:", "blob:", "https://res.cloudinary.com"],
                connectSrc: ["'self'"],
                fontSrc: ["'self'"],
                objectSrc: ["'none'"],
                frameSrc: ["'none'"],
                upgradeInsecureRequests: [],
            },
        },
        crossOriginEmbedderPolicy: false,
        crossOriginResourcePolicy: { policy: "cross-origin" },
        hsts: {
            maxAge: 31536000,
            includeSubDomains: true,
            preload: true,
        },
        referrerPolicy: { policy: "strict-origin-when-cross-origin" },
        noSniff: true,
        xssFilter: true,
        hidePoweredBy: true,
        frameguard: { action: "deny" },
    })
);

const defaultOrigins = [
    "http://localhost:3000",
    "http://localhost:5173",
];

const allowedOrigins = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean)
    : defaultOrigins;

app.use(
    cors({
        origin: (origin, callback) => {
            // Non-browser / same-origin tools
            if (!origin) return callback(null, true);
            const cleanOrigin = origin.trim().replace(/\/+$/, "");
            if (allowedOrigins.includes("*") || allowedOrigins.includes(cleanOrigin)) {
                // Must echo exact origin when credentials: true (Vercel ↔ Render)
                return callback(null, cleanOrigin);
            }
            return callback(new Error(`CORS policy: origin '${origin}' is not allowed`));
        },
        credentials: true,
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization", "Accept"],
        exposedHeaders: ["X-RateLimit-Limit", "X-RateLimit-Remaining"],
        maxAge: 86400,
    })
);

app.use(compression({ level: 6, threshold: 1024 }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(cookieParser());
// Files go to Cloudinary — do not expose a public /uploads static tree

// No global IP rate limit — login/register already limited in auth.routes.
// Office NAT + polling + bulk lead create would false-block staff otherwise.

// Auth + Admin (departments, designations, staff/employees, permissions)
app.use("/api/v1/auth", require("./routes/auth.routes"));
app.use("/api/v1/admin", require("./routes/admin.routes"));

app.get("/api/v1/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "API is running",
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
    });
});

app.use((req, res) => {
    res.status(404).json({ success: false, message: "Route not found" });
});

app.use((err, req, res, next) => {
    if (err.message && err.message.startsWith("CORS policy")) {
        return res.status(403).json({ success: false, message: err.message });
    }

    if (err.name === "CastError") {
        return res.status(400).json({
            success: false,
            message: `Invalid ${err.path}: '${err.value}' is not a valid ID`,
        });
    }

    if (err.code === 11000) {
        const field = Object.keys(err.keyValue || {})[0] || "field";
        return res.status(409).json({
            success: false,
            message: `Duplicate value: '${err.keyValue?.[field]}' already exists for ${field}`,
        });
    }

    if (err.name === "ValidationError") {
        const messages = Object.values(err.errors).map((e) => e.message);
        return res.status(400).json({
            success: false,
            message: messages.join(", "),
        });
    }

    if (err.name === "JsonWebTokenError") {
        return res.status(401).json({
            success: false,
            message: "Invalid token",
            code: "TOKEN_INVALID",
        });
    }
    if (err.name === "TokenExpiredError") {
        return res.status(401).json({
            success: false,
            message: "Token expired",
            code: "TOKEN_EXPIRED",
        });
    }

    // Do not treat upstream HTTP 401 (SMTP / Cloudinary / remote PDF fetch) as session auth failure
    let status = err.status || err.statusCode || 500;
    if (
        status === 401 &&
        err.name !== "UnauthorizedError" &&
        !String(err.message || "").toLowerCase().includes("token")
    ) {
        status = 502;
    }

    console.error(`[${new Date().toISOString()}] ERROR ${status}:`, err.stack || err.message);

    res.status(status).json({
        success: false,
        message:
            process.env.NODE_ENV === "production" && status >= 500
                ? "Internal Server Error"
                : err.message || "Internal Server Error",
        code: err.code || undefined,
    });
});

module.exports = app;
