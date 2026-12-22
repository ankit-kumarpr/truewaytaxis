const odm = require("../db/odm");

const leadFeedbackSchema = new odm.Schema(
    {
        lead: {
            type: odm.Schema.Types.ObjectId,
            ref: "Lead",
            required: true,
        },
        feedbackType: {
            type: odm.Schema.Types.ObjectId,
            ref: "FeedbackType",
            required: true,
        },
        rating: {
            type: Number,
            required: true,
            min: 1,
            max: 5,
        },
        comment: {
            type: String,
            default: "",
            trim: true,
        },
        feedbackDate: {
            type: Date,
            required: true,
        },
        createdBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
        },
        updatedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
        },
    },
    { timestamps: true }
);

module.exports = odm.model("LeadFeedback", leadFeedbackSchema);
