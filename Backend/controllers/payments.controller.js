const odm = require("../db/odm");
const PaymentRecord = require("../models/PaymentRecord");
const { PAID_TO, PAYMENT_METHODS } = require("../models/PaymentRecord");
const Booking = require("../models/Booking");
const Lead = require("../models/Lead");
const { logLeadActivity } = require("../utils/leadWorkflow");
const {
    getPaymentSummaryData,
    syncBookingPayments,
} = require("./bookingWorkflow.controller");
const { voidByPayment } = require("../services/ledger.service");

const escapeRegex = (str) => String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePagination = (page, limit) => {
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const skip = (pageNum - 1) * limitNum;
    return { pageNum, limitNum, skip };
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const parseDateRange = (from, to, field = "paymentDate") => {
    if (!from && !to) return null;
    const range = {};
    if (from) range.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) range.$lte = new Date(`${to}T23:59:59.999Z`);
    return { [field]: range };
};

const toPublicPayment = (doc) => {
    if (!doc) return null;
    const o = doc.toObject ? doc.toObject() : { ...doc };
    o.id = String(o._id);
    delete o.__v;
    if (o.paymentDate) o.paymentDate = new Date(o.paymentDate).toISOString().slice(0, 10);
    if (o.lead && typeof o.lead === "object") {
        o.lead = {
            id: String(o.lead._id || ""),
            code: o.lead.code || "",
            uniqueId: o.lead.uniqueId || "",
            name: o.lead.name || "",
            phone: o.lead.phone || "",
            status: o.lead.status || "",
        };
    }
    if (o.booking && typeof o.booking === "object") {
        const bDriver = o.booking.driver;
        o.booking = {
            id: String(o.booking._id || ""),
            code: o.booking.code || "",
            uniqueId: o.booking.uniqueId || "",
            totalAmount: o.booking.totalAmount || 0,
            paymentStatus: o.booking.paymentStatus || "",
            paymentMode: o.booking.paymentMode || "",
            driver:
                bDriver && typeof bDriver === "object"
                    ? {
                          id: String(bDriver._id || ""),
                          name: bDriver.name || "",
                          phone: bDriver.phone || "",
                      }
                    : null,
        };
    }
    // Prefer payment snapshot; fall back to booking assigned driver
    if (o.driver && typeof o.driver === "object") {
        o.driver = {
            id: String(o.driver._id || ""),
            name: o.driver.name || o.driverName || "",
            phone: o.driver.phone || o.driverPhone || "",
            code: o.driver.code || "",
        };
        if (!o.driverName) o.driverName = o.driver.name || "";
        if (!o.driverPhone) o.driverPhone = o.driver.phone || "";
    } else if (!o.driverName && o.booking?.driver) {
        o.driverName = o.booking.driver.name || "";
        o.driverPhone = o.booking.driver.phone || "";
        o.driver = o.booking.driver;
    } else if (o.driver) {
        o.driver = { id: String(o.driver), name: o.driverName || "", phone: o.driverPhone || "" };
    } else {
        o.driver = o.driverName
            ? { id: "", name: o.driverName, phone: o.driverPhone || "" }
            : null;
    }
    if (o.vendor && typeof o.vendor === "object") {
        o.vendor = {
            id: String(o.vendor._id || ""),
            name: o.vendor.name || o.vendorName || "",
            code: o.vendor.code || "",
        };
        if (!o.vendorName) o.vendorName = o.vendor.name || "";
    } else if (o.vendorName) {
        o.vendor = { id: o.vendor ? String(o.vendor) : "", name: o.vendorName, code: "" };
    } else {
        o.vendor = null;
    }
    if (o.recordedBy && typeof o.recordedBy === "object") {
        o.recordedBy = {
            id: String(o.recordedBy._id || ""),
            name: o.recordedBy.name || "",
            email: o.recordedBy.email || "",
        };
    }
    if (o.voidedBy && typeof o.voidedBy === "object") {
        o.voidedBy = {
            id: String(o.voidedBy._id || ""),
            name: o.voidedBy.name || "",
        };
    }
    return o;
};

