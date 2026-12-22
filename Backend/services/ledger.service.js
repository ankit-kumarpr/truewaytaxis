const LedgerEntry = require("../models/LedgerEntry");
const CashBookOpening = require("../models/CashBookOpening");
const PaymentRecord = require("../models/PaymentRecord");
const { PAYMENT_METHODS } = require("../models/PaymentRecord");

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const startOfDay = (input) => {
    const s =
        input instanceof Date
            ? input.toISOString().slice(0, 10)
            : String(input || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        const err = new Error("Invalid date (YYYY-MM-DD required)");
        err.status = 400;
        throw err;
    }
    return new Date(`${s}T00:00:00.000Z`);
};

const endOfDay = (input) => {
    const s =
        input instanceof Date
            ? input.toISOString().slice(0, 10)
            : String(input || "").slice(0, 10);
    return new Date(`${s}T23:59:59.999Z`);
};

const dateKey = (d) => {
    if (!d) return "";
    const x = d instanceof Date ? d : new Date(d);
    return x.toISOString().slice(0, 10);
};

/**
 * Company cash only — DRIVER collections do not hit company books.
 */
const postFromPayment = async (payment, userId = null) => {
    if (!payment || payment.isVoid) return null;
    if (String(payment.paidTo || "").toUpperCase() !== "COMPANY") return null;

    const existing = await LedgerEntry.findOne({
        paymentRecord: payment._id,
        source: "PAYMENT",
        isVoid: false,
    });
    if (existing) return existing;

    const leadName = payment.lead?.name || "";
    const entry = await LedgerEntry.create({
        entryDate: startOfDay(payment.paymentDate || new Date()),
        direction: "IN",
        amount: round2(payment.amount),
        method: payment.paymentMethod,
        source: "PAYMENT",
        category: "CUSTOMER_RECEIPT",
        partyType: "CUSTOMER",
        partyName: leadName,
        description: leadName
            ? `Customer receipt — ${leadName}`
            : "Customer receipt",
        transactionReference: payment.transactionReference || "",
        paymentRecord: payment._id,
        lead: payment.lead?._id || payment.lead || null,
        booking: payment.booking?._id || payment.booking || null,
        recordedBy: userId || payment.recordedBy || null,
    });
    return entry;
};

const voidByPayment = async (paymentId, { reason = "", userId = null } = {}) => {
    if (!paymentId) return null;
    const entry = await LedgerEntry.findOne({
        paymentRecord: paymentId,
        source: "PAYMENT",
        isVoid: false,
    });
    if (!entry) return null;
    entry.isVoid = true;
    entry.voidReason = reason || "Linked payment voided";
    entry.voidedAt = new Date();
    entry.voidedBy = userId || null;
    await entry.save();
    return entry;
};

/** Backfill missing COMPANY payment → ledger rows */
const syncMissingFromPayments = async (userId = null) => {
    const payments = await PaymentRecord.find({
        paidTo: "COMPANY",
        isVoid: false,
    })
        .populate("lead", "name")
        .select(
            "amount paidTo paymentMethod paymentDate transactionReference lead booking recordedBy isVoid"
        )
        .lean();

    let created = 0;
    for (const p of payments) {
        const exists = await LedgerEntry.exists({
            paymentRecord: p._id,
            source: "PAYMENT",
            isVoid: false,
        });
        if (exists) continue;
        await postFromPayment(p, userId || p.recordedBy);
        created += 1;
    }
    return { scanned: payments.length, created };
};

const netBetween = async (method, fromInclusive, toExclusive) => {
    const match = {
        method,
        isVoid: false,
        entryDate: { $gte: fromInclusive, $lt: toExclusive },
    };
    const rows = await LedgerEntry.aggregate([
        { $match: match },
        {
            $group: {
                _id: "$direction",
                total: { $sum: "$amount" },
            },
        },
    ]);
    let inn = 0;
    let out = 0;
    for (const r of rows) {
        if (r._id === "IN") inn = r.total;
        if (r._id === "OUT") out = r.total;
    }
    return round2(inn - out);
};

