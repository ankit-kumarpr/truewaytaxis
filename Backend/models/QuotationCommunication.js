const odm = require("../db/odm");

const CHANNELS = ["WHATSAPP", "EMAIL", "SMS"];
const DELIVERY_STATUSES = ["PENDING", "SENT", "DELIVERED", "FAILED"];

const quotationCommunicationSchema = new odm.Schema(
    {
        quotation: {
            type: odm.Schema.Types.ObjectId,
            ref: "Quotation",
            required: true,
            index: true,
        },
        lead: {
            type: odm.Schema.Types.ObjectId,
            ref: "Lead",
            required: true,
            index: true,
        },
        channel: {
            type: String,
            enum: CHANNELS,
            required: true,
        },
        recipient: { type: String, required: true, trim: true },
        subject: { type: String, default: "", trim: true },
        message: { type: String, default: "", trim: true },
        status: {
            type: String,
            enum: DELIVERY_STATUSES,
            default: "PENDING",
        },
        providerMessageId: { type: String, default: "", trim: true },
        failureReason: { type: String, default: "", trim: true },
        /** For WhatsApp manual share / wa.me deep link */
        shareUrl: { type: String, default: "", trim: true },
        initiatedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        sentAt: { type: Date, default: null },
    },
    { timestamps: true }
);

quotationCommunicationSchema.index({ quotation: 1, createdAt: -1 });

module.exports = odm.model("QuotationCommunication", quotationCommunicationSchema);
module.exports.CHANNELS = CHANNELS;
module.exports.DELIVERY_STATUSES = DELIVERY_STATUSES;