const toPublicOutstanding = (booking) => {
    const o = booking.toObject ? booking.toObject() : { ...booking };
    const pending = Math.max(0, round2((o.totalAmount || 0) - (o.totalReceived || 0)));
    const companyPending = Math.max(0, round2((o.companyShare || 0) - (o.companyReceived || 0)));
    const driverPending = Math.max(0, round2((o.driverShare || 0) - (o.driverReceived || 0)));
    return {
        id: String(o._id),
        code: o.code || "",
        uniqueId: o.uniqueId || "",
        customerName: o.customerName || "",
        customerPhone: o.customerPhone || "",
        travelDate: o.travelDate
            ? new Date(o.travelDate).toISOString().slice(0, 10)
            : "",
        travelEndDate: o.travelEndDate
            ? new Date(o.travelEndDate).toISOString().slice(0, 10)
            : "",
        pickupAddress: o.pickupAddress || "",
        dropAddress: o.dropAddress || "",
        paymentMode: o.paymentMode || "",
        paymentStatus: o.paymentStatus || "",
        tripStatus: o.tripStatus || "",
        assignmentStatus: o.assignmentStatus || "",
        totalAmount: round2(o.totalAmount),
        totalReceived: round2(o.totalReceived),
        totalPending: pending,
        companyShare: round2(o.companyShare),
        companyReceived: round2(o.companyReceived),
        companyPending,
        driverShare: round2(o.driverShare),
        driverReceived: round2(o.driverReceived),
        driverPending,
        lead: o.lead
            ? {
                  id: String(o.lead._id || ""),
                  code: o.lead.code || "",
                  uniqueId: o.lead.uniqueId || "",
                  name: o.lead.name || "",
                  status: o.lead.status || "",
              }
            : null,
        vendor: o.vendor
            ? { id: String(o.vendor._id || ""), name: o.vendor.name || "", code: o.vendor.code || "" }
            : null,
        driver: o.driver
            ? {
                  id: String(o.driver._id || ""),
                  name: o.driver.name || "",
                  phone: o.driver.phone || "",
                  code: o.driver.code || "",
              }
            : null,
    };
};

