const FeedbackType = require("../models/FeedbackType");

const DEFAULT_FEEDBACK_TYPES = [
    { name: "Customer Feedback", description: "Feedback collected from the customer for this lead." },
    { name: "Driver Feedback", description: "Feedback about the driver for this lead." },
    { name: "Service Feedback", description: "Feedback about trip service and coordination." },
];

const seedFeedbackTypes = async () => {
    const existing = await FeedbackType.countDocuments({});
    if (existing > 0) return 0;

    await FeedbackType.insertMany(
        DEFAULT_FEEDBACK_TYPES.map((item) => ({
            ...item,
            status: "ACTIVE",
        }))
    );
    return DEFAULT_FEEDBACK_TYPES.length;
};

module.exports = { seedFeedbackTypes, DEFAULT_FEEDBACK_TYPES };
