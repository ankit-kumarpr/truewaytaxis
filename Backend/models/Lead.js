const odm = require("../db/odm");
const crypto = require("crypto");

const makeLeadCode = () => `led_${crypto.randomBytes(10).toString("hex")}`;

const LEAD_SOURCES = ["CALL", "WEBSITE", "META", "WHATSAPP", "DIRECT", "EMAIL"];

/**
 * Lead pipeline statuses.
 * UNASSIGNED → ASSIGNED → COMPLETED
 * TRIP_STARTED = legacy only (trip-start step removed); treat like ASSIGNED for complete.
 * LOST = lead never converted / dropped; CANCELLED = mid-flow cancel
 * Legacy CONFIRMED → normalized to UNASSIGNED
 */
const LEAD_STATUSES = [
    "NEW",
    "FOLLOW_UP",
    "QUOTATION_SENT",
    "QUOTATION_ACCEPTED",
    "UNASSIGNED",
    "ASSIGNED",
    "TRIP_STARTED",
    "COMPLETED",
    "LOST",
    "CANCELLED",
];

const LEGACY_LEAD_STATUSES = ["CONFIRMED"];

const TERMINAL_STATUSES = ["LOST", "CANCELLED", "COMPLETED"];

/** Workflow transitions (special statuses only via dedicated APIs) */
const LEAD_STATUS_TRANSITIONS = {
    NEW: ["FOLLOW_UP", "QUOTATION_SENT", "QUOTATION_ACCEPTED", "LOST", "CANCELLED"],
    FOLLOW_UP: ["QUOTATION_SENT", "QUOTATION_ACCEPTED", "LOST", "CANCELLED"],
    QUOTATION_SENT: ["QUOTATION_ACCEPTED", "UNASSIGNED", "LOST", "CANCELLED"],
    QUOTATION_ACCEPTED: ["UNASSIGNED", "LOST", "CANCELLED"],
    UNASSIGNED: ["ASSIGNED", "LOST", "CANCELLED"],
    ASSIGNED: ["UNASSIGNED", "COMPLETED", "LOST", "CANCELLED"],
    /** Legacy: remaining in-flight trips after start-step removal */
    TRIP_STARTED: ["COMPLETED", "CANCELLED", "LOST", "ASSIGNED"],
    COMPLETED: [],
    CONFIRMED: ["ASSIGNED", "UNASSIGNED", "LOST", "CANCELLED"],
    LOST: [],
    CANCELLED: [],
};

