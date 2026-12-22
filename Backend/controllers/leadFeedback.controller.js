const odm = require("../db/odm");
const Lead = require("../models/Lead");
const FeedbackType = require("../models/FeedbackType");
const LeadFeedback = require("../models/LeadFeedback");
const { logLeadActivity } = require("../utils/leadWorkflow");

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const parsePagination = (page, limit) => {
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const skip = (pageNum - 1) * limitNum;
    return { pageNum, limitNum, skip };
};

const cleanText = (value, max) =>
    String(value || "")
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
        .trim()
        .slice(0, max);

const findLeadByRef = async (raw) => {
    const ref = String(raw || "").trim();
    if (!ref || ref.length > 40 || !/^[A-Za-z0-9_]+$/.test(ref)) return null;
    if (/^led_[A-Za-z0-9]{8,40}$/.test(ref)) return Lead.findOne({ code: ref });
    return Lead.findOne({ uniqueId: ref.toUpperCase() });
};

const parseFeedbackDate = (raw) => {
    const value = String(raw || "").trim();
    if (!DATE_RE.test(value)) return null;
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
    return date;
};

const parseRating = (raw) => {
    const rating = Number(raw);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return null;
    return rating;
};

const applyDateFilter = (filter, dateFrom, dateTo) => {
    if (dateFrom && !DATE_RE.test(String(dateFrom))) {
        const err = new Error("dateFrom must be YYYY-MM-DD");
        err.status = 400;
        throw err;
    }
    if (dateTo && !DATE_RE.test(String(dateTo))) {
        const err = new Error("dateTo must be YYYY-MM-DD");
        err.status = 400;
        throw err;
    }
    if (dateFrom || dateTo) {
        filter.feedbackDate = {};
        if (dateFrom) filter.feedbackDate.$gte = new Date(`${dateFrom}T00:00:00.000Z`);
        if (dateTo) filter.feedbackDate.$lte = new Date(`${dateTo}T23:59:59.999Z`);
    }
};

const buildFeedbackFilter = async (query, fixedLeadId = null) => {
    const filter = {};
    if (fixedLeadId) filter.lead = fixedLeadId;

    const leadRef = String(query.leadId || query.leadCode || "").trim();
    if (leadRef) {
        const lead = await findLeadByRef(leadRef);
        if (!lead) return { empty: true, filter };
        if (fixedLeadId && String(lead._id) !== String(fixedLeadId)) return { empty: true, filter };
        filter.lead = lead._id;
    }

    const typeId = String(query.feedbackType || "").trim();
    if (typeId) {
        if (!odm.Types.ObjectId.isValid(typeId)) {
            const err = new Error("Invalid feedback type");
            err.status = 400;
            throw err;
        }
        filter.feedbackType = typeId;
    }

    if (query.rating != null && String(query.rating).trim() !== "") {
        const rating = parseRating(query.rating);
        if (!rating) {
            const err = new Error("Rating must be a whole number from 1 to 5");
            err.status = 400;
            throw err;
        }
        filter.rating = rating;
    }

    applyDateFilter(filter, query.dateFrom, query.dateTo);

    const search = cleanText(query.search, 80);
    if (search) {
        const rx = { $regex: escapeRegex(search), $options: "i" };
        const leads = await Lead.find({
            $or: [{ name: rx }, { phone: rx }, { uniqueId: rx }, { code: rx }],
        })
            .select("_id")
            .limit(200)
            .lean();
        const leadIds = leads.map((row) => row._id);
        const searchOr = [{ comment: rx }];
        if (leadIds.length) searchOr.push({ lead: { $in: leadIds } });
        filter.$and = [...(filter.$and || []), { $or: searchOr }];
    }

    return { empty: false, filter };
};

const populateFeedback = (query) =>
    query
        .populate("lead", "code uniqueId name phone status")
        .populate("feedbackType", "name status")
        .populate("createdBy", "name email")
        .populate("updatedBy", "name email");

const toPublic = (doc) => {
    const row = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
    return {
        id: String(row._id),
        _id: String(row._id),
        rating: row.rating,
        comment: row.comment || "",
        feedbackDate: row.feedbackDate,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        lead: row.lead
            ? {
                  id: String(row.lead._id || row.lead),
                  code: row.lead.code || "",
                  uniqueId: row.lead.uniqueId || "",
                  name: row.lead.name || "",
                  phone: row.lead.phone || "",
                  status: row.lead.status || "",
              }
            : null,
        feedbackType: row.feedbackType
            ? {
                  id: String(row.feedbackType._id || row.feedbackType),
                  name: row.feedbackType.name || "",
                  status: row.feedbackType.status || "",
              }
            : null,
        createdBy: row.createdBy
            ? { id: String(row.createdBy._id || row.createdBy), name: row.createdBy.name || "" }
            : null,
        updatedBy: row.updatedBy
            ? { id: String(row.updatedBy._id || row.updatedBy), name: row.updatedBy.name || "" }
            : null,
    };
};

