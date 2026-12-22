const odm = require("../db/odm");

const CHANNELS = ["WHATSAPP", "EMAIL", "SMS"];

const invoiceCommunicationSchema = new odm.Schema(
    {
        invoice: {
            type: odm.Schema.Types.ObjectId,
            ref: "Invoice",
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
        recipient: { type: String, default: "", trim: true },
        subject: { type: String, default: "", trim: true },
        message: { type: String, default: "", trim: true },
        status: {
            type: String,
            enum: ["PENDING", "SENT", "FAILED"],
            default: "PENDING",
        },
        providerMessageId: { type: String, default: "" },
        failureReason: { type: String, default: "" },
        shareUrl: { type: String, default: "" },
        initiatedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        sentAt: { type: Date, default: null },
    },
    { timestamps: true }
);

invoiceCommunicationSchema.index({ invoice: 1, createdAt: -1 });

module.exports = odm.model("InvoiceCommunication", invoiceCommunicationSchema);
module.exports.CHANNELS = CHANNELS;
