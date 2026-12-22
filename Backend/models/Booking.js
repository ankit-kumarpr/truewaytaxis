const odm = require("../db/odm");
const crypto = require("crypto");

const makeBookingCode = () => `bkg_${crypto.randomBytes(10).toString("hex")}`;

const PAYMENT_MODES = ["COMPANY", "DRIVER", "BOTH"];
const COLLECTION_TYPES = ["FULL", "HALF"];
const PAYMENT_STATUSES = ["UNPAID", "PARTIALLY_PAID", "PAID"];
const BOOKING_STATUSES = ["CONFIRMED", "IN_TRIP", "COMPLETED", "CANCELLED"];
const ASSIGNMENT_STATUSES = ["UNASSIGNED", "ASSIGNED"];
const TRIP_STATUSES = ["NOT_STARTED", "STARTED", "COMPLETED"];

const mediaSchema = new odm.Schema(
    {
        key: { type: String, default: "document", trim: true },
        name: { type: String, default: "", trim: true },
        url: { type: String, required: true },
        publicId: { type: String, default: "" },
        resourceType: { type: String, default: "image" },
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
    { _id: true }
);

const bookingSchema = new odm.Schema(
    {
        code: {
            type: String,
            unique: true,
            sparse: true,
            default: makeBookingCode,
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
            unique: true,
        },
        quotation: {
            type: odm.Schema.Types.ObjectId,
            ref: "Quotation",
            required: true,
        },
        status: {
            type: String,
            enum: BOOKING_STATUSES,
            default: "CONFIRMED",
        },

        /** Final trip snapshot */
        customerName: { type: String, required: true, trim: true },
        customerPhone: { type: String, required: true, trim: true },
        customerEmail: { type: String, default: "", trim: true },
        travelDate: { type: Date, required: true },
        travelEndDate: { type: Date, default: null },
        pickupTime: { type: String, default: "", trim: true },
        pickupAddress: { type: String, required: true, trim: true },
        dropAddress: { type: String, required: true, trim: true },
        locationsSameAsLead: { type: Boolean, default: true },
        travelType: { type: String, default: "", trim: true },
        vehicleType: { type: String, default: "", trim: true },
        totalDays: { type: Number, default: 1, min: 1 },
        specialNotes: { type: String, default: "", trim: true },

        totalAmount: { type: Number, required: true, min: 0 },

        paymentMode: {
            type: String,
            enum: PAYMENT_MODES,
            required: true,
        },
        /** For COMPANY / DRIVER */
        collectionType: {
            type: String,
            enum: [...COLLECTION_TYPES, ""],
            default: "FULL",
        },
        advancePercent: { type: Number, default: 50, min: 0, max: 100 },
        requiredAdvance: { type: Number, default: 0, min: 0 },

        /** BOTH mode */
        companyPercent: { type: Number, default: 0, min: 0, max: 100 },
        driverPercent: { type: Number, default: 0, min: 0, max: 100 },
        companyShare: { type: Number, default: 0, min: 0 },
        driverShare: { type: Number, default: 0, min: 0 },
        companyCollectionType: {
            type: String,
            enum: [...COLLECTION_TYPES, ""],
            default: "FULL",
        },
        driverCollectionType: {
            type: String,
            enum: [...COLLECTION_TYPES, ""],
            default: "FULL",
        },
        companyAdvancePercent: { type: Number, default: 50, min: 0, max: 100 },
        driverAdvancePercent: { type: Number, default: 50, min: 0, max: 100 },
        companyRequiredAdvance: { type: Number, default: 0, min: 0 },
        driverRequiredAdvance: { type: Number, default: 0, min: 0 },

        companyReceived: { type: Number, default: 0, min: 0 },
        driverReceived: { type: Number, default: 0, min: 0 },
        totalReceived: { type: Number, default: 0, min: 0 },
        paymentStatus: {
            type: String,
            enum: PAYMENT_STATUSES,
            default: "UNPAID",
        },

        documents: { type: [mediaSchema], default: [] },

        /** Fleet assignment — filled after booking confirm */
        assignmentStatus: {
            type: String,
            enum: ASSIGNMENT_STATUSES,
            default: "UNASSIGNED",
        },
        vendor: {
            type: odm.Schema.Types.ObjectId,
            ref: "Vendor",
            default: null,
        },
        driver: {
            type: odm.Schema.Types.ObjectId,
            ref: "Driver",
            default: null,
        },
        vehicle: {
            type: odm.Schema.Types.ObjectId,
            ref: "Vehicle",
            default: null,
        },
        assignedAt: { type: Date, default: null },
        assignedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        /** Optional amounts set at fleet assign (driver settlement) */
        driverFare: { type: Number, default: null, min: 0 },
        driverAdvancePaid: { type: Number, default: null, min: 0 },
        /** Auto: max(0, driverFare - driverAdvancePaid) when fare is set */
        driverPending: { type: Number, default: null, min: 0 },

        /**
         * Company → driver payout for this trip (accounts desk).
         * Separate from driverReceived (customer paid to driver).
         */
        driverPayoutPaid: { type: Number, default: 0, min: 0 },
        driverPayoutStatus: {
            type: String,
            enum: ["UNPAID", "PARTIAL", "PAID"],
            default: "UNPAID",
        },
        driverPayoutLocked: { type: Boolean, default: false },
        driverPayoutLockedAt: { type: Date, default: null },
        driverPayoutLockedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        driverPayoutLastMethod: { type: String, default: "", trim: true },
        driverPayoutLastReference: { type: String, default: "", trim: true },
        driverPayoutLastNotes: { type: String, default: "", trim: true },
        driverPayoutLastAt: { type: Date, default: null },
        driverPayoutHistory: [
            {
                amount: { type: Number, required: true, min: 0.01 },
                method: { type: String, default: "", trim: true },
                /** FULL | HALF | PARTIAL — same idea as customer payment type */
                payoutType: {
                    type: String,
                    enum: ["FULL", "HALF", "PARTIAL", ""],
                    default: "",
                    trim: true,
                },
                reference: { type: String, default: "", trim: true },
                notes: { type: String, default: "", trim: true },
                paymentDate: { type: Date, default: Date.now },
                proof: {
                    url: { type: String, default: "" },
                    publicId: { type: String, default: "" },
                    resourceType: { type: String, default: "image" },
                    originalName: { type: String, default: "" },
                    mimeType: { type: String, default: "" },
                    size: { type: Number, default: 0 },
                    uploadedAt: { type: Date, default: null },
                },
                recordedBy: {
                    type: odm.Schema.Types.ObjectId,
                    ref: "User",
                    default: null,
                },
                createdAt: { type: Date, default: Date.now },
            },
        ],
        /** Required when fleet is changed after trip start */
        fleetChangeReason: { type: String, default: "", trim: true },
        fleetChangedAt: { type: Date, default: null },
        fleetChangedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },

        /** Trip lifecycle — complete is admin-only in API */
        tripStatus: {
            type: String,
            enum: TRIP_STATUSES,
            default: "NOT_STARTED",
        },
        tripStartedAt: { type: Date, default: null },
        tripStartedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        tripCompletedAt: { type: Date, default: null },
        tripCompletedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },

        confirmedAt: { type: Date, default: null },
        confirmedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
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

bookingSchema.index({ status: 1 });
bookingSchema.index({ travelDate: 1 });
bookingSchema.index({ paymentStatus: 1 });
bookingSchema.index({ assignmentStatus: 1 });
bookingSchema.index({ tripStatus: 1 });
bookingSchema.index({ vendor: 1 });
bookingSchema.index({ driver: 1 });
bookingSchema.index({ vehicle: 1 });

bookingSchema.pre("validate", function () {
    if (!this.code) this.code = makeBookingCode();
});

module.exports = odm.model("Booking", bookingSchema);
module.exports.makeBookingCode = makeBookingCode;
module.exports.PAYMENT_MODES = PAYMENT_MODES;
module.exports.COLLECTION_TYPES = COLLECTION_TYPES;
module.exports.PAYMENT_STATUSES = PAYMENT_STATUSES;
module.exports.BOOKING_STATUSES = BOOKING_STATUSES;
module.exports.ASSIGNMENT_STATUSES = ASSIGNMENT_STATUSES;
module.exports.TRIP_STATUSES = TRIP_STATUSES;
