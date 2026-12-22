const Lead = require("../models/Lead");
const LeadFollowUp = require("../models/LeadFollowUp");
const {
    FOLLOW_UP_TYPES,
    CUSTOMER_RESPONSES,
    FOLLOW_UP_STATUSES,
} = require("../models/LeadFollowUp");
const { changeLeadStatus, logLeadActivity } = require("../utils/leadWorkflow");

const findLeadByCode = async (code) => {
    const ref = String(code || "").trim();
    if (!ref || !ref.startsWith("led_")) return null;
    return Lead.findOne({ code: ref });
};

const startOfDay = (d = new Date()) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
};

const endOfDay = (d = new Date()) => {
    const x = new Date(d);
    x.setHours(23, 59, 59, 999);
    return x;
};

const toPublic = (doc) => {
    if (!doc) return null;
    const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
    delete obj.__v;
    obj.id = String(obj._id);
    if (obj.createdBy && typeof obj.createdBy === "object") {
        obj.createdBy = {
            id: String(obj.createdBy._id || ""),
            name: obj.createdBy.name || "",
            email: obj.createdBy.email || "",
        };
    }
    if (obj.updatedBy && typeof obj.updatedBy === "object") {
        obj.updatedBy = {
            id: String(obj.updatedBy._id || ""),
            name: obj.updatedBy.name || "",
        };
    }
    return obj;
};

const parseFollowUpBody = (body = {}, { partial = false } = {}) => {
    const out = {};

    if (!partial || body.followUpDate != null) {
        const d = body.followUpDate ? new Date(body.followUpDate) : null;
        if (!d || Number.isNaN(d.getTime())) {
            const err = new Error("Follow-up date is required");
            err.status = 400;
            throw err;
        }
        out.followUpDate = d;
    }

    if (!partial || body.followUpTime != null) {
        out.followUpTime = String(body.followUpTime || "").trim();
    }

    if (!partial || body.followUpType != null) {
        const t = String(body.followUpType || "").trim().toUpperCase();
        if (!FOLLOW_UP_TYPES.includes(t)) {
            const err = new Error(`Follow-up type must be one of: ${FOLLOW_UP_TYPES.join(", ")}`);
            err.status = 400;
            throw err;
        }
        out.followUpType = t;
    }

    if (!partial || body.purpose != null) out.purpose = String(body.purpose || "").trim();
    if (!partial || body.discussionNotes != null) {
        out.discussionNotes = String(body.discussionNotes || "").trim();
    }

    if (!partial || body.customerResponse != null) {
        const r = String(body.customerResponse || "").trim().toUpperCase();
        if (r && !CUSTOMER_RESPONSES.includes(r)) {
            const err = new Error(`Customer response must be one of: ${CUSTOMER_RESPONSES.join(", ")}`);
            err.status = 400;
            throw err;
        }
        out.customerResponse = r || "";
    }

    if (!partial || body.nextFollowUpDate != null) {
        if (!body.nextFollowUpDate) out.nextFollowUpDate = null;
        else {
            const nd = new Date(body.nextFollowUpDate);
            if (Number.isNaN(nd.getTime())) {
                const err = new Error("Invalid next follow-up date");
                err.status = 400;
                throw err;
            }
            out.nextFollowUpDate = nd;
        }
    }

    if (!partial || body.nextFollowUpTime != null) {
        out.nextFollowUpTime = String(body.nextFollowUpTime || "").trim();
    }
    if (!partial || body.nextFollowUpNotes != null) {
        out.nextFollowUpNotes = String(body.nextFollowUpNotes || "").trim();
    }

    if (!partial || body.status != null) {
        const st = String(body.status || "PENDING").trim().toUpperCase();
        if (!FOLLOW_UP_STATUSES.includes(st)) {
            const err = new Error(`Follow-up status must be one of: ${FOLLOW_UP_STATUSES.join(", ")}`);
            err.status = 400;
            throw err;
        }
        out.status = st;
    }

    return out;
};

