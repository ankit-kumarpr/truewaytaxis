const odm = require("../db/odm");
const { PAYMENT_METHODS } = require("./PaymentRecord");

const DIRECTIONS = ["IN", "OUT"];
const SOURCES = ["PAYMENT", "EXPENSE", "ADJUSTMENT"];
const PARTY_TYPES = ["CUSTOMER", "DRIVER", "VENDOR", "STAFF", "OTHER"];
const EXPENSE_CATEGORIES = [
    "FUEL",
    "MAINTENANCE",
    "SALARY",
    "VENDOR_PAYOUT",
    "OFFICE",
    "RENT",
    "REFUND",
    "OTHER",
];

const ledgerEntrySchema = new odm.Schema(
    {
        entryDate: { type: Date, required: true, index: true },
        direction: { type: String, enum: DIRECTIONS, required: true, index: true },
        amount: { type: Number, required: true, min: 0.01 },
        method: {
            type: String,
            enum: PAYMENT_METHODS,
            required: true,
            index: true,
        },
        source: { type: String, enum: SOURCES, required: true, index: true },
        category: { type: String, default: "", trim: true },
        partyType: {
            type: String,
            enum: PARTY_TYPES,
            default: "OTHER",
        },
        partyName: { type: String, default: "", trim: true },
        description: { type: String, default: "", trim: true },
        transactionReference: { type: String, default: "", trim: true },
        /** Link to customer PaymentRecord when auto-posted */
        paymentRecord: {
            type: odm.Schema.Types.ObjectId,
            ref: "PaymentRecord",
            default: null,
        },
        lead: {
            type: odm.Schema.Types.ObjectId,
            ref: "Lead",
            default: null,
            index: true,
        },
        booking: {
            type: odm.Schema.Types.ObjectId,
            ref: "Booking",
            default: null,
        },
        recordedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        isVoid: { type: Boolean, default: false, index: true },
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

ledgerEntrySchema.index({ entryDate: 1, method: 1, isVoid: 1 });
ledgerEntrySchema.index(
    { paymentRecord: 1 },
    {
        unique: true,
        partialFilterExpression: {
            paymentRecord: { $type: "objectId" },
            isVoid: false,
            source: "PAYMENT",
        },
    }
);

module.exports = odm.model("LedgerEntry", ledgerEntrySchema);
module.exports.DIRECTIONS = DIRECTIONS;
module.exports.SOURCES = SOURCES;
module.exports.PARTY_TYPES = PARTY_TYPES;
module.exports.EXPENSE_CATEGORIES = EXPENSE_CATEGORIES;
module.exports.PAYMENT_METHODS = PAYMENT_METHODS;
