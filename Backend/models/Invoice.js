const odm = require("../db/odm");
const crypto = require("crypto");

const makeInvoiceCode = () => `inv_${crypto.randomBytes(10).toString("hex")}`;

const INVOICE_STATUSES = ["DRAFT", "FINALIZED", "SENT", "VOID"];

const lineItemSchema = new odm.Schema(
    {
        description: { type: String, required: true, trim: true },
        quantity: { type: Number, default: 1, min: 0 },
        unitPrice: { type: Number, default: 0, min: 0 },
        amount: { type: Number, default: 0, min: 0 },
    },
    { _id: true }
);

const invoiceSchema = new odm.Schema(
    {
        code: {
            type: String,
            unique: true,
            sparse: true,
            default: makeInvoiceCode,
            trim: true,
        },
        uniqueId: {
            type: String,
            unique: true,
            sparse: true,
            trim: true,
            uppercase: true,
        },
        lead: {
            type: odm.Schema.Types.ObjectId,
            ref: "Lead",
            required: true,
            index: true,
        },
        booking: {
            type: odm.Schema.Types.ObjectId,
            ref: "Booking",
            required: true,
            index: true,
        },
        status: {
            type: String,
            enum: INVOICE_STATUSES,
            default: "DRAFT",
        },
        invoiceDate: { type: Date, default: Date.now },
        dueDate: { type: Date, default: null },

        customerName: { type: String, default: "", trim: true },
        customerPhone: { type: String, default: "", trim: true },
        customerEmail: { type: String, default: "", trim: true },
        customerAddress: { type: String, default: "", trim: true },
        firmName: { type: String, default: "", trim: true },
        customerGstin: { type: String, default: "", trim: true },

        bookingNo: { type: String, default: "", trim: true },
        travelDate: { type: Date, default: null },
        travelEndDate: { type: Date, default: null },
        pickupAddress: { type: String, default: "", trim: true },
        dropAddress: { type: String, default: "", trim: true },
        vehicleType: { type: String, default: "", trim: true },
        vehicleNumber: { type: String, default: "", trim: true },
        driverName: { type: String, default: "", trim: true },
        driverPhone: { type: String, default: "", trim: true },
        travelType: { type: String, default: "", trim: true },
        totalDays: { type: Number, default: 1 },

        /** Fare breakdown for PDF (Trueway-style) */
        journeyFare: { type: Number, default: 0, min: 0 },
        tollPlaza: { type: String, default: "Inclusive", trim: true },
        parkingFee: { type: String, default: "", trim: true },
        nightCharges: { type: Number, default: 0, min: 0 },

        lineItems: { type: [lineItemSchema], default: [] },
        subtotal: { type: Number, default: 0, min: 0 },
        gstPercent: { type: Number, default: 0, min: 0, max: 100 },
        gstAmount: { type: Number, default: 0, min: 0 },
        discount: { type: Number, default: 0, min: 0 },
        additionalCharges: { type: Number, default: 0, min: 0 },
        otherChargeItems: {
            type: [
                {
                    name: { type: String, default: "", trim: true },
                    amount: { type: Number, default: 0, min: 0 },
                },
            ],
            default: [],
        },
        grandTotal: { type: Number, default: 0, min: 0 },
        amountPaid: { type: Number, default: 0, min: 0 },
        amountDue: { type: Number, default: 0, min: 0 },
        notes: { type: String, default: "", trim: true },
        terms: { type: String, default: "", trim: true },

        paymentSnapshot: {
            type: [
                {
                    amount: Number,
                    paymentMethod: String,
                    paidTo: String,
                    transactionReference: String,
                    paymentDate: Date,
                },
            ],
            default: [],
        },

        lastSentAt: { type: Date, default: null },
        lastSentChannels: { type: [String], default: [] },

        isDeleted: { type: Boolean, default: false },
        deletedAt: { type: Date, default: null },
        deletedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        createdBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        updatedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

invoiceSchema.index({ status: 1 });
invoiceSchema.index({ createdAt: -1 });
invoiceSchema.index({ lead: 1, isDeleted: 1 });

invoiceSchema.pre("validate", function () {
    if (!this.code) this.code = makeInvoiceCode();
});

module.exports = odm.model("Invoice", invoiceSchema);
module.exports.makeInvoiceCode = makeInvoiceCode;
module.exports.INVOICE_STATUSES = INVOICE_STATUSES;
