const odm = require("../db/odm");

const leadActivityLogSchema = new odm.Schema(
    {
        lead: {
            type: odm.Schema.Types.ObjectId,
            ref: "Lead",
            required: true,
            index: true,
        },
        type: {
            type: String,
            enum: [
                "STATUS_CHANGE",
                "FOLLOW_UP",
                "QUOTATION",
                "COMMUNICATION",
                "PAYMENT",
                "DOCUMENT",
                "BOOKING",
                "INVOICE",
                "NOTE",
                "FEEDBACK",
                "SYSTEM",
            ],
            default: "SYSTEM",
        },
        title: { type: String, default: "", trim: true },
        message: { type: String, default: "", trim: true },
        previousStatus: { type: String, default: null },
        newStatus: { type: String, default: null },
        reason: { type: String, default: "", trim: true },
        meta: { type: odm.Schema.Types.Mixed, default: {} },
        createdBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

leadActivityLogSchema.index({ lead: 1, createdAt: -1 });

module.exports = odm.model("LeadActivityLog", leadActivityLogSchema);
