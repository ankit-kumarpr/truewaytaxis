const odm = require("../db/odm");

const PAID_TO = ["COMPANY", "DRIVER"];
const PAYMENT_METHODS = ["UPI", "BANK_TRANSFER", "CASH", "CARD", "RAZORPAY", "OTHER"];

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

const paymentRecordSchema = new odm.Schema(
    {
        booking: {
            type: odm.Schema.Types.ObjectId,
            ref: "Booking",
            default: null,
            index: true,
        },
        lead: {
            type: odm.Schema.Types.ObjectId,
            ref: "Lead",
            required: true,
            index: true,
        },
        amount: { type: Number, required: true, min: 0.01 },
        paidTo: {
            type: String,
            enum: PAID_TO,
            required: true,
        },
        /** Snapshot of assigned fleet when payment was recorded (esp. paidTo=DRIVER) */
        driver: {
            type: odm.Schema.Types.ObjectId,
            ref: "Driver",
            default: null,
            index: true,
        },
        vendor: {
            type: odm.Schema.Types.ObjectId,
            ref: "Vendor",
            default: null,
        },
        driverName: { type: String, default: "", trim: true },
        driverPhone: { type: String, default: "", trim: true },
        vendorName: { type: String, default: "", trim: true },
        paymentMethod: {
            type: String,
            enum: PAYMENT_METHODS,
            required: true,
        },
        transactionReference: { type: String, default: "", trim: true },
        paymentDate: { type: Date, required: true },
        notes: { type: String, default: "", trim: true },
        proof: { type: mediaSchema, default: () => ({}) },
        recordedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        /** Soft void only — never hard-delete financial rows */
        isVoid: { type: Boolean, default: false },
        voidReason: { type: String, default: "", trim: true },
        voidedAt: { type: Date, default: null },
        voidedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

paymentRecordSchema.index({ booking: 1, createdAt: -1 });
paymentRecordSchema.index({ paidTo: 1 });

module.exports = odm.model("PaymentRecord", paymentRecordSchema);
module.exports.PAID_TO = PAID_TO;
module.exports.PAYMENT_METHODS = PAYMENT_METHODS;