/** GET /admin/payments */
const listAllPayments = async (req, res, next) => {
    try {
        const {
            search,
            paidTo,
            paymentMethod,
            voided,
            driver,
            dateFrom,
            dateTo,
            sort = "paymentDate",
            order = "desc",
            page = 1,
            limit = 10,
        } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);
        const filter = {};

        if (paidTo) {
            const pt = String(paidTo).toUpperCase();
            if (!PAID_TO.includes(pt)) {
                return res.status(400).json({ success: false, message: "Invalid paidTo" });
            }
            filter.paidTo = pt;
        }
        if (driver) {
            if (odm.Types.ObjectId.isValid(driver)) {
                filter.driver = driver;
            } else {
                filter.driverName = { $regex: escapeRegex(driver), $options: "i" };
            }
        }
        if (paymentMethod) {
            const m = String(paymentMethod).toUpperCase();
            if (!PAYMENT_METHODS.includes(m)) {
                return res.status(400).json({ success: false, message: "Invalid paymentMethod" });
            }
            filter.paymentMethod = m;
        }
        if (voided === "true" || voided === "1") filter.isVoid = true;
        else if (voided === "false" || voided === "0") filter.isVoid = false;

        const dateFilter = parseDateRange(dateFrom, dateTo, "paymentDate");
        if (dateFilter) Object.assign(filter, dateFilter);

        if (search) {
            const q = String(search).trim();
            const rx = { $regex: escapeRegex(q), $options: "i" };
            const digits = q.replace(/\D/g, "").slice(0, 15);
            const leadOr = [{ uniqueId: rx }, { code: rx }, { name: rx }];
            if (digits) leadOr.push({ phone: { $regex: escapeRegex(digits) } });
            const [leads, bookings] = await Promise.all([
                Lead.find({ $or: leadOr }).select("_id").limit(200).lean(),
                Booking.find({
                    $or: [{ uniqueId: rx }, { code: rx }, { customerName: rx }],
                })
                    .select("_id")
                    .limit(200)
                    .lean(),
            ]);
            filter.$or = [
                { transactionReference: rx },
                { notes: rx },
                { driverName: rx },
                { driverPhone: rx },
                { vendorName: rx },
                { lead: { $in: leads.map((l) => l._id) } },
                { booking: { $in: bookings.map((b) => b._id) } },
            ];
        }

        const sortField = ["paymentDate", "amount", "createdAt", "paidTo"].includes(String(sort))
            ? String(sort)
            : "paymentDate";
        const sortDir = String(order).toLowerCase() === "asc" ? 1 : -1;

        const [total, rows] = await Promise.all([
            PaymentRecord.countDocuments(filter),
            PaymentRecord.find(filter)
                .populate("lead", "code uniqueId name phone status")
                .populate({
                    path: "booking",
                    select: "code uniqueId totalAmount paymentStatus paymentMode driver",
                    populate: { path: "driver", select: "name phone code" },
                })
                .populate("driver", "name phone code")
                .populate("vendor", "name code")
                .populate("recordedBy", "name email")
                .populate("voidedBy", "name")
                .sort({ [sortField]: sortDir })
                .skip(skip)
                .limit(limitNum),
        ]);

        res.status(200).json({
            success: true,
            data: rows.map(toPublicPayment),
            pagination: {
                total,
                page: pageNum,
                limit: limitNum,
                pages: Math.max(1, Math.ceil(total / limitNum)),
            },
        });
    } catch (error) {
        next(error);
    }
};

/** POST /admin/payments/:id/void */
const voidPayment = async (req, res, next) => {
    try {
        const id = req.params.id;
        if (!odm.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, message: "Invalid payment id" });
        }
        const reason = String(req.body?.reason || req.body?.voidReason || "").trim();
        if (reason.length < 3) {
            return res.status(400).json({
                success: false,
                message: "Void reason is required (min 3 chars)",
            });
        }

        const record = await PaymentRecord.findById(id);
        if (!record) {
            return res.status(404).json({ success: false, message: "Payment not found" });
        }
        if (record.isVoid) {
            return res.status(400).json({ success: false, message: "Payment already voided" });
        }

        record.isVoid = true;
        record.voidReason = reason;
        record.voidedAt = new Date();
        record.voidedBy = req.user?._id || null;
        await record.save();

        await voidByPayment(record._id, {
            reason,
            userId: req.user?._id || null,
        });

        const lead = await Lead.findById(record.lead);
        if (lead) {
            const summary = await getPaymentSummaryData(lead);
            await syncBookingPayments(lead, summary);
            await logLeadActivity({
                leadId: lead._id,
                type: "PAYMENT",
                title: "Payment voided",
                message: `Voided ₹${round2(record.amount)} (${record.paymentMethod}) — ${reason}`,
                reason,
                meta: {
                    paymentId: record._id,
                    amount: record.amount,
                    paidTo: record.paidTo,
                },
                userId: req.user?._id,
            });
        }

        const populated = await PaymentRecord.findById(record._id)
            .populate("lead", "code uniqueId name phone status")
            .populate({
                path: "booking",
                select: "code uniqueId totalAmount paymentStatus paymentMode driver",
                populate: { path: "driver", select: "name phone code" },
            })
            .populate("driver", "name phone code")
            .populate("vendor", "name code")
            .populate("recordedBy", "name email")
            .populate("voidedBy", "name");

        res.status(200).json({
            success: true,
            data: toPublicPayment(populated),
            message: "Payment voided",
        });
    } catch (error) {
        next(error);
    }
};


module.exports = {
    listAllPayments,
    voidPayment,
};