const listFollowUps = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const filter = { lead: lead._id, isDeleted: false };
        const scope = String(req.query.filter || req.query.scope || "").toLowerCase();
        const todayStart = startOfDay();
        const todayEnd = endOfDay();
        const tomorrowStart = startOfDay(new Date(Date.now() + 86400000));
        const tomorrowEnd = endOfDay(new Date(Date.now() + 86400000));

        if (scope === "today") {
            filter.followUpDate = { $gte: todayStart, $lte: todayEnd };
            filter.status = { $in: ["PENDING", "RESCHEDULED", "MISSED"] };
        } else if (scope === "tomorrow") {
            filter.followUpDate = { $gte: tomorrowStart, $lte: tomorrowEnd };
        } else if (scope === "upcoming") {
            filter.followUpDate = { $gt: todayEnd };
            filter.status = { $in: ["PENDING", "RESCHEDULED"] };
        } else if (scope === "overdue") {
            filter.followUpDate = { $lt: todayStart };
            filter.status = { $in: ["PENDING", "RESCHEDULED", "MISSED"] };
        } else if (scope === "completed") {
            filter.status = "COMPLETED";
        } else if (req.query.status) {
            const st = String(req.query.status).toUpperCase();
            if (FOLLOW_UP_STATUSES.includes(st)) filter.status = st;
        }

        const rows = await LeadFollowUp.find(filter)
            .populate("createdBy", "name email")
            .populate("updatedBy", "name email")
            .sort({ followUpDate: -1, createdAt: -1 });

        res.status(200).json({ success: true, data: rows.map(toPublic) });
    } catch (error) {
        next(error);
    }
};

const createFollowUp = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        if (
            ["LOST", "CANCELLED", "UNASSIGNED", "ASSIGNED", "TRIP_STARTED", "COMPLETED", "CONFIRMED"].includes(
                lead.status
            )
        ) {
            return res.status(400).json({
                success: false,
                message: `Cannot add follow-up when lead is ${lead.status}`,
            });
        }

        const payload = parseFollowUpBody(req.body || {}, { partial: false });
        const doc = await LeadFollowUp.create({
            ...payload,
            lead: lead._id,
            createdBy: req.user?._id || null,
            updatedBy: req.user?._id || null,
        });

        if (lead.status === "NEW") {
            await changeLeadStatus(lead, "FOLLOW_UP", {
                userId: req.user?._id,
                reason: "Follow-up started",
            });
        }

        await logLeadActivity({
            leadId: lead._id,
            type: "FOLLOW_UP",
            title: "Follow-up added",
            message: `${payload.followUpType} scheduled`,
            meta: { followUpId: doc._id },
            userId: req.user?._id,
        });

        await doc.populate("createdBy", "name email");
        res.status(201).json({ success: true, data: toPublic(doc), message: "Follow-up created" });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

const updateFollowUp = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const doc = await LeadFollowUp.findOne({
            _id: req.params.followUpId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!doc) return res.status(404).json({ success: false, message: "Follow-up not found" });

        const payload = parseFollowUpBody(req.body || {}, { partial: true });
        Object.assign(doc, payload, { updatedBy: req.user?._id || null });
        await doc.save();
        await doc.populate("createdBy", "name email");

        await logLeadActivity({
            leadId: lead._id,
            type: "FOLLOW_UP",
            title: "Follow-up updated",
            meta: { followUpId: doc._id },
            userId: req.user?._id,
        });

        res.status(200).json({ success: true, data: toPublic(doc), message: "Follow-up updated" });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

const deleteFollowUp = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const doc = await LeadFollowUp.findOne({
            _id: req.params.followUpId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!doc) return res.status(404).json({ success: false, message: "Follow-up not found" });

        doc.isDeleted = true;
        doc.deletedAt = new Date();
        doc.deletedBy = req.user?._id || null;
        await doc.save();

        await logLeadActivity({
            leadId: lead._id,
            type: "FOLLOW_UP",
            title: "Follow-up deleted",
            meta: { followUpId: doc._id },
            userId: req.user?._id,
        });

        res.status(200).json({ success: true, message: "Follow-up deleted" });
    } catch (error) {
        next(error);
    }
};

