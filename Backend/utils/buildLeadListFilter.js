/**
 * Shared lead list filter (same query params as GET /admin/leads/list).
 * Throws Error with .status for validation failures.
 */
const odm = require("../db/odm");
const Customer = require("../models/Customer");
const LeadFollowUp = require("../models/LeadFollowUp");
const Quotation = require("../models/Quotation");
const Booking = require("../models/Booking");
const { LEAD_SOURCES, LEAD_STATUSES } = require("../models/Lead");
const { getZoneIdsForEmployee, canViewAllLeads } = require("./geoZone");

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const digitsOnly = (v, max = 15) => String(v || "").replace(/\D/g, "").slice(0, max);

const parseTravelDate = (raw) => {
    if (!raw) return null;
    const s = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        const d = new Date(`${s}T00:00:00.000Z`);
        return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return null;
    d.setUTCHours(0, 0, 0, 0);
    return d;
};

const bad = (message, status = 400) => {
    const err = new Error(message);
    err.status = status;
    return err;
};

const applyZoneVisibilityFilter = async (req, filter) => {
    if (canViewAllLeads(req.user)) return filter;
    const zoneIds = await getZoneIdsForEmployee(req.user?._id);
    if (!zoneIds.length) {
        filter.zone = { $in: [] };
        return filter;
    }
    filter.zone = { $in: zoneIds };
    return filter;
};

/**
 * @param {import('express').Request} req
 * @returns {Promise<{ filter: object, sortField: string, sortDir: number }>}
 */