const leadSchema = new odm.Schema(
    {
        code: {
            type: String,
            unique: true,
            sparse: true,
            default: makeLeadCode,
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
        phone: { type: String, required: true, trim: true },
        alternatePhone: { type: String, default: "", trim: true },
        email: {
            type: String,
            default: "",
            trim: true,
            lowercase: true,
        },
        tripType: {
            type: odm.Schema.Types.ObjectId,
            ref: "TripType",
            required: true,
        },
        vehicleCategory: {
            type: odm.Schema.Types.ObjectId,
            ref: "CarCategory",
            default: null,
        },
        /** Optional enquiry estimate — prefilled into quotation when set */
        tripPrice: { type: Number, default: null, min: 0 },
        gstPercent: { type: Number, default: null, min: 0 },
        tollCharges: { type: Number, default: null, min: 0 },
        parkingCharges: { type: Number, default: null, min: 0 },
        otherCharges: { type: Number, default: null, min: 0 },
        otherChargeItems: {
            type: [
                {
                    name: { type: String, default: "", trim: true },
                    amount: { type: Number, default: 0, min: 0 },
                },
            ],
            default: [],
        },
        pickupLocation: { type: String, required: true, trim: true },
        dropLocation: { type: String, required: true, trim: true },
        /** Auto-detected from pickupLocation via geocode + zone polygons */
        zone: {
            type: odm.Schema.Types.ObjectId,
            ref: "Zone",
            default: null,
        },
        pickupLat: { type: Number, default: null },
        pickupLng: { type: Number, default: null },
        travelDate: { type: Date, required: true },
        travelEndDate: { type: Date, default: null },
        travelTime: { type: String, required: true, trim: true },
        totalDays: { type: Number, default: 1, min: 1 },
        leadSource: {
            type: String,
            enum: LEAD_SOURCES,
            required: true,
        },
        remark: { type: String, default: "", trim: true },
        status: {
            type: String,
            enum: [...LEAD_STATUSES, ...LEGACY_LEAD_STATUSES],
            default: "NEW",
        },
        assignedTo: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        /** Internal flags — not lead statuses */
        customerApproved: { type: Boolean, default: false },
        customerApprovedAt: { type: Date, default: null },
        customerApprovedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        acceptedQuotation: {
            type: odm.Schema.Types.ObjectId,
            ref: "Quotation",
            default: null,
        },
        booking: {
            type: odm.Schema.Types.ObjectId,
            ref: "Booking",
            default: null,
        },
        /** Pre-confirmation trip snapshot (does not mutate original lead addresses) */
        finalTrip: {
            locationsSameAsLead: { type: Boolean, default: true },
            pickupAddress: { type: String, default: "", trim: true },
            dropAddress: { type: String, default: "", trim: true },
            travelDate: { type: Date, default: null },
            travelEndDate: { type: Date, default: null },
            pickupTime: { type: String, default: "", trim: true },
            travelType: { type: String, default: "", trim: true },
            vehicleType: { type: String, default: "", trim: true },
            totalDays: { type: Number, default: 1, min: 1 },
            specialNotes: { type: String, default: "", trim: true },
            verifiedAt: { type: Date, default: null },
            verifiedBy: {
                type: odm.Schema.Types.ObjectId,
                ref: "User",
                default: null,
            },
        },
        /** Pre-confirmation payment plan */
        paymentConfig: {
            type: odm.Schema.Types.Mixed,
            default: null,
        },
        /** Razorpay payment link / QR sent to customer before confirm */
        paymentRequest: {
            type: odm.Schema.Types.Mixed,
            default: null,
        },
        /** Optional docs before booking confirm — copied onto Booking */
        documents: {
            type: [
                {
                    name: { type: String, default: "", trim: true },
                    url: { type: String, required: true },
                    publicId: { type: String, default: "" },
                    resourceType: { type: String, default: "raw" },
                    originalName: { type: String, default: "" },
                    mimeType: { type: String, default: "" },
                    size: { type: Number, default: 0 },
                    uploadedAt: { type: Date, default: Date.now },
                    uploadedBy: {
                        type: odm.Schema.Types.ObjectId,
                        ref: "User",
                        default: null,
                    },
                },
            ],
            default: [],
        },
        lostReason: { type: String, default: "", trim: true },
        lostNotes: { type: String, default: "", trim: true },
        lostAt: { type: Date, default: null },
        lostBy: { type: odm.Schema.Types.ObjectId, ref: "User", default: null },
        cancelReason: { type: String, default: "", trim: true },
        cancelNotes: { type: String, default: "", trim: true },
        cancelledAt: { type: Date, default: null },
        cancelledBy: { type: odm.Schema.Types.ObjectId, ref: "User", default: null },
        /** Frozen at cancel time so history stays even if employee changes role later */
        cancelledBySnapshot: {
            userId: { type: odm.Schema.Types.ObjectId, ref: "User", default: null },
            name: { type: String, default: "", trim: true },
            email: { type: String, default: "", trim: true },
            designation: { type: String, default: "", trim: true },
            department: { type: String, default: "", trim: true },
        },
        convertedCustomer: {
            type: odm.Schema.Types.ObjectId,
            ref: "Customer",
            default: null,
        },
        convertedAt: { type: Date, default: null },
        createdBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

leadSchema.index({ name: 1 });
leadSchema.index({ phone: 1 });
leadSchema.index({ status: 1 });
leadSchema.index({ leadSource: 1 });
leadSchema.index({ tripType: 1 });
leadSchema.index({ travelDate: 1 });
leadSchema.index({ assignedTo: 1 });
leadSchema.index({ zone: 1 });
leadSchema.index({ createdAt: -1 });

leadSchema.pre("validate", function () {
    if (!this.code) this.code = makeLeadCode();
});

module.exports = odm.model("Lead", leadSchema);
module.exports.makeLeadCode = makeLeadCode;
module.exports.LEAD_SOURCES = LEAD_SOURCES;
module.exports.LEAD_STATUSES = LEAD_STATUSES;
module.exports.LEGACY_LEAD_STATUSES = LEGACY_LEAD_STATUSES;
module.exports.TERMINAL_STATUSES = TERMINAL_STATUSES;
module.exports.LEAD_STATUS_TRANSITIONS = LEAD_STATUS_TRANSITIONS;