const completeFollowUp = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const doc = await LeadFollowUp.findOne({
            _id: req.params.followUpId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!doc) return res.status(404).json({ success: false, message: "Follow-up not found" });

        if (req.body?.discussionNotes != null) {
            doc.discussionNotes = String(req.body.discussionNotes).trim();
        }
        if (req.body?.customerResponse) {
            const r = String(req.body.customerResponse).trim().toUpperCase();
            if (CUSTOMER_RESPONSES.includes(r)) doc.customerResponse = r;
        }
        doc.status = "COMPLETED";
        doc.completedAt = new Date();
        doc.updatedBy = req.user?._id || null;
        await doc.save();
        await doc.populate("createdBy", "name email");

        await logLeadActivity({
            leadId: lead._id,
            type: "FOLLOW_UP",
            title: "Follow-up completed",
            meta: { followUpId: doc._id },
            userId: req.user?._id,
        });

        res.status(200).json({ success: true, data: toPublic(doc), message: "Follow-up completed" });
    } catch (error) {
        next(error);
    }
};

const rescheduleFollowUp = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const doc = await LeadFollowUp.findOne({
            _id: req.params.followUpId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!doc) return res.status(404).json({ success: false, message: "Follow-up not found" });

        const nextDate = req.body?.followUpDate || req.body?.nextFollowUpDate;
        const d = nextDate ? new Date(nextDate) : null;
        if (!d || Number.isNaN(d.getTime())) {
            return res.status(400).json({ success: false, message: "New follow-up date is required" });
        }

        doc.followUpDate = d;
        if (req.body?.followUpTime != null) doc.followUpTime = String(req.body.followUpTime).trim();
        if (req.body?.nextFollowUpNotes != null) {
            doc.nextFollowUpNotes = String(req.body.nextFollowUpNotes).trim();
        }
        doc.status = "RESCHEDULED";
        doc.updatedBy = req.user?._id || null;
        await doc.save();
        await doc.populate("createdBy", "name email");

        await logLeadActivity({
            leadId: lead._id,
            type: "FOLLOW_UP",
            title: "Follow-up rescheduled",
            meta: { followUpId: doc._id, followUpDate: d },
            userId: req.user?._id,
        });

        res.status(200).json({
            success: true,
            data: toPublic(doc),
            message: "Follow-up rescheduled",
        });
    } catch (error) {
        next(error);
    }
};

const getUpcomingFollowUps = async (req, res, next) => {
    try {
        const todayEnd = endOfDay();
        const rows = await LeadFollowUp.find({
            isDeleted: false,
            status: { $in: ["PENDING", "RESCHEDULED"] },
            followUpDate: { $gt: todayEnd },
        })
            .populate("lead", "code uniqueId name phone status")
            .populate("createdBy", "name")
            .sort({ followUpDate: 1 })
            .limit(Math.min(parseInt(req.query.limit, 10) || 50, 200));

        res.status(200).json({ success: true, data: rows.map(toPublic) });
    } catch (error) {
        next(error);
    }
};

const getOverdueFollowUps = async (req, res, next) => {
    try {
        const todayStart = startOfDay();
        const rows = await LeadFollowUp.find({
            isDeleted: false,
            status: { $in: ["PENDING", "RESCHEDULED", "MISSED"] },
            followUpDate: { $lt: todayStart },
        })
            .populate("lead", "code uniqueId name phone status")
            .populate("createdBy", "name")
            .sort({ followUpDate: 1 })
            .limit(Math.min(parseInt(req.query.limit, 10) || 50, 200));

        res.status(200).json({ success: true, data: rows.map(toPublic) });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    listFollowUps,
    createFollowUp,
    updateFollowUp,
    deleteFollowUp,
    completeFollowUp,
    rescheduleFollowUp,
    getUpcomingFollowUps,
    getOverdueFollowUps,
};
