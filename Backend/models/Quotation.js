const odm = require("../db/odm");

const QUOTATION_STATUSES = [
    "DRAFT",
    "SENT",
    "VIEWED",
    "ACCEPTED",
    "REJECTED",
    "EXPIRED",
    "CANCELLED",
];

const mediaSchema = new odm.Schema(
    {
        url: { type: String, default: "" },
        /** Optional Cloudinary delivery URL (download always uses local `url` when present) */
        cloudUrl: { type: String, default: "" },
        publicId: { type: String, default: "" },
        resourceType: { type: String, default: "raw" },
        originalName: { type: String, default: "" },
        mimeType: { type: String, default: "" },
        size: { type: Number, default: 0 },
        uploadedAt: { type: Date },
    },
    { _id: false }
);

const quotationSchema = new odm.Schema(
    {
        code: { type: String, unique: true, sparse: true, trim: true },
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
        },
        revisionNumber: { type: Number, default: 1, min: 1 },
        parentQuotation: {
            type: odm.Schema.Types.ObjectId,
            ref: "Quotation",
            default: null,
        },
        status: {
            type: String,
            enum: QUOTATION_STATUSES,
            default: "DRAFT",
        },
        quotationDate: { type: Date, default: Date.now },
        validUntil: { type: Date, default: null },
        validityNotes: { type: String, default: "", trim: true },

        /** Snapshot of customer / trip (editable without changing lead) */
        customerName: { type: String, required: true, trim: true },
        customerPhone: { type: String, required: true, trim: true },
        customerEmail: { type: String, default: "", trim: true, lowercase: true },
        travelDate: { type: Date, required: true },
        travelEndDate: { type: Date, default: null },
        pickupTime: { type: String, default: "", trim: true },
        pickupAddress: { type: String, required: true, trim: true },
        dropAddress: { type: String, required: true, trim: true },
        travelSchedule: { type: String, default: "", trim: true },
        travelType: { type: String, default: "", trim: true },
        tripType: {
            type: odm.Schema.Types.ObjectId,
            ref: "TripType",
            default: null,
        },
        vehicleType: { type: String, default: "", trim: true },
        vehicleCategory: {
            type: odm.Schema.Types.ObjectId,
            ref: "CarCategory",
            default: null,
        },
        totalDays: { type: Number, default: 1, min: 1 },
        specialNotes: { type: String, default: "", trim: true },

        /** Pricing (INR) */
        baseFare: { type: Number, required: true, min: 0 },
        gstPercent: { type: Number, default: 0, min: 0, max: 100 },
        gstAmount: { type: Number, default: 0, min: 0 },
        discount: { type: Number, default: 0, min: 0 },
        /** Breakdown (from lead); additionalCharges = sum for totals/compat */
        tollCharges: { type: Number, default: 0, min: 0 },
        parkingCharges: { type: Number, default: 0, min: 0 },
        otherCharges: { type: Number, default: 0, min: 0 },
        otherChargeItems: {
            type: [
                {
                    name: { type: String, default: "", trim: true },
                    amount: { type: Number, default: 0, min: 0 },
                },
            ],
            default: [],
        },
        additionalCharges: { type: Number, default: 0, min: 0 },
        grandTotal: { type: Number, required: true, min: 0 },

        /** Frozen company snapshot at PDF generation / send */
        companySnapshot: { type: odm.Schema.Types.Mixed, default: null },
        pdf: { type: mediaSchema, default: () => ({}) },

        sentAt: { type: Date, default: null },
        acceptedAt: { type: Date, default: null },
        rejectedAt: { type: Date, default: null },
        isActiveAccepted: { type: Boolean, default: false },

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
        isDeleted: { type: Boolean, default: false },
        deletedAt: { type: Date, default: null },
    },
    { timestamps: true }
);

quotationSchema.index({ lead: 1, revisionNumber: -1 });
quotationSchema.index({ status: 1 });

module.exports = odm.model("Quotation", quotationSchema);
module.exports.QUOTATION_STATUSES = QUOTATION_STATUSES;
