const odm = require("../db/odm");
const crypto = require("crypto");

const makeDriverCode = () => `drv_${crypto.randomBytes(10).toString("hex")}`;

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

const driverSchema = new odm.Schema(
    {
        code: {
            type: String,
            unique: true,
            sparse: true,
            default: makeDriverCode,
            trim: true,
        },
        uniqueId: {
            type: String,
            unique: true,
            sparse: true,
            trim: true,
            uppercase: true,
        },
        name: { type: String, required: true, trim: true },
        email: {
            type: String,
            default: null,
            unique: true,
            sparse: true,
            lowercase: true,
            trim: true,
        },
        phone: { type: String, required: true, trim: true },
        address: {
            street: { type: String, default: "", trim: true },
            locality: { type: String, default: "", trim: true },
            city: { type: String, default: "", trim: true },
            state: { type: String, default: "", trim: true },
            pincode: { type: String, default: "", trim: true },
        },
        licenseNumber: { type: String, required: true, trim: true, uppercase: true },
        aadhaarNumber: { type: String, required: true, trim: true },
        /** Optional — a driver can belong to at most one vendor */
        vendor: {
            type: odm.Schema.Types.ObjectId,
            ref: "Vendor",
            default: null,
        },
        /** UNVERIFIED by default — admin must verify */
        verificationStatus: {
            type: String,
            enum: ["UNVERIFIED", "VERIFIED", "REJECTED"],
            default: "UNVERIFIED",
        },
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
        /** Set when this driver is converted into a vendor account */
        convertedVendor: {
            type: odm.Schema.Types.ObjectId,
            ref: "Vendor",
            default: null,
        },
        convertedAt: {
            type: Date,
            default: null,
        },
        /** aadhaar | drivingLicence | other */
        documents: { type: [mediaSchema], default: [] },
        createdBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

driverSchema.index({ name: 1 });
driverSchema.index({ phone: 1 });
driverSchema.index({ vendor: 1 });
driverSchema.index({ verificationStatus: 1, status: 1 });
driverSchema.index({ availability: 1, status: 1 });
driverSchema.index({ "address.city": 1 });

driverSchema.pre("validate", function () {
    if (!this.code) this.code = makeDriverCode();
});

module.exports = odm.model("Driver", driverSchema);
module.exports.makeDriverCode = makeDriverCode;
module.exports.DRIVER_AVAILABILITY = ["FREE", "BUSY"];
