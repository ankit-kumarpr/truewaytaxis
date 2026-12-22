const odm = require("../db/odm");

const FOLLOW_UP_TYPES = [
    "PHONE_CALL",
    "WHATSAPP",
    "SMS",
    "EMAIL",
    "MEETING",
    "OTHER",
];

const CUSTOMER_RESPONSES = [
    "INTERESTED",
    "NOT_INTERESTED",
    "NEED_TIME",
    "ASKED_FOR_QUOTATION",
    "PRICE_DISCUSSION",
    "CALL_BACK_LATER",
];

const FOLLOW_UP_STATUSES = ["PENDING", "COMPLETED", "MISSED", "RESCHEDULED"];

const leadFollowUpSchema = new odm.Schema(
    {
        lead: {
            type: odm.Schema.Types.ObjectId,
            ref: "Lead",
            required: true,
            index: true,
        },
        followUpDate: { type: Date, required: true },
        followUpTime: { type: String, default: "", trim: true },
        followUpType: {
            type: String,
            enum: FOLLOW_UP_TYPES,
            required: true,
        },
        purpose: { type: String, default: "", trim: true },
        discussionNotes: { type: String, default: "", trim: true },
        customerResponse: {
            type: String,
            enum: [...CUSTOMER_RESPONSES, ""],
            default: "",
        },
        nextFollowUpDate: { type: Date, default: null },
        nextFollowUpTime: { type: String, default: "", trim: true },
        nextFollowUpNotes: { type: String, default: "", trim: true },
        status: {
            type: String,
            enum: FOLLOW_UP_STATUSES,
            default: "PENDING",
        },
        completedAt: { type: Date, default: null },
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
        deletedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

leadFollowUpSchema.index({ lead: 1, followUpDate: -1 });
leadFollowUpSchema.index({ status: 1, followUpDate: 1 });
leadFollowUpSchema.index({ nextFollowUpDate: 1 });

module.exports = odm.model("LeadFollowUp", leadFollowUpSchema);
module.exports.FOLLOW_UP_TYPES = FOLLOW_UP_TYPES;
module.exports.CUSTOMER_RESPONSES = CUSTOMER_RESPONSES;
module.exports.FOLLOW_UP_STATUSES = FOLLOW_UP_STATUSES;
