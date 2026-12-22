const Lead = require("../models/Lead");
const LeadFollowUp = require("../models/LeadFollowUp");
const Booking = require("../models/Booking");
const PaymentRecord = require("../models/PaymentRecord");
const Driver = require("../models/Driver");
const Vehicle = require("../models/Vehicle");
const Customer = require("../models/Customer");
const Vendor = require("../models/Vendor");
const { LEAD_STATUSES } = require("../models/Lead");
const cache = require("../db/cache");

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const rangeFromPreset = (preset) => {
    const now = new Date();
    const end = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999)
    );
    let start;
    const p = String(preset || "7d").toLowerCase();

    if (p === "today") {
        start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    } else if (p === "30d") {
        start = new Date(end);
        start.setUTCDate(start.getUTCDate() - 29);
        start.setUTCHours(0, 0, 0, 0);
    } else if (p === "month") {
        start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    } else {
        // 7d default
        start = new Date(end);
        start.setUTCDate(start.getUTCDate() - 6);
        start.setUTCHours(0, 0, 0, 0);
    }
    return { start, end, preset: p === "today" || p === "30d" || p === "month" ? p : "7d" };
};

/** GET /admin/dashboard?range=today|7d|30d|month */
const getDashboard = async (req, res, next) => {
    try {
        const { start, end, preset } = rangeFromPreset(req.query.range);
        const cacheKey = `dashboard:${preset}`;
        const cached = cache.get(cacheKey);
        if (cached) {
            return res.status(200).json(cached);
        }
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const todayEnd = new Date();
        todayEnd.setHours(23, 59, 59, 999);

        const closedStatuses = ["COMPLETED", "LOST", "CANCELLED"];
        const payMatch = {
            isVoid: false,
            paymentDate: { $gte: start, $lte: end },
        };

        const [
            leadByStatus,
            leadsInPeriod,
            activeLeads,
            payAgg,
            dailyPay,
            methodAgg,
            outstandingAgg,
            driversActive,
            vehiclesActive,
            customersActive,
            vendorsActive,
            todayFollowUps,
            overdueFollowUps,
            recentLeads,
            upcomingLeads,
            recentPayments,
        ] = await Promise.all([
            Lead.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
            Lead.countDocuments({ createdAt: { $gte: start, $lte: end } }),
            Lead.countDocuments({ status: { $nin: closedStatuses } }),
            PaymentRecord.aggregate([
                { $match: payMatch },
                {
                    $group: {
                        _id: "$paidTo",
                        total: { $sum: "$amount" },
                        count: { $sum: 1 },
                    },
                },
            ]),
            PaymentRecord.aggregate([
                { $match: payMatch },
                {
                    $group: {
                        _id: {
                            $dateToString: { format: "%Y-%m-%d", date: "$paymentDate" },
                        },
                        total: { $sum: "$amount" },
                        count: { $sum: 1 },
                    },
                },
                { $sort: { _id: 1 } },
            ]),
            PaymentRecord.aggregate([
                { $match: payMatch },
                {
                    $group: {
                        _id: "$paymentMethod",
                        total: { $sum: "$amount" },
                        count: { $sum: 1 },
                    },
                },
                { $sort: { total: -1 } },
            ]),
            Booking.aggregate([
                {
                    $match: {
                        status: { $ne: "CANCELLED" },
                        $expr: {
                            $gt: [{ $subtract: ["$totalAmount", "$totalReceived"] }, 0.001],
                        },
                    },
                },
                {
                    $group: {
                        _id: null,
                        pendingAmount: {
                            $sum: { $subtract: ["$totalAmount", "$totalReceived"] },
                        },
                        count: { $sum: 1 },
                    },
                },
            ]),
            Driver.countDocuments({ status: "ACTIVE" }),
            Vehicle.countDocuments({ status: "ACTIVE" }),
            Customer.countDocuments({ status: "ACTIVE" }),
            Vendor.countDocuments({ status: "ACTIVE" }),
            LeadFollowUp.countDocuments({
                isDeleted: false,
                status: { $in: ["PENDING", "RESCHEDULED", "MISSED"] },
                followUpDate: { $gte: todayStart, $lte: todayEnd },
            }),
            LeadFollowUp.countDocuments({
                isDeleted: false,
                status: { $in: ["PENDING", "RESCHEDULED", "MISSED"] },
                followUpDate: { $lt: todayStart },
            }),
            Lead.find()
                .sort({ createdAt: -1 })
                .limit(8)
                .select("code uniqueId name phone status travelDate createdAt")
                .lean(),
            Lead.find({
                status: { $nin: closedStatuses },
                travelDate: { $gte: todayStart },
            })
                .sort({ travelDate: 1 })
                .limit(8)
                .select("code uniqueId name phone status travelDate")
                .lean(),
            PaymentRecord.find({ isVoid: false })
                .sort({ paymentDate: -1, createdAt: -1 })
                .limit(8)
                .populate("lead", "code uniqueId name")
                .select("amount paidTo paymentMethod paymentDate lead")
                .lean(),
        ]);

        const statusCounts = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0]));
        let leadsTotal = 0;
        for (const row of leadByStatus) {
            const key = row._id === "CONFIRMED" ? "UNASSIGNED" : row._id;
            if (statusCounts[key] != null) statusCounts[key] += row.count;
            leadsTotal += row.count;
        }

        let companyCollected = 0;
        let driverCollected = 0;
        let paymentCount = 0;
        for (const row of payAgg) {
            paymentCount += row.count || 0;
            if (row._id === "COMPANY") companyCollected = row.total || 0;
            if (row._id === "DRIVER") driverCollected = row.total || 0;
        }
        const collectedTotal = round2(companyCollected + driverCollected);
        const outstanding = outstandingAgg[0] || { pendingAmount: 0, count: 0 };

        const payload = {
            success: true,
            data: {
                range: {
                    preset,
                    from: start.toISOString().slice(0, 10),
                    to: end.toISOString().slice(0, 10),
                },
                summary: {
                    leadsTotal,
                    leadsActive: activeLeads,
                    leadsInPeriod,
                    collectedTotal,
                    companyCollected: round2(companyCollected),
                    driverCollected: round2(driverCollected),
                    paymentCount,
                    outstandingAmount: round2(outstanding.pendingAmount || 0),
                    outstandingCount: outstanding.count || 0,
                    driversActive,
                    vehiclesActive,
                    customersActive,
                    vendorsActive,
                    todayFollowUps,
                    overdueFollowUps,
                },
                leadStatus: statusCounts,
                dailyCollections: dailyPay.map((d) => ({
                    date: d._id,
                    total: round2(d.total),
                    count: d.count,
                })),
                byMethod: methodAgg.map((m) => ({
                    method: m._id || "OTHER",
                    total: round2(m.total),
                    count: m.count,
                })),
                recentLeads: recentLeads.map((l) => ({
                    id: String(l._id),
                    code: l.code,
                    uniqueId: l.uniqueId || "",
                    name: l.name || "",
                    phone: l.phone || "",
                    status: l.status,
                    travelDate: l.travelDate
                        ? new Date(l.travelDate).toISOString().slice(0, 10)
                        : null,
                    travelEndDate: l.travelEndDate
                        ? new Date(l.travelEndDate).toISOString().slice(0, 10)
                        : null,
                    createdAt: l.createdAt ? new Date(l.createdAt).toISOString() : null,
                })),
                upcomingTravel: upcomingLeads.map((l) => ({
                    id: String(l._id),
                    code: l.code,
                    uniqueId: l.uniqueId || "",
                    name: l.name || "",
                    phone: l.phone || "",
                    status: l.status,
                    travelDate: l.travelDate
                        ? new Date(l.travelDate).toISOString().slice(0, 10)
                        : null,
                    travelEndDate: l.travelEndDate
                        ? new Date(l.travelEndDate).toISOString().slice(0, 10)
                        : null,
                })),
                recentPayments: recentPayments.map((p) => ({
                    id: String(p._id),
                    amount: round2(p.amount),
                    paidTo: p.paidTo,
                    paymentMethod: p.paymentMethod,
                    paymentDate: p.paymentDate
                        ? new Date(p.paymentDate).toISOString().slice(0, 10)
                        : null,
                    lead: p.lead
                        ? {
                              code: p.lead.code,
                              uniqueId: p.lead.uniqueId || "",
                              name: p.lead.name || "",
                          }
                        : null,
                })),
            },
        };
        cache.set(cacheKey, payload, 8000);
        res.status(200).json(payload);
    } catch (error) {
        next(error);
    }
};

module.exports = { getDashboard };
