const odm = require("../db/odm");

const latLngSchema = new odm.Schema(
    {
        lat: { type: Number, required: true },
        lng: { type: Number, required: true },
    },
    { _id: false }
);

const zoneSchema = new odm.Schema(
    {
        name: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },
        description: {
            type: String,
            default: "",
            trim: true,
        },
        /** Hex color for map polygon fill/stroke */
        color: {
            type: String,
            default: "#2563EB",
            trim: true,
        },
        /**
         * Closed polygon ring as ordered points (min 3).
         * First point is not required to equal last — we close it in logic.
         */
        polygon: {
            type: [latLngSchema],
            default: [],
            validate: {
                validator(v) {
                    return Array.isArray(v) && v.length >= 3;
                },
                message: "Zone polygon must have at least 3 points",
            },
        },
        /** Employees who handle leads / bookings in this zone */
        assignedEmployees: [
            {
                type: odm.Schema.Types.ObjectId,
                ref: "User",
            },
        ],
        status: {
            type: String,
            enum: ["ACTIVE", "INACTIVE"],
            default: "ACTIVE",
        },
        createdBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
        },
    },
    { timestamps: true }
);

zoneSchema.index({ status: 1, name: 1 });

module.exports = odm.model("Zone", zoneSchema);