const listFeedback = async (req, res, next) => {
    try {
        const fixedLead = req.params.code ? await findLeadByRef(req.params.code) : null;
        if (req.params.code && !fixedLead) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }

        const { pageNum, limitNum, skip } = parsePagination(req.query.page, req.query.limit);
        const built = await buildFeedbackFilter(req.query, fixedLead?._id || null);
        if (built.empty) {
            return res.status(200).json({
                success: true,
                data: [],
                pagination: { total: 0, page: pageNum, pages: 1, limit: limitNum },
            });
        }

        const [total, rows] = await Promise.all([
            LeadFeedback.countDocuments(built.filter),
            populateFeedback(
                LeadFeedback.find(built.filter).sort({ feedbackDate: -1, createdAt: -1 }).skip(skip).limit(limitNum)
            ),
        ]);

        res.status(200).json({
            success: true,
            data: rows.map(toPublic),
            pagination: {
                total,
                page: pageNum,
                pages: Math.ceil(total / limitNum) || 1,
                limit: limitNum,
            },
        });
    } catch (error) {
        if (error.status) return res.status(error.status).json({ success: false, message: error.message });
        next(error);
    }
};

const getFeedbackSummary = async (req, res, next) => {
    try {
        const built = await buildFeedbackFilter(req.query);
        if (built.empty) {
            return res.status(200).json({
                success: true,
                data: { total: 0, averageRating: 0, byType: [], byRating: [] },
            });
        }

        const [totals, byType, byRating] = await Promise.all([
            LeadFeedback.aggregate([
                { $match: built.filter },
                { $group: { _id: null, total: { $sum: 1 }, ratingSum: { $sum: "$rating" } } },
            ]),
            LeadFeedback.aggregate([
                { $match: built.filter },
                { $group: { _id: "$feedbackType", total: { $sum: 1 }, ratingSum: { $sum: "$rating" } } },
            ]),
            LeadFeedback.aggregate([
                { $match: built.filter },
                { $group: { _id: "$rating", total: { $sum: 1 } } },
            ]),
        ]);

        const total = totals[0]?.total || 0;
        const ratingSum = totals[0]?.ratingSum || 0;
        const typeIds = byType.map((row) => row._id).filter((id) => odm.Types.ObjectId.isValid(id));
        const types = typeIds.length
            ? await FeedbackType.find({ _id: { $in: typeIds } }).select("name").lean()
            : [];
        const typeName = new Map(types.map((row) => [String(row._id), row.name]));

        res.status(200).json({
            success: true,
            data: {
                total,
                averageRating: total ? Math.round((ratingSum / total) * 10) / 10 : 0,
                byType: byType.map((row) => ({
                    feedbackTypeId: String(row._id || ""),
                    name: typeName.get(String(row._id)) || "Unknown",
                    total: row.total || 0,
                    averageRating: row.total ? Math.round((row.ratingSum / row.total) * 10) / 10 : 0,
                })),
                byRating: [1, 2, 3, 4, 5].map((rating) => ({
                    rating,
                    total: byRating.find((row) => Number(row._id) === rating)?.total || 0,
                })),
            },
        });
    } catch (error) {
        if (error.status) return res.status(error.status).json({ success: false, message: error.message });
        next(error);
    }
};

const getFeedbackById = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid feedback ID" });
        }
        const doc = await populateFeedback(LeadFeedback.findById(req.params.id));
        if (!doc) return res.status(404).json({ success: false, message: "Feedback not found" });
        res.status(200).json({ success: true, data: toPublic(doc) });
    } catch (error) {
        next(error);
    }
};

const resolveActiveType = async (typeId, { allowInactiveId = null } = {}) => {
    if (!odm.Types.ObjectId.isValid(typeId)) {
        const err = new Error("Feedback type is required");
        err.status = 400;
        throw err;
    }
    const type = await FeedbackType.findById(typeId);
    if (!type) {
        const err = new Error("Feedback type not found");
        err.status = 404;
        throw err;
    }
    if (type.status !== "ACTIVE" && String(type._id) !== String(allowInactiveId || "")) {
        const err = new Error("Feedback type is inactive");
        err.status = 400;
        throw err;
    }
    return type;
};

