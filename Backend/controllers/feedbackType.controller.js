const odm = require("../db/odm");
const FeedbackType = require("../models/FeedbackType");
const LeadFeedback = require("../models/LeadFeedback");

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePagination = (page, limit) => {
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const skip = (pageNum - 1) * limitNum;
    return { pageNum, limitNum, skip };
};

const cleanText = (value, max) => String(value || "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);

const createFeedbackType = async (req, res, next) => {
    try {
        const name = cleanText(req.body?.name, 80);
        const description = cleanText(req.body?.description, 300);
        if (!name) {
            return res.status(400).json({ success: false, message: "Feedback type name is required" });
        }

        const duplicate = await FeedbackType.findOne({
            name: { $regex: `^${escapeRegex(name)}$`, $options: "i" },
        }).lean();
        if (duplicate) {
            return res.status(409).json({ success: false, message: "Feedback type already exists" });
        }

        const doc = await FeedbackType.create({
            name,
            description,
            createdBy: req.user._id,
            updatedBy: req.user._id,
        });

        res.status(201).json({ success: true, data: doc, message: "Feedback type created" });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ success: false, message: "Feedback type already exists" });
        }
        next(error);
    }
};

const getFeedbackTypes = async (req, res, next) => {
    try {
        const { search, status, page = 1, limit = 10 } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);
        const filter = {};

        if (status) {
            const normalized = String(status).trim().toUpperCase();
            if (!["ACTIVE", "INACTIVE"].includes(normalized)) {
                return res.status(400).json({ success: false, message: "Invalid status. Use ACTIVE or INACTIVE" });
            }
            filter.status = normalized;
        }

        const q = cleanText(search, 80);
        if (q) {
            const rx = { $regex: escapeRegex(q), $options: "i" };
            filter.$or = [{ name: rx }, { description: rx }];
        }

        const [total, rows] = await Promise.all([
            FeedbackType.countDocuments(filter),
            FeedbackType.find(filter).skip(skip).limit(limitNum).sort({ name: 1 }).lean(),
        ]);

        res.status(200).json({
            success: true,
            data: rows,
            pagination: {
                total,
                page: pageNum,
                pages: Math.ceil(total / limitNum) || 1,
                limit: limitNum,
            },
        });
    } catch (error) {
        next(error);
    }
};

const getFeedbackTypeById = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid feedback type ID" });
        }
        const doc = await FeedbackType.findById(req.params.id).lean();
        if (!doc) {
            return res.status(404).json({ success: false, message: "Feedback type not found" });
        }
        res.status(200).json({ success: true, data: doc });
    } catch (error) {
        next(error);
    }
};

const updateFeedbackType = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid feedback type ID" });
        }

        const doc = await FeedbackType.findById(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Feedback type not found" });
        }

        if (req.body?.name != null) {
            const name = cleanText(req.body.name, 80);
            if (!name) {
                return res.status(400).json({ success: false, message: "Feedback type name is required" });
            }
            const duplicate = await FeedbackType.findOne({
                _id: { $ne: doc._id },
                name: { $regex: `^${escapeRegex(name)}$`, $options: "i" },
            }).lean();
            if (duplicate) {
                return res.status(409).json({ success: false, message: "Feedback type already exists" });
            }
            doc.name = name;
        }
        if (req.body?.description != null) {
            doc.description = cleanText(req.body.description, 300);
        }
        doc.updatedBy = req.user._id;
        await doc.save();

        res.status(200).json({ success: true, data: doc, message: "Feedback type updated" });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ success: false, message: "Feedback type already exists" });
        }
        next(error);
    }
};

const changeFeedbackTypeStatus = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid feedback type ID" });
        }
        const status = String(req.body?.status || "").trim().toUpperCase();
        if (!["ACTIVE", "INACTIVE"].includes(status)) {
            return res.status(400).json({ success: false, message: "Invalid status value. Use ACTIVE or INACTIVE" });
        }

        const doc = await FeedbackType.findById(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Feedback type not found" });
        }
        doc.status = status;
        doc.updatedBy = req.user._id;
        await doc.save();

        res.status(200).json({ success: true, data: doc, message: `Feedback type marked as ${status}` });
    } catch (error) {
        next(error);
    }
};

const deleteFeedbackType = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid feedback type ID" });
        }

        const doc = await FeedbackType.findById(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Feedback type not found" });
        }

        const used = await LeadFeedback.countDocuments({ feedbackType: doc._id });
        if (used > 0) {
            return res.status(400).json({
                success: false,
                message: "This feedback type is used by submitted feedback. Mark it inactive instead.",
            });
        }

        await FeedbackType.findByIdAndDelete(doc._id);
        res.status(200).json({ success: true, message: "Feedback type deleted successfully" });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    createFeedbackType,
    getFeedbackTypes,
    getFeedbackTypeById,
    updateFeedbackType,
    changeFeedbackTypeStatus,
    deleteFeedbackType,
};
