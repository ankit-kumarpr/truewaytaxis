const odm = require("../db/odm");
const crypto = require("crypto");

const makeVehicleCode = () => `veh_${crypto.randomBytes(10).toString("hex")}`;

const mediaSchema = new odm.Schema(
    {
        key: { type: String, required: true, trim: true },
        name: { type: String, default: "", trim: true },
        url: { type: String, required: true },
        publicId: { type: String, default: "" },
        resourceType: { type: String, default: "image" },
        originalName: { type: String, default: "" },
        mimeType: { type: String, default: "" },
        size: { type: Number, default: 0 },
        uploadedAt: { type: Date, default: Date.now },
    },
    { _id: true }
);

const vehicleSchema = new odm.Schema(
    {
        code: {
            type: String,
            unique: true,
            sparse: true,
            default: makeVehicleCode,
            trim: true,
        },
        uniqueId: {
            type: String,
            unique: true,
            sparse: true,
            trim: true,
            uppercase: true,
        },
        /** Registration / plate number */
        vehicleNumber: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            uppercase: true,
        },
        category: {
            type: odm.Schema.Types.ObjectId,
            ref: "CarCategory",
            required: true,
        },
        /** Optional — any vendor, or none */
        vendor: {
            type: odm.Schema.Types.ObjectId,
            ref: "Vendor",
            default: null,
        },
        /** Optional — any vendor's driver, or unassigned ("Other") driver */
        driver: {
            type: odm.Schema.Types.ObjectId,
            ref: "Driver",
            default: null,
        },
        /** Gallery — max 5 images (enforced in controller) */
        images: { type: [mediaSchema], default: [] },
        /** Full dynamic RC payload (IDfy fields) */
        rcData: { type: odm.Schema.Types.Mixed, default: {} },
        rcDisplayRows: {
            type: [
                {
                    key: String,
                    label: String,
                    value: String,
                },
            ],
            default: [],
        },
        rcFetchedAt: { type: Date, default: null },
        /** Denormalized RC summary for list/search */
        ownerName: { type: String, default: "", trim: true },
        manufacturer: { type: String, default: "", trim: true },
        makerModel: { type: String, default: "", trim: true },
        fuelType: { type: String, default: "", trim: true },
        vehicleClass: { type: String, default: "", trim: true },
        color: { type: String, default: "", trim: true },
        registrationDate: { type: String, default: "", trim: true },
        chassisNumber: { type: String, default: "", trim: true },
        engineNumber: { type: String, default: "", trim: true },
        insuranceValidity: { type: String, default: "", trim: true },
        fitnessUpto: { type: String, default: "", trim: true },
        puccUpto: { type: String, default: "", trim: true },
        rtoName: { type: String, default: "", trim: true },
        emissionNorms: { type: String, default: "", trim: true },
        rcStatus: { type: String, default: "", trim: true },
        status: {
            type: String,
            enum: ["ACTIVE", "INACTIVE"],
            default: "ACTIVE",
        },
        /** FREE = available for new trips; BUSY = currently assigned on an active booking */
        availability: {
            type: String,
            enum: ["FREE", "BUSY"],
            default: "FREE",
        },
        createdBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

vehicleSchema.index({ makerModel: 1 });
vehicleSchema.index({ category: 1 });
vehicleSchema.index({ status: 1 });
vehicleSchema.index({ availability: 1, status: 1 });
vehicleSchema.index({ ownerName: 1 });
vehicleSchema.index({ vendor: 1 });
vehicleSchema.index({ driver: 1 });

vehicleSchema.pre("validate", function () {
    if (!this.code) this.code = makeVehicleCode();
    if (this.vehicleNumber) {
        this.vehicleNumber = String(this.vehicleNumber)
            .replace(/\s+/g, "")
            .toUpperCase();
    }
});

module.exports = odm.model("Vehicle", vehicleSchema);
module.exports.makeVehicleCode = makeVehicleCode;
module.exports.VEHICLE_AVAILABILITY = ["FREE", "BUSY"];