const lookupLead = async (req, res, next) => {
    try {
        const lead = await findLeadByRef(req.query.leadId || req.query.leadCode);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        res.status(200).json({
            success: true,
            data: {
                code: lead.code,
                uniqueId: lead.uniqueId || "",
                name: lead.name || "",
                phone: lead.phone || "",
                status: lead.status || "",
            },
        });
    } catch (error) {
        next(error);
    }
};

const createLeadFeedback = async (req, res, next) => {
    try {
        const lead = await findLeadByRef(req.params.code || req.body?.leadId || req.body?.leadCode);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const type = await resolveActiveType(req.body?.feedbackType);
        const rating = parseRating(req.body?.rating);
        if (!rating) {
            return res.status(400).json({ success: false, message: "Rating must be a whole number from 1 to 5" });
        }
        const feedbackDate = parseFeedbackDate(req.body?.feedbackDate);
        if (!feedbackDate) {
            return res.status(400).json({ success: false, message: "Feedback date must be YYYY-MM-DD" });
        }
        const comment = cleanText(req.body?.comment, 2000);

        const doc = await LeadFeedback.create({
            lead: lead._id,
            feedbackType: type._id,
            rating,
            comment,
            feedbackDate,
            createdBy: req.user._id,
            updatedBy: req.user._id,
        });

        await logLeadActivity({
            leadId: lead._id,
            type: "FEEDBACK",
            title: "Feedback submitted",
            message: `${type.name} · ${rating}/5`,
            meta: { feedbackId: doc._id, feedbackType: type.name, rating },
            userId: req.user._id,
        });

        const saved = await populateFeedback(LeadFeedback.findById(doc._id));
        res.status(201).json({ success: true, data: toPublic(saved), message: "Feedback submitted" });
    } catch (error) {
        if (error.status) return res.status(error.status).json({ success: false, message: error.message });
        next(error);
    }
};

const updateLeadFeedback = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid feedback ID" });
        }
        const doc = await LeadFeedback.findById(req.params.id);
        if (!doc) return res.status(404).json({ success: false, message: "Feedback not found" });

        if (req.body?.feedbackType != null) {
            const type = await resolveActiveType(req.body.feedbackType, { allowInactiveId: doc.feedbackType });
            doc.feedbackType = type._id;
        }
        if (req.body?.rating != null) {
            const rating = parseRating(req.body.rating);
            if (!rating) {
                return res.status(400).json({ success: false, message: "Rating must be a whole number from 1 to 5" });
            }
            doc.rating = rating;
        }
        if (req.body?.feedbackDate != null) {
            const feedbackDate = parseFeedbackDate(req.body.feedbackDate);
            if (!feedbackDate) {
                return res.status(400).json({ success: false, message: "Feedback date must be YYYY-MM-DD" });
            }
            doc.feedbackDate = feedbackDate;
        }
        if (req.body?.comment != null) {
            doc.comment = cleanText(req.body.comment, 2000);
        }
        doc.updatedBy = req.user._id;
        await doc.save();

        await logLeadActivity({
            leadId: doc.lead,
            type: "FEEDBACK",
            title: "Feedback updated",
            meta: { feedbackId: doc._id, rating: doc.rating },
            userId: req.user._id,
        });

        const saved = await populateFeedback(LeadFeedback.findById(doc._id));
        res.status(200).json({ success: true, data: toPublic(saved), message: "Feedback updated" });
    } catch (error) {
        if (error.status) return res.status(error.status).json({ success: false, message: error.message });
        next(error);
    }
};

const deleteLeadFeedback = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid feedback ID" });
        }
        const doc = await LeadFeedback.findById(req.params.id);
        if (!doc) return res.status(404).json({ success: false, message: "Feedback not found" });

        await LeadFeedback.findByIdAndDelete(doc._id);
        await logLeadActivity({
            leadId: doc.lead,
            type: "FEEDBACK",
            title: "Feedback deleted",
            meta: { feedbackId: doc._id },
            userId: req.user._id,
        });

        res.status(200).json({ success: true, message: "Feedback deleted" });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    listFeedback,
    getFeedbackSummary,
    getFeedbackById,
    lookupLead,
    createLeadFeedback,
    updateLeadFeedback,
    deleteLeadFeedback,
};
