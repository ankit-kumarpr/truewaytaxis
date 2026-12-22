const swaggerJsDoc = require("swagger-jsdoc");
const swaggerUi = require("swagger-ui-express");

const options = {
    definition: {
        openapi: "3.0.0",
        info: {
            title: "Trueway Taxis — Auth API",
            version: "1.0.0",
            description: "Admin auth, Departments, Designations, Staff (Employees) & Permissions",
        },
        servers: [
            {
                url: process.env.API_URL || "http://localhost:5000",
                description: "API Server",
            },
        ],
        components: {
            securitySchemes: {
                BearerAuth: {
                    type: "http",
                    scheme: "bearer",
                    bearerFormat: "JWT",
                },
            },
        },
        security: [{ BearerAuth: [] }],
    },
    apis: ["./routes/*.js"],
};

const specs = swaggerJsDoc(options);

const setupSwagger = (app) => {
    if (process.env.NODE_ENV === "production" && process.env.ENABLE_SWAGGER !== "1") {
        console.log("ℹ️  Swagger disabled in production (set ENABLE_SWAGGER=1 to enable)");
        return;
    }
    app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(specs));
    console.log("✅ Swagger docs available at /api-docs");
};

module.exports = setupSwagger;
