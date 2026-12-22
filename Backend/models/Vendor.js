const odm = require("../db/odm");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");

const makeVendorCode = () => `vnd_${crypto.randomBytes(10).toString("hex")}`;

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

const vendorSchema = new odm.Schema(
    {
        /** Opaque public ref — used in URLs instead of record id */
        code: {
            type: String,
            unique: true,
            sparse: true,
            default: makeVendorCode,
            trim: true,
        },
        /** Business unique ID — e.g. TWVEN0001 */
        uniqueId: {
            type: String,
            unique: true,
            sparse: true,
            trim: true,
            uppercase: true,
        },

        // Company details
        name: { type: String, required: true, trim: true },
        vendorType: {
            type: odm.Schema.Types.ObjectId,
            ref: "VendorType",
            required: true,
        },
        contactPerson: { type: String, default: "", trim: true },
        ownerName: { type: String, default: "", trim: true },
        phone: { type: String, required: true, trim: true },
        alternatePhone: { type: String, default: "", trim: true },
        gstNumber: { type: String, default: "", trim: true, uppercase: true },
        companyRegistrationNo: { type: String, default: "", trim: true },
        panNumber: { type: String, default: "", trim: true, uppercase: true },
        aadhaarNumber: { type: String, default: "", trim: true },

        // Address
        address: {
            line1: { type: String, default: "", trim: true },
            line2: { type: String, default: "", trim: true },
            city: { type: String, default: "", trim: true },
            state: { type: String, default: "", trim: true },
            pincode: { type: String, default: "", trim: true },
            country: { type: String, default: "India", trim: true },
        },
        emergencyContact: {
            name: { type: String, default: "", trim: true },
            relationship: { type: String, default: "", trim: true },
            phone: { type: String, default: "", trim: true },
        },

        // Bank (optional)
        bank: {
            accountHolderName: { type: String, default: "", trim: true },
            bankName: { type: String, default: "", trim: true },
            accountNumber: { type: String, default: "", trim: true },
            ifscCode: { type: String, default: "", trim: true, uppercase: true },
        },

        // Documents → Cloudinary
        documents: { type: [mediaSchema], default: [] },

        // Login account (optional)
        email: {
            type: String,
            default: null,
            unique: true,
            sparse: true,
            lowercase: true,
            trim: true,
        },
        username: {
            type: String,
            default: null,
            unique: true,
            sparse: true,
            lowercase: true,
            trim: true,
        },
        password: {
            type: String,
            default: undefined,
            select: false,
        },

        status: {
            type: String,
            enum: ["ACTIVE", "INACTIVE"],
            default: "ACTIVE",
        },
        /**
         * Vendor share % of trip (0–100). null = use system default share.
         */
        sharePercent: {
            type: Number,
            default: null,
            min: 0,
            max: 100,
        },
        convertedFromDriver: {
            type: odm.Schema.Types.ObjectId,
            ref: "Driver",
            default: null,
        },
        createdBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

vendorSchema.index({ name: 1 });
vendorSchema.index({ vendorType: 1, status: 1 });
vendorSchema.index({ phone: 1 });
vendorSchema.index({ "address.city": 1 });
vendorSchema.index({ "address.state": 1 });

vendorSchema.pre("validate", function () {
    if (!this.code) this.code = makeVendorCode();
});

vendorSchema.pre("save", async function () {
    if (!this.isModified("password")) return;
    if (!this.password) return;
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
});

vendorSchema.methods.matchPassword = async function (enteredPassword) {
    if (!this.password || enteredPassword == null) return false;
    return bcrypt.compare(String(enteredPassword), this.password);
};

module.exports = odm.model("Vendor", vendorSchema);
module.exports.makeVendorCode = makeVendorCode;
