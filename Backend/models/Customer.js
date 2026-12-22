const odm = require("../db/odm");
const crypto = require("crypto");

const makeCustomerCode = () => `cus_${crypto.randomBytes(10).toString("hex")}`;

const CUSTOMER_TYPES = ["UNVERIFIED", "VERIFIED", "B2B"];
const CUSTOMER_STATUSES = ["ACTIVE", "INACTIVE"];

const mediaSchema = new odm.Schema(
    {
        key: { type: String, required: true, trim: true, default: "document" },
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

const customerSchema = new odm.Schema(
    {
        code: {
            type: String,
            unique: true,
            sparse: true,
            default: makeCustomerCode,
            trim: true,
        },
        /** Display ID from API Keys series e.g. TWCUS0001 */
        uniqueId: {
            type: String,
            unique: true,
            sparse: true,
            trim: true,
            uppercase: true,
        },
        name: { type: String, required: true, trim: true },
        phone: { type: String, required: true, trim: true },
        email: {
            type: String,
            default: "",
            trim: true,
            lowercase: true,
        },
        altPhone: { type: String, default: "", trim: true },
        /** Structured address */
        locality: { type: String, default: "", trim: true },
        city: { type: String, default: "", trim: true },
        state: { type: String, default: "", trim: true },
        pincode: { type: String, default: "", trim: true },
        /** Optional street / landmark (legacy free-text address also maps here) */
        address: { type: String, default: "", trim: true },
        customerType: {
            type: String,
            enum: CUSTOMER_TYPES,
            default: "UNVERIFIED",
        },
        status: {
            type: String,
            enum: CUSTOMER_STATUSES,
            default: "ACTIVE",
        },
        notes: { type: String, default: "", trim: true },
        leadSource: {
            type: String,
            default: "",
            trim: true,
        },
        /** Named docs — PDF / image */
        documents: { type: [mediaSchema], default: [] },
        convertedFromLead: {
            type: odm.Schema.Types.ObjectId,
            ref: "Lead",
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

customerSchema.index({ name: 1 });
customerSchema.index({ phone: 1 });
customerSchema.index({ customerType: 1 });
customerSchema.index({ status: 1 });
customerSchema.index({ createdAt: -1 });
customerSchema.index({ convertedFromLead: 1 }, { sparse: true });

customerSchema.pre("validate", function () {
    if (!this.code) this.code = makeCustomerCode();
});

module.exports = odm.model("Customer", customerSchema);
module.exports.makeCustomerCode = makeCustomerCode;
module.exports.CUSTOMER_TYPES = CUSTOMER_TYPES;
module.exports.CUSTOMER_STATUSES = CUSTOMER_STATUSES;