const computeOpeningForMethod = async (dayStart, method) => {
    const explicit = await CashBookOpening.findOne({
        asOfDate: dayStart,
        method,
    }).lean();
    if (explicit) {
        return {
            amount: round2(explicit.amount),
            source: "SET",
            asOfDate: dateKey(explicit.asOfDate),
            notes: explicit.notes || "",
        };
    }

    const prev = await CashBookOpening.findOne({
        asOfDate: { $lt: dayStart },
        method,
    })
        .sort({ asOfDate: -1 })
        .lean();

    if (prev) {
        const net = await netBetween(method, prev.asOfDate, dayStart);
        return {
            amount: round2(prev.amount + net),
            source: "COMPUTED",
            asOfDate: dateKey(prev.asOfDate),
            notes: prev.notes || "",
        };
    }

    // No seed — opening = net of all history before this day
    const epoch = new Date("1970-01-01T00:00:00.000Z");
    const net = await netBetween(method, epoch, dayStart);
    return {
        amount: round2(net),
        source: net === 0 ? "NONE" : "HISTORY",
        asOfDate: null,
        notes: "",
    };
};

const getDayBook = async (dateStr, { method = "" } = {}) => {
    const dayStart = startOfDay(dateStr);
    const dayEnd = endOfDay(dateStr);
    const methods = method && PAYMENT_METHODS.includes(String(method).toUpperCase())
        ? [String(method).toUpperCase()]
        : [...PAYMENT_METHODS];

    const entries = await LedgerEntry.find({
        isVoid: false,
        entryDate: { $gte: dayStart, $lte: dayEnd },
        ...(methods.length === 1 ? { method: methods[0] } : {}),
    })
        .populate("lead", "code uniqueId name phone")
        .populate("recordedBy", "name")
        .populate("paymentRecord", "paidTo amount")
        .sort({ createdAt: 1 });

    const byMethod = {};
    let openingTotal = 0;
    let inTotal = 0;
    let outTotal = 0;

    for (const m of methods) {
        const opening = await computeOpeningForMethod(dayStart, m);
        const dayRows = entries.filter((e) => e.method === m);
        const dayIn = round2(
            dayRows.filter((e) => e.direction === "IN").reduce((s, e) => s + e.amount, 0)
        );
        const dayOut = round2(
            dayRows.filter((e) => e.direction === "OUT").reduce((s, e) => s + e.amount, 0)
        );
        const closing = round2(opening.amount + dayIn - dayOut);
        byMethod[m] = {
            method: m,
            opening: opening.amount,
            openingMeta: opening,
            in: dayIn,
            out: dayOut,
            closing,
            entryCount: dayRows.length,
        };
        openingTotal = round2(openingTotal + opening.amount);
        inTotal = round2(inTotal + dayIn);
        outTotal = round2(outTotal + dayOut);
    }

    return {
        date: dateKey(dayStart),
        summary: {
            opening: openingTotal,
            in: inTotal,
            out: outTotal,
            closing: round2(openingTotal + inTotal - outTotal),
        },
        byMethod,
        entries: entries.map(toPublicEntry),
    };
};

const toPublicEntry = (doc) => {
    if (!doc) return null;
    const o = doc.toObject ? doc.toObject() : { ...doc };
    o.id = String(o._id);
    delete o.__v;
    o.entryDate = dateKey(o.entryDate);
    if (o.lead && typeof o.lead === "object") {
        o.lead = {
            id: String(o.lead._id || ""),
            code: o.lead.code || "",
            uniqueId: o.lead.uniqueId || "",
            name: o.lead.name || "",
            phone: o.lead.phone || "",
        };
    }
    if (o.recordedBy && typeof o.recordedBy === "object") {
        o.recordedBy = {
            id: String(o.recordedBy._id || ""),
            name: o.recordedBy.name || "",
        };
    }
    if (o.paymentRecord && typeof o.paymentRecord === "object") {
        o.paymentRecord = {
            id: String(o.paymentRecord._id || o.paymentRecord.id || ""),
            paidTo: o.paymentRecord.paidTo || "",
            amount: o.paymentRecord.amount,
        };
    } else if (o.paymentRecord) {
        o.paymentRecord = { id: String(o.paymentRecord) };
    }
    return o;
};

module.exports = {
    round2,
    startOfDay,
    endOfDay,
    dateKey,
    postFromPayment,
    voidByPayment,
    syncMissingFromPayments,
    computeOpeningForMethod,
    getDayBook,
    toPublicEntry,
    PAYMENT_METHODS,
};