const buildLeadListFilter = async (req) => {
    const {
        search,
        status,
        leadSource,
        tripType,
        travelDateFrom,
        travelDateTo,
        travelDate,
        createdFrom,
        createdTo,
        customerName,
        mobile,
        leadId,
        bookingNumber,
        quotationNumber,
        vehicleType,
        assignedTo,
        paymentMode,
        paymentStatus,
        quotationStatus,
        followUpStatus,
        sort = "createdAt",
        order = "desc",
    } = req.query || {};

    const filter = {};

    if (status) {
        const parts = String(status)
            .split(",")
            .map((s) => s.trim().toUpperCase())
            .filter(Boolean);
        const invalid = parts.find((st) => !LEAD_STATUSES.includes(st));
        if (invalid) throw bad(`Invalid status: ${invalid}`);
        if (parts.length === 1) filter.status = parts[0];
        else if (parts.length > 1) filter.status = { $in: parts };
    }

    if (leadSource) {
        const src = String(leadSource).toUpperCase();
        if (!LEAD_SOURCES.includes(src)) throw bad("Invalid lead source");
        filter.leadSource = src;
    }

    if (tripType) {
        if (!odm.Types.ObjectId.isValid(tripType)) throw bad("Invalid trip type");
        filter.tripType = tripType;
    }

    if (customerName) {
        filter.name = { $regex: escapeRegex(String(customerName)), $options: "i" };
    }
    if (mobile) {
        const dig = digitsOnly(mobile, 10);
        filter.phone = { $regex: escapeRegex(dig || String(mobile)) };
    }
    if (leadId) {
        const lid = String(leadId).trim();
        filter.$or = [
            ...(filter.$or || []),
            { uniqueId: { $regex: escapeRegex(lid), $options: "i" } },
            { code: { $regex: escapeRegex(lid), $options: "i" } },
        ];
    }
    if (assignedTo && odm.Types.ObjectId.isValid(assignedTo)) {
        filter.assignedTo = assignedTo;
    }
    if (paymentMode) {
        filter["paymentConfig.paymentMode"] = String(paymentMode).toUpperCase();
    }

    if (travelDate) {
        const d = parseTravelDate(travelDate);
        if (!d) throw bad("Invalid travelDate");
        const next = new Date(d);
        next.setUTCDate(next.getUTCDate() + 1);
        filter.travelDate = { $gte: d, $lt: next };
    } else {
        const from = travelDateFrom ? parseTravelDate(travelDateFrom) : null;
        const to = travelDateTo ? parseTravelDate(travelDateTo) : null;
        if (travelDateFrom && !from) throw bad("Invalid travelDateFrom");
        if (travelDateTo && !to) throw bad("Invalid travelDateTo");
        if (from || to) {
            filter.travelDate = {};
            if (from) filter.travelDate.$gte = from;
            if (to) {
                const end = new Date(to);
                end.setUTCDate(end.getUTCDate() + 1);
                filter.travelDate.$lt = end;
            }
        }
    }

    const cFrom = createdFrom ? parseTravelDate(createdFrom) : null;
    const cTo = createdTo ? parseTravelDate(createdTo) : null;
    if (createdFrom && !cFrom) throw bad("Invalid createdFrom");
    if (createdTo && !cTo) throw bad("Invalid createdTo");
    if (cFrom || cTo) {
        filter.createdAt = {};
        if (cFrom) filter.createdAt.$gte = cFrom;
        if (cTo) {
            const end = new Date(cTo);
            end.setUTCDate(end.getUTCDate() + 1);
            filter.createdAt.$lt = end;
        }
    }

    if (bookingNumber) {
        const bks = await Booking.find({
            uniqueId: { $regex: escapeRegex(String(bookingNumber)), $options: "i" },
        }).distinct("_id");
        filter.booking = { $in: bks };
    }
    if (quotationNumber) {
        const leadIds = await Quotation.find({
            uniqueId: { $regex: escapeRegex(String(quotationNumber)), $options: "i" },
            isDeleted: false,
        }).distinct("lead");
        filter._id = { $in: leadIds };
    }
    if (quotationStatus) {
        const ids = await Quotation.find({
            status: String(quotationStatus).toUpperCase(),
            isDeleted: false,
        }).distinct("lead");
        if (filter._id?.$in) {
            const allow = new Set(filter._id.$in.map(String));
            filter._id = { $in: ids.filter((id) => allow.has(String(id))) };
        } else {
            filter._id = { $in: ids };
        }
    }
    if (followUpStatus) {
        const leadIds = await LeadFollowUp.find({
            status: String(followUpStatus).toUpperCase(),
            isDeleted: false,
        }).distinct("lead");
        filter._id = { $in: leadIds };
    }
    if (paymentStatus) {
        const leadIds = await Booking.find({
            paymentStatus: String(paymentStatus).toUpperCase(),
        }).distinct("lead");
        filter._id = { $in: leadIds };
    }
    if (vehicleType) {
        const rx = { $regex: escapeRegex(String(vehicleType)), $options: "i" };
        filter.$or = [...(filter.$or || []), { "finalTrip.vehicleType": rx }];
    }

    await applyZoneVisibilityFilter(req, filter);

    if (search) {
        const rx = { $regex: escapeRegex(String(search)), $options: "i" };
        const digits = digitsOnly(search, 15);
        const searchOr = [
            { name: rx },
            { email: rx },
            { phone: digits ? { $regex: escapeRegex(digits) } : rx },
            { pickupLocation: rx },
            { dropLocation: rx },
            { remark: rx },
            { code: rx },
            { uniqueId: rx },
        ];

        const customerOr = [{ name: rx }, { email: rx }, { uniqueId: rx }];
        if (digits) {
            customerOr.push({ phone: { $regex: escapeRegex(digits) } });
            customerOr.push({ altPhone: { $regex: escapeRegex(digits) } });
        } else {
            customerOr.push({ phone: rx });
            customerOr.push({ altPhone: rx });
        }
        const matchedCustomers = await Customer.find({ $or: customerOr })
            .select("_id convertedFromLead")
            .limit(80)
            .lean();
        if (matchedCustomers.length) {
            const customerIds = matchedCustomers.map((c) => c._id);
            const leadIdsFromCustomers = matchedCustomers
                .map((c) => c.convertedFromLead)
                .filter(Boolean);
            searchOr.push({ convertedCustomer: { $in: customerIds } });
            if (leadIdsFromCustomers.length) {
                searchOr.push({ _id: { $in: leadIdsFromCustomers } });
            }
        }

        filter.$and = [...(filter.$and || []), { $or: searchOr }];
    }

    const sortField = ["createdAt", "travelDate", "name", "status"].includes(String(sort))
        ? String(sort)
        : "createdAt";
    const sortDir = String(order).toLowerCase() === "asc" ? 1 : -1;

    return { filter, sortField, sortDir };
};

module.exports = { buildLeadListFilter };
