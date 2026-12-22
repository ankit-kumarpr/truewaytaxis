const odm = require("../db/odm");

const mediaSchema = new odm.Schema(
    {
        url: { type: String, default: "" },
        publicId: { type: String, default: "" },
        resourceType: { type: String, default: "image" },
        originalName: { type: String, default: "" },
        mimeType: { type: String, default: "" },
        size: { type: Number, default: 0 },
        uploadedAt: { type: Date },
    },
    { _id: false }
);

const addressSchema = new odm.Schema(
    {
        street: { type: String, default: "", trim: true },
        locality: { type: String, default: "", trim: true },
        city: { type: String, default: "", trim: true },
        state: { type: String, default: "", trim: true },
        pincode: { type: String, default: "", trim: true },
    },
    { _id: false }
);

const bankSchema = new odm.Schema(
    {
        bankName: { type: String, default: "", trim: true },
        ifscCode: { type: String, default: "", trim: true, uppercase: true },
        accountNumber: { type: String, default: "", trim: true },
        accountHolder: { type: String, default: "", trim: true },
        upiId: { type: String, default: "", trim: true, lowercase: true },
    },
    { _id: false }
);

/** Singleton company profile — one document for the tenant */
const companySchema = new odm.Schema(
    {
        key: {
            type: String,
            default: "default",
            unique: true,
            immutable: true,
        },
        name: { type: String, default: "", trim: true },
        phone: { type: String, default: "", trim: true },
        email: { type: String, default: "", trim: true, lowercase: true },
        website: { type: String, default: "", trim: true },
        gstNumber: { type: String, default: "", trim: true, uppercase: true },
        /** HTML from rich text editor */
        termsAndConditions: { type: String, default: "" },
        registeredAddress: { type: addressSchema, default: () => ({}) },
        bankDetails: { type: bankSchema, default: () => ({}) },
        logo: { type: mediaSchema, default: () => ({}) },
        qrCode: { type: mediaSchema, default: () => ({}) },
        /**
         * Lead travel scheduling rules (Company Profile).
         * When blockPastTravelTime is true, travel date+time must be
         * at least leadTimeBufferMinutes ahead of now (company timezone).
         */
        blockPastTravelTime: { type: Boolean, default: true },
        leadTimeBufferMinutes: { type: Number, default: 5, min: 0, max: 24 * 60 },
        timezone: { type: String, default: "Asia/Kolkata", trim: true },
        updatedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

module.exports = odm.model("Company", companySchema);
