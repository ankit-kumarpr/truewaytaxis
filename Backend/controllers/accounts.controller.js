const odm = require("../db/odm");
const XLSX = require("xlsx");
const PDFDocument = require("pdfkit");
const PaymentRecord = require("../models/PaymentRecord");
const cache = require("../db/cache");
const { PAYMENT_METHODS } = require("../models/PaymentRecord");
const Lead = require("../models/Lead");
const Booking = require("../models/Booking");
const { logLeadActivity } = require("../utils/leadWorkflow");
const { uploadFile, isCloudinaryConfigured } = require("../config/cloudinary");
const { removeLocalFile } = require("../config/upload");

const ONLINE_METHODS = ["RAZORPAY", "UPI", "CARD", "BANK_TRANSFER"];
const PAYOUT_METHODS = ["UPI", "BANK_TRANSFER", "CASH", "CARD", "RAZORPAY", "OTHER"];
const PAYOUT_TYPES = ["FULL", "HALF", "PARTIAL"];
const PAYOUT_EDIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour — same as customer payment entries

const isAccountsAdmin = (user) =>
    Boolean(
        user?.isSuperAdmin || String(user?.role || "").toUpperCase() === "ADMIN"
    );

const canEditPayoutEntry = (user, entry) => {
    if (!user || !entry) return false;
    if (isAccountsAdmin(user)) return true;
    const createdAt = entry.createdAt ? new Date(entry.createdAt).getTime() : 0;
    if (!createdAt) return false;
    if (Date.now() - createdAt > PAYOUT_EDIT_WINDOW_MS) return false;
    const recorderId = String(
        entry.recordedBy?._id || entry.recordedBy?.id || entry.recordedBy || ""
    );
    const userId = String(user._id || user.id || "");
    return Boolean(recorderId && userId && recorderId === userId);
};

const normalizePayoutType = (raw) => {
    const t = String(raw || "").trim().toUpperCase();
    return PAYOUT_TYPES.includes(t) ? t : "";
};

const sumLeadExtras = (lead) =>
    round2(
        (Number(lead?.tollCharges) || 0) +
            (Number(lead?.parkingCharges) || 0) +
            (Number(lead?.otherCharges) || 0)
    );

/**
 * Company → Driver owed (same as assign / fleet-fare pending):
 * driver base fare + lead toll/parking/other − advance already given to driver.
 * Prefer booking.driverPending when set (written at assign).
 */
const owedToDriver = (booking, lead = null) => {
    const base =
        booking?.driverFare != null && Number(booking.driverFare) >= 0
            ? round2(booking.driverFare)
            : round2(booking?.driverShare || 0);
    const extras = sumLeadExtras(lead);
    const advance = round2(Math.max(0, Number(booking?.driverAdvancePaid) || 0));
    const computed = round2(Math.max(0, base + extras - advance));

    // Assign/fleet-fare already persisted this exact settle amount
    if (
        booking?.driverPending != null &&
        Number.isFinite(Number(booking.driverPending)) &&
        Number(booking.driverPending) >= 0
    ) {
        const stored = round2(booking.driverPending);
        // If lead extras are missing in this request, don't under-report vs assign
        return Math.max(stored, computed);
    }
    return computed;
};

const computePayoutStatus = (owed, paid) => {
    const o = round2(owed);
    const p = round2(paid);
    if (p <= 0.001) return "UNPAID";
    if (p + 0.001 >= o && o > 0) return "PAID";
    if (o <= 0 && p > 0) return "PAID";
    return "PARTIAL";
};

const syncDriverPayoutTotals = (booking, lead = null) => {
    const owed = owedToDriver(booking, lead);
    const history = Array.isArray(booking.driverPayoutHistory)
        ? booking.driverPayoutHistory
        : [];
    const paid = round2(
        history.reduce((sum, h) => sum + (Number(h.amount) || 0), 0)
    );
    booking.driverPayoutPaid = paid;
    booking.driverPayoutStatus = computePayoutStatus(owed, paid);
    const last = history.length ? history[history.length - 1] : null;
    if (last) {
        booking.driverPayoutLastMethod = last.method || "";
        booking.driverPayoutLastReference = last.reference || "";
        booking.driverPayoutLastNotes = last.notes || "";
        booking.driverPayoutLastAt = last.paymentDate || last.createdAt || null;
    } else {
        booking.driverPayoutLastMethod = "";
        booking.driverPayoutLastReference = "";
        booking.driverPayoutLastNotes = "";
        booking.driverPayoutLastAt = null;
    }
    return { owed, paid };
};

const uploadPayoutProofFromReq = async (req) => {
    const file = req.file || req.files?.proof?.[0];
    if (!file) return null;
    if (!isCloudinaryConfigured()) {
        removeLocalFile(file);
        const err = new Error("Cloudinary is not configured for payout proof");
        err.status = 500;
        throw err;
    }
    try {
        const uploaded = await uploadFile(file.path, {
            folder: "taxi/driver-payout-proofs",
            mimeType: file.mimetype,
        });
        return {
            url: uploaded.url,
            publicId: uploaded.publicId,
            resourceType: uploaded.resourceType,
            originalName: file.originalname,
            mimeType: file.mimetype,
            size: file.size,
            uploadedAt: new Date(),
        };
    } finally {
        removeLocalFile(file);
    }
};

const mapPayoutSnapshot = (booking, lead = null) => {
    const owed = owedToDriver(booking, lead);
    const paid = round2(booking?.driverPayoutPaid || 0);
    const advance = round2(Math.max(0, Number(booking?.driverAdvancePaid) || 0));
    const baseFare =
        booking?.driverFare != null && Number(booking.driverFare) >= 0
            ? round2(booking.driverFare)
            : round2(booking?.driverShare || 0);
    let extras = sumLeadExtras(lead);
    // If lead extras missing but assign pending implies extras, backfill for display
    if (extras <= 0 && booking?.driverPending != null) {
        const implied = round2(
            Math.max(0, round2(booking.driverPending) + advance - baseFare)
        );
        if (implied > 0) extras = implied;
    }
    const driverTotal = round2(baseFare + extras);
    const status =
        booking?.driverPayoutStatus || computePayoutStatus(owed, paid);
    return {
        owed,
        paid,
        pending: Math.max(0, round2(owed - paid)),
        baseFare,
        extras,
        advance,
        driverTotal,
        status,
        locked: Boolean(booking?.driverPayoutLocked),
        lockedAt: booking?.driverPayoutLockedAt
            ? new Date(booking.driverPayoutLockedAt).toISOString()
            : null,
        lastMethod: booking?.driverPayoutLastMethod || "",
        lastReference: booking?.driverPayoutLastReference || "",
        lastNotes: booking?.driverPayoutLastNotes || "",
        lastAt: booking?.driverPayoutLastAt
            ? new Date(booking.driverPayoutLastAt).toISOString()
            : null,
        history: Array.isArray(booking?.driverPayoutHistory)
            ? booking.driverPayoutHistory.map((h) => {
                  const recordedBy =
                      h.recordedBy && typeof h.recordedBy === "object"
                          ? {
                                id: String(
                                    h.recordedBy._id || h.recordedBy.id || ""
                                ),
                                name: h.recordedBy.name || "",
                                email: h.recordedBy.email || "",
                            }
                          : h.recordedBy
                            ? {
                                  id: String(h.recordedBy),
                                  name: "",
                                  email: "",
                              }
                            : null;
                  const createdAt = h.createdAt
                      ? new Date(h.createdAt).toISOString()
                      : null;
                  const createdMs = createdAt
                      ? new Date(createdAt).getTime()
                      : 0;
                  const editWindowOpen =
                      createdMs > 0 &&
                      Date.now() - createdMs <= PAYOUT_EDIT_WINDOW_MS;
                  return {
                      id: String(h._id || ""),
                      amount: round2(h.amount),
                      method: h.method || "",
                      payoutType: normalizePayoutType(h.payoutType),
                      reference: h.reference || "",
                      notes: h.notes || "",
                      paymentDate: h.paymentDate
                          ? new Date(h.paymentDate).toISOString().slice(0, 10)
                          : "",
                      proofUrl: h.proof?.url || "",
                      proofName: h.proof?.originalName || "",
                      recordedBy,
                      createdAt,
                      editWindowOpen,
                      editExpiresAt:
                          createdMs > 0
                              ? new Date(
                                    createdMs + PAYOUT_EDIT_WINDOW_MS
                                ).toISOString()
                              : null,
                  };
              })
            : [],
    };
};

const escapeRegex = (str) => String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePagination = (page, limit) => {
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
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

const buildPaymentFilter = async (query = {}) => {
    const {
        search,
        paymentMethod,
        paidTo,
        collectionType,
        customerType,
        channel = "online",
        dateFrom,
        dateTo,
        driver,
    } = query;

    const filter = { isVoid: false };

    const ch = String(channel || "online").toLowerCase();
    if (ch === "online") {
        filter.paymentMethod = { $in: ONLINE_METHODS };
    } else if (ch === "cash") {
        filter.paymentMethod = "CASH";
    }

    if (paymentMethod) {
        const m = String(paymentMethod).toUpperCase();
        if (!PAYMENT_METHODS.includes(m)) {
            const err = new Error("Invalid paymentMethod");
            err.status = 400;
            throw err;
        }
        filter.paymentMethod = m;
    }

    if (paidTo) {
        const pt = String(paidTo).toUpperCase();
        if (!["COMPANY", "DRIVER"].includes(pt)) {
            const err = new Error("Invalid paidTo");
            err.status = 400;
            throw err;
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

    const dateFilter = parseDateRange(dateFrom, dateTo, "paymentDate");
    if (dateFilter) Object.assign(filter, dateFilter);

    if (search) {
        const q = String(search).trim();
        const rx = { $regex: escapeRegex(q), $options: "i" };
        const digits = q.replace(/\D/g, "").slice(0, 15);
        const leadOr = [{ uniqueId: rx }, { code: rx }, { name: rx }];
        if (digits && /^[\d\s+-]+$/.test(q)) {
            leadOr.push({ phone: { $regex: escapeRegex(digits) } });
        }
        const [leads, bookings] = await Promise.all([
            Lead.find({ $or: leadOr }).select("_id").limit(300).lean(),
            Booking.find({
                $or: [{ uniqueId: rx }, { code: rx }, { customerName: rx }],
            })
                .select("_id")
                .limit(300)
                .lean(),
        ]);
        filter.$or = [
            { transactionReference: rx },
            { notes: rx },
            { driverName: rx },
            { driverPhone: rx },
            { lead: { $in: leads.map((l) => l._id) } },
            { booking: { $in: bookings.map((b) => b._id) } },
        ];
    }

    return { filter, collectionType, customerType };
};

const mapPaymentDetailRow = (doc) => {
    const o = doc.toObject ? doc.toObject() : { ...doc };
    const lead = o.lead && typeof o.lead === "object" ? o.lead : null;
    const booking = o.booking && typeof o.booking === "object" ? o.booking : null;
    const quotation =
        booking?.quotation && typeof booking.quotation === "object"
            ? booking.quotation
            : null;
    const customer =
        lead?.convertedCustomer && typeof lead.convertedCustomer === "object"
            ? lead.convertedCustomer
            : null;
    const driver =
        (booking?.driver && typeof booking.driver === "object" && booking.driver) ||
        (o.driver && typeof o.driver === "object" && o.driver) ||
        null;

    const totalAmount = round2(booking?.totalAmount || quotation?.grandTotal || 0);
    const totalReceived = round2(booking?.totalReceived || 0);
    const totalPending = Math.max(0, round2(totalAmount - totalReceived));
    const companyShare = round2(booking?.companyShare || 0);
    const driverShare = round2(booking?.driverShare || 0);
    const gstAmount = round2(quotation?.gstAmount || 0);
    const gstPercent = Number(quotation?.gstPercent) || 0;
    const withGst = round2(quotation?.grandTotal || totalAmount);
    const withoutGst = round2(
        quotation?.baseFare != null
            ? Number(quotation.baseFare)
            : Math.max(0, withGst - gstAmount)
    );

    const collectionType = String(
        booking?.collectionType ||
            booking?.companyCollectionType ||
            "FULL"
    ).toUpperCase();

    return {
        id: String(o._id),
        paymentDate: o.paymentDate
            ? new Date(o.paymentDate).toISOString().slice(0, 10)
            : "",
        amount: round2(o.amount),
        paymentMethod: o.paymentMethod || "",
        transactionReference: o.transactionReference || "",
        paidTo: o.paidTo || "",
        notes: o.notes || "",
        lead: lead
            ? {
                  id: String(lead._id || ""),
                  code: lead.code || "",
                  uniqueId: lead.uniqueId || "",
                  name: lead.name || booking?.customerName || "",
                  phone: lead.phone || booking?.customerPhone || "",
                  status: lead.status || "",
              }
            : null,
        customerType: customer?.customerType || "UNVERIFIED",
        customerName: lead?.name || booking?.customerName || "",
        customerPhone: lead?.phone || booking?.customerPhone || "",
        collectionType: collectionType === "HALF" ? "HALF" : "FULL",
        advancePercent: Number(booking?.advancePercent) || 0,
        requiredAdvance: round2(booking?.requiredAdvance || 0),
        paymentMode: booking?.paymentMode || "",
        paymentStatus: booking?.paymentStatus || "",
        booking: booking
            ? {
                  id: String(booking._id || ""),
                  code: booking.code || "",
                  uniqueId: booking.uniqueId || "",
              }
            : null,
        tripTotal: totalAmount,
        customerPaid: totalReceived,
        customerPending: totalPending,
        companyShare,
        driverShare,
        companyReceived: round2(booking?.companyReceived || 0),
        driverReceived: round2(booking?.driverReceived || 0),
        driverPayable: Math.max(
            0,
            round2(driverShare - (Number(booking?.driverReceived) || 0))
        ),
        driverPayout: booking ? mapPayoutSnapshot(booking, lead) : null,
        driver: driver
            ? {
                  id: String(driver._id || ""),
                  name: driver.name || o.driverName || "",
                  phone: driver.phone || o.driverPhone || "",
              }
            : o.driverName
              ? { id: "", name: o.driverName, phone: o.driverPhone || "" }
              : null,
        fareWithoutGst: withoutGst,
        gstPercent,
        gstAmount,
        fareWithGst: withGst,
        travelDate: booking?.travelDate
            ? new Date(booking.travelDate).toISOString().slice(0, 10)
            : "",
        travelEndDate: booking?.travelEndDate
            ? new Date(booking.travelEndDate).toISOString().slice(0, 10)
            : "",
    };
};

const applyPostFilters = (rows, { collectionType, customerType } = {}) => {
    let out = rows;
    if (collectionType) {
        const ct = String(collectionType).toUpperCase();
        out = out.filter((r) => r.collectionType === ct);
    }
    if (customerType) {
        const t = String(customerType).toUpperCase();
        out = out.filter((r) => String(r.customerType || "").toUpperCase() === t);
    }
    return out;
};

/**
 * Global Company → Driver totals from bookings (not limited to payment-record rows).
 */
const computeDriverPayoutTotals = async () => {
    const cached = cache.get("accounts:payout-totals");
    if (cached) return cached;

    const filter = {
        $or: [
            { driverFare: { $gt: 0 } },
            { driverShare: { $gt: 0 } },
            { driverAdvancePaid: { $gt: 0 } },
        ],
    };

    let driverPayable = 0;
    let driverPaid = 0;
    let driverOwed = 0;
    let pendingTripCount = 0;
    let paidTripCount = 0;
    let partialTripCount = 0;
    let skip = 0;
    const batchSize = 500;

    while (true) {
        const bookings = await Booking.find(filter)
            .select(
                "lead driverFare driverShare driverAdvancePaid driverPending driverPayoutPaid driverPayoutStatus driverPayoutLocked"
            )
            .sort({ _id: 1 })
            .skip(skip)
            .limit(batchSize)
            .lean();
        if (!bookings.length) break;

        const leadIds = [
            ...new Set(
                bookings.map((b) => String(b.lead || "")).filter((id) => id && id !== "null")
            ),
        ];
        const leads = leadIds.length
            ? await Lead.find({ _id: { $in: leadIds } })
                  .select("tollCharges parkingCharges otherCharges")
                  .lean()
            : [];
        const leadMap = Object.fromEntries(leads.map((l) => [String(l._id), l]));

        for (const b of bookings) {
            const owed = owedToDriver(b, leadMap[String(b.lead)]);
            if (!(owed > 0)) continue;
            const paid = round2(b.driverPayoutPaid || 0);
            const pending = Math.max(0, round2(owed - paid));
            const status = computePayoutStatus(owed, paid);
            driverOwed = round2(driverOwed + owed);
            driverPaid = round2(driverPaid + paid);
            driverPayable = round2(driverPayable + pending);
            if (status === "PAID") paidTripCount += 1;
            else if (status === "PARTIAL") partialTripCount += 1;
            else pendingTripCount += 1;
        }

        if (bookings.length < batchSize) break;
        skip += batchSize;
    }

    const totals = {
        driverPayable,
        driverPaid,
        driverOwed,
        pendingTripCount,
        paidTripCount,
        partialTripCount,
        tripCount: paidTripCount + partialTripCount + pendingTripCount,
    };
    cache.set("accounts:payout-totals", totals, 15000);
    return totals;
};

/** Commission = trip fare (ex-GST) − driver fare. Not a fixed % split. */
const tripCommission = (r) => {
    const fareExGst = round2(
        Number(r.fareWithoutGst) > 0
            ? r.fareWithoutGst
            : Math.max(
                  0,
                  (Number(r.tripTotal) || 0) - (Number(r.gstAmount) || 0)
              )
    );
    const driverCut = round2(
        r.driverPayout?.owed != null
            ? r.driverPayout.owed
            : Number(r.driverShare) || 0
    );
    if (driverCut > 0 || r.driverPayout?.owed != null) {
        return round2(Math.max(0, fareExGst - driverCut));
    }
    // No driver fare yet — fall back to stored company share
    return round2(Number(r.companyShare) || 0);
};

const buildSummary = (rows, payoutTotals = null) => {
    const bookingSeen = new Set();
    let totalReceived = 0;
    let companyCommission = 0;
    let gstTotal = 0;
    let tripTotal = 0;
    let customerPending = 0;

    for (const r of rows) {
        totalReceived = round2(totalReceived + (Number(r.amount) || 0));
        const bid = r.booking?.id || "";
        if (bid && !bookingSeen.has(bid)) {
            bookingSeen.add(bid);
            companyCommission = round2(companyCommission + tripCommission(r));
            gstTotal = round2(gstTotal + (Number(r.gstAmount) || 0));
            tripTotal = round2(tripTotal + (Number(r.tripTotal) || 0));
            customerPending = round2(
                customerPending + (Number(r.customerPending) || 0)
            );
        }
    }

    return {
        paymentCount: rows.length,
        bookingCount: bookingSeen.size,
        totalReceived,
        driverPayable: payoutTotals?.driverPayable ?? 0,
        driverPaid: payoutTotals?.driverPaid ?? 0,
        driverOwed: payoutTotals?.driverOwed ?? 0,
        pendingTripCount: payoutTotals?.pendingTripCount ?? 0,
        paidTripCount: payoutTotals?.paidTripCount ?? 0,
        partialTripCount: payoutTotals?.partialTripCount ?? 0,
        companyCommission,
        gstTotal,
        tripTotal,
        customerPending,
    };
};

const fetchDetailRows = async (query = {}) => {
    const { filter, collectionType, customerType } = await buildPaymentFilter(query);

    const docs = await PaymentRecord.find(filter)
        .populate({
            path: "lead",
            select:
                "code uniqueId name phone status convertedCustomer tollCharges parkingCharges otherCharges",
            populate: { path: "convertedCustomer", select: "customerType uniqueId code" },
        })
        .populate({
            path: "booking",
            select:
                "code uniqueId totalAmount totalReceived companyShare driverShare companyReceived driverReceived paymentMode collectionType companyCollectionType advancePercent requiredAdvance paymentStatus travelDate travelEndDate customerName customerPhone quotation driver driverFare driverAdvancePaid driverPending driverPayoutPaid driverPayoutStatus driverPayoutLocked driverPayoutLockedAt driverPayoutLastMethod driverPayoutLastReference driverPayoutLastNotes driverPayoutLastAt driverPayoutHistory",
            populate: [
                { path: "driver", select: "name phone code" },
                {
                    path: "quotation",
                    select: "baseFare gstPercent gstAmount grandTotal",
                },
            ],
        })
        .populate("driver", "name phone code")
        .sort({ createdAt: -1, paymentDate: -1 })
        .limit(5000);

    const mapped = docs.map(mapPaymentDetailRow);
    return applyPostFilters(mapped, { collectionType, customerType });
};

/** GET /admin/accounts/payment-details */
const listPaymentDetails = async (req, res, next) => {
    try {
        const { page = 1, limit = 20 } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);
        const [allRows, payoutTotals] = await Promise.all([
            fetchDetailRows(req.query),
            computeDriverPayoutTotals(),
        ]);
        const summary = buildSummary(allRows, payoutTotals);
        const total = allRows.length;
        const rows = allRows.slice(skip, skip + limitNum);

        res.status(200).json({
            success: true,
            data: rows,
            summary,
            pagination: {
                total,
                page: pageNum,
                limit: limitNum,
                pages: Math.max(1, Math.ceil(total / limitNum) || 1),
            },
        });
    } catch (error) {
        next(error);
    }
};

const exportSheetRows = (rows) =>
    rows.map((r) => ({
        "Payment date": r.paymentDate,
        Amount: r.amount,
        Method: r.paymentMethod,
        "Txn ID": r.transactionReference,
        "Paid to": r.paidTo,
        "Lead ID": r.lead?.uniqueId || "",
        Customer: r.customerName,
        Phone: r.customerPhone,
        "Customer type": r.customerType,
        "Collection": r.collectionType,
        "Advance %": r.advancePercent,
        "Required advance": r.requiredAdvance,
        "Trip total": r.tripTotal,
        "Customer paid": r.customerPaid,
        "Customer pending": r.customerPending,
        "Company commission": r.companyShare,
        "Driver share": r.driverShare,
        "Driver payable left": r.driverPayable,
        Driver: r.driver?.name || "",
        "Driver phone": r.driver?.phone || "",
        "Fare without GST": r.fareWithoutGst,
        "GST %": r.gstPercent,
        "GST amount": r.gstAmount,
        "Fare with GST": r.fareWithGst,
        "Booking ID": r.booking?.uniqueId || "",
        "Travel date": r.travelDate,
        "Travel end": r.travelEndDate,
        "Payment mode": r.paymentMode,
        "Payment status": r.paymentStatus,
    }));

/** GET /admin/accounts/payment-details/export.xlsx */
const exportPaymentDetailsExcel = async (req, res, next) => {
    try {
        const [rows, payoutTotals] = await Promise.all([
            fetchDetailRows(req.query),
            computeDriverPayoutTotals(),
        ]);
        const sheetRows = exportSheetRows(rows);
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(
            sheetRows.length
                ? sheetRows
                : [{ Message: "No payment details for selected filters" }]
        );
        XLSX.utils.book_append_sheet(wb, ws, "Payment details");
        const summary = buildSummary(rows, payoutTotals);
        const sumWs = XLSX.utils.json_to_sheet([
            {
                "Total received": summary.totalReceived,
                "Driver pending": summary.driverPayable,
                "Driver paid": summary.driverPaid,
                "Company commission": summary.companyCommission,
                GST: summary.gstTotal,
                "Trip total": summary.tripTotal,
                "Customer pending": summary.customerPending,
                Payments: summary.paymentCount,
                Bookings: summary.bookingCount,
            },
        ]);
        XLSX.utils.book_append_sheet(wb, sumWs, "Summary");
        const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
        const filename = `payment-details-${new Date().toISOString().slice(0, 10)}.xlsx`;
        res.setHeader(
            "Content-Type",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        res.setHeader("Content-Length", buffer.length);
        return res.send(buffer);
    } catch (error) {
        next(error);
    }
};

/** GET /admin/accounts/payment-details/export.pdf */
const exportPaymentDetailsPdf = async (req, res, next) => {
    try {
        const [rows, payoutTotals] = await Promise.all([
            fetchDetailRows(req.query),
            computeDriverPayoutTotals(),
        ]);
        const summary = buildSummary(rows, payoutTotals);

        const doc = new PDFDocument({
            size: "A4",
            layout: "landscape",
            margin: 28,
        });
        const chunks = [];
        doc.on("data", (c) => chunks.push(c));

        const done = new Promise((resolve, reject) => {
            doc.on("end", () => resolve(Buffer.concat(chunks)));
            doc.on("error", reject);
        });

        doc.fontSize(16).text("Accounts — Payment details", { continued: false });
        doc.moveDown(0.3);
        doc.fontSize(9).fillColor("#555").text(
            `Generated ${new Date().toLocaleString("en-IN")} · ${rows.length} payments`
        );
        doc.moveDown(0.6);
        doc.fillColor("#111").fontSize(10);
        doc.text(
            `Total received: ₹${summary.totalReceived.toLocaleString("en-IN")}   |   Driver pending: ₹${summary.driverPayable.toLocaleString("en-IN")}   |   Driver paid: ₹${(summary.driverPaid || 0).toLocaleString("en-IN")}   |   Commission: ₹${summary.companyCommission.toLocaleString("en-IN")}   |   GST: ₹${summary.gstTotal.toLocaleString("en-IN")}`
        );
        doc.moveDown(0.8);

        const headers = [
            "Date",
            "Lead",
            "Customer",
            "Type",
            "Amt",
            "Mode",
            "Full/Half",
            "Trip",
            "Paid",
            "Pend",
            "Comm",
            "Driver$",
            "Driver",
            "w/o GST",
            "GST",
        ];
        const colW = [58, 70, 85, 48, 48, 55, 48, 48, 48, 48, 48, 48, 70, 48, 42];
        let x = doc.page.margins.left;
        const startY = doc.y;
        doc.fontSize(7).fillColor("#333");
        headers.forEach((h, i) => {
            doc.text(h, x, startY, { width: colW[i], continued: false });
            x += colW[i];
        });
        doc.moveDown(0.4);
        doc
            .moveTo(doc.page.margins.left, doc.y)
            .lineTo(doc.page.width - doc.page.margins.right, doc.y)
            .strokeColor("#ccc")
            .stroke();
        doc.moveDown(0.3);

        const drawRow = (r) => {
            if (doc.y > doc.page.height - 40) {
                doc.addPage();
            }
            const y = doc.y;
            const cells = [
                r.paymentDate,
                r.lead?.uniqueId || "—",
                r.customerName || "—",
                r.customerType === "UNVERIFIED" ? "Normal" : r.customerType || "—",
                String(r.amount),
                r.paymentMethod,
                r.collectionType,
                String(r.tripTotal),
                String(r.customerPaid),
                String(r.customerPending),
                String(r.companyShare),
                String(r.driverShare),
                r.driver?.name || "—",
                String(r.fareWithoutGst),
                String(r.gstAmount),
            ];
            let cx = doc.page.margins.left;
            cells.forEach((c, i) => {
                doc.text(String(c || "—").slice(0, 18), cx, y, {
                    width: colW[i],
                    height: 14,
                    ellipsis: true,
                });
                cx += colW[i];
            });
            doc.y = y + 14;
        };

        rows.slice(0, 400).forEach(drawRow);
        if (rows.length > 400) {
            doc.moveDown().fontSize(8).text(`… and ${rows.length - 400} more rows (use Excel for full export)`);
        }

        doc.end();
        const buffer = await done;
        const filename = `payment-details-${new Date().toISOString().slice(0, 10)}.pdf`;
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        res.setHeader("Content-Length", buffer.length);
        return res.send(buffer);
    } catch (error) {
        next(error);
    }
};

/**
 * GET /admin/accounts/trips/search
 * Find payable trips by name / phone / lead id / travel date.
 */
const searchPayableTrips = async (req, res, next) => {
    try {
        const {
            name = "",
            phone = "",
            leadId = "",
            travelDate = "",
            search = "",
            page = 1,
            limit = 20,
        } = req.query;

        const { pageNum, limitNum, skip } = parsePagination(page, limit);
        const filter = {
            booking: { $ne: null },
            status: {
                $in: [
                    "UNASSIGNED",
                    "ASSIGNED",
                    "TRIP_STARTED",
                    "COMPLETED",
                    "QUOTATION_ACCEPTED",
                ],
            },
        };

        const and = [];
        const q = String(search || "").trim();
        if (q) {
            const rx = { $regex: escapeRegex(q), $options: "i" };
            const exact = { $regex: `^${escapeRegex(q)}$`, $options: "i" };
            const digitsOnly = /^[\d\s+-]+$/.test(q);
            const looksLikeId = /[A-Za-z]/.test(q) && /\d/.test(q);
            if (looksLikeId) {
                const bookingHits = await Booking.find({
                    $or: [{ uniqueId: exact }, { code: exact }],
                })
                    .select("lead")
                    .lean();
                const leadIds = bookingHits.map((b) => b.lead).filter(Boolean);
                const idOr = [{ uniqueId: exact }, { code: exact }, { uniqueId: rx }, { code: rx }];
                if (leadIds.length) idOr.push({ _id: { $in: leadIds } });
                and.push({ $or: idOr });
            } else if (digitsOnly) {
                const digits = q.replace(/\D/g, "").slice(0, 15);
                const or = [{ phone: { $regex: escapeRegex(digits) } }, { uniqueId: rx }];
                and.push({ $or: or });
            } else {
                and.push({ $or: [{ name: rx }, { uniqueId: rx }, { code: rx }] });
            }
        }
        if (name) {
            and.push({ name: { $regex: escapeRegex(name), $options: "i" } });
        }
        if (phone) {
            const digits = String(phone).replace(/\D/g, "").slice(0, 15);
            if (digits) and.push({ phone: { $regex: escapeRegex(digits) } });
        }
        if (leadId) {
            const rx = { $regex: escapeRegex(leadId), $options: "i" };
            and.push({ $or: [{ uniqueId: rx }, { code: rx }] });
        }
        if (travelDate) {
            const day = String(travelDate).slice(0, 10);
            and.push({
                travelDate: {
                    $gte: new Date(`${day}T00:00:00.000Z`),
                    $lte: new Date(`${day}T23:59:59.999Z`),
                },
            });
        }
        if (and.length) filter.$and = and;

        const [total, rows] = await Promise.all([
            Lead.countDocuments(filter),
            Lead.find(filter)
                .populate({
                    path: "booking",
                    select:
                        "uniqueId code totalAmount totalReceived companyShare driverShare companyReceived driverReceived paymentStatus paymentMode collectionType travelDate travelEndDate pickupAddress dropAddress customerName customerPhone driver quotation driverFare driverAdvancePaid driverPending driverPayoutPaid driverPayoutStatus driverPayoutLocked driverPayoutLockedAt driverPayoutLastMethod driverPayoutLastReference driverPayoutLastNotes driverPayoutLastAt driverPayoutHistory",
                    populate: [
                        { path: "driver", select: "name phone uniqueId code" },
                        {
                            path: "quotation",
                            select: "baseFare gstPercent gstAmount grandTotal",
                        },
                        {
                            path: "driverPayoutHistory.recordedBy",
                            select: "name email",
                        },
                    ],
                })
                .populate("convertedCustomer", "customerType uniqueId")
                .sort({ createdAt: -1, travelDate: -1 })
                .skip(skip)
                .limit(limitNum)
                .lean(),
        ]);

        let data = rows.map((l) => {
            const b = l.booking || {};
            const totalAmount = round2(b.totalAmount || 0);
            const totalReceived = round2(b.totalReceived || 0);
            return {
                leadCode: l.code,
                leadUniqueId: l.uniqueId || "",
                name: l.name || b.customerName || "",
                phone: l.phone || b.customerPhone || "",
                travelDate: l.travelDate
                    ? new Date(l.travelDate).toISOString().slice(0, 10)
                    : b.travelDate
                      ? new Date(b.travelDate).toISOString().slice(0, 10)
                      : "",
                travelEndDate: l.travelEndDate
                    ? new Date(l.travelEndDate).toISOString().slice(0, 10)
                    : b.travelEndDate
                      ? new Date(b.travelEndDate).toISOString().slice(0, 10)
                      : "",
                pickup: b.pickupAddress || l.pickupLocation || "",
                drop: b.dropAddress || l.dropLocation || "",
                status: l.status,
                customerType: l.convertedCustomer?.customerType || "UNVERIFIED",
                booking: b._id
                    ? {
                          id: String(b._id),
                          uniqueId: b.uniqueId || "",
                          totalAmount,
                          totalReceived,
                          balance: Math.max(0, round2(totalAmount - totalReceived)),
                          paymentStatus: b.paymentStatus || "UNPAID",
                          paymentMode: b.paymentMode || "",
                          collectionType: b.collectionType || "FULL",
                          companyShare: round2(b.companyShare || 0),
                          driverShare: round2(b.driverShare || 0),
                          driverFare: b.driverFare ?? null,
                          driverAdvancePaid: b.driverAdvancePaid ?? null,
                          driverPending: b.driverPending ?? null,
                          driver: b.driver
                              ? {
                                    id: String(b.driver._id || ""),
                                    name: b.driver.name || "",
                                    phone: b.driver.phone || "",
                                }
                              : null,
                          fareWithoutGst: round2(
                              b.quotation?.baseFare != null
                                  ? b.quotation.baseFare
                                  : Math.max(
                                        0,
                                        (b.quotation?.grandTotal || totalAmount) -
                                            (b.quotation?.gstAmount || 0)
                                    )
                          ),
                          gstAmount: round2(b.quotation?.gstAmount || 0),
                          fareWithGst: round2(b.quotation?.grandTotal || totalAmount),
                          driverPayout: mapPayoutSnapshot(b, l),
                      }
                    : null,
            };
        });

        if (q && /[A-Za-z]/.test(q) && /\d/.test(q)) {
            const exactRows = data.filter(
                (r) =>
                    String(r.leadUniqueId || "").toUpperCase() === q.toUpperCase() ||
                    String(r.leadCode || "").toLowerCase() === q.toLowerCase() ||
                    String(r.booking?.uniqueId || "").toUpperCase() === q.toUpperCase()
            );
            if (exactRows.length) data = exactRows;
        }

        res.status(200).json({
            success: true,
            data,
            pagination: {
                total: data.length === rows.length ? total : data.length,
                page: pageNum,
                limit: limitNum,
                pages: Math.max(1, Math.ceil(total / limitNum) || 1),
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /admin/accounts/driver-payout
 * Record amount paid to driver (FULL / HALF / PARTIAL).
 * Entry editable 1h by creator; admin anytime (same as customer payments).
 * Body (JSON or multipart): { leadCode, amount, method, payoutType, reference, notes, paymentDate }
 * Optional file field: proof
 */
const recordDriverPayout = async (req, res, next) => {
    try {
        const leadCode = String(req.body?.leadCode || "").trim();
        const lead = await Lead.findOne({ code: leadCode });
        if (!lead) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }
        if (!lead.booking) {
            return res.status(400).json({ success: false, message: "No booking on this lead" });
        }

        const booking = await Booking.findById(lead.booking)
            .populate("driver", "name phone")
            .populate("driverPayoutHistory.recordedBy", "name email");
        if (!booking) {
            return res.status(404).json({ success: false, message: "Booking not found" });
        }
        const owed = owedToDriver(booking, lead);
        const prevPaid = round2(booking.driverPayoutPaid || 0);
        const currentStatus =
            booking.driverPayoutStatus || computePayoutStatus(owed, prevPaid);

        // Fully paid trip — no further payout entries
        if (currentStatus === "PAID" || (owed > 0 && prevPaid + 0.001 >= owed)) {
            booking.driverPayoutStatus = "PAID";
            await booking.save();
            return res.status(400).json({
                success: false,
                message:
                    "Driver amount already fully paid for this trip — no further entries allowed",
                code: "PAYOUT_ALREADY_PAID",
            });
        }

        const amount = round2(req.body?.amount);
        if (!(amount > 0)) {
            return res.status(400).json({ success: false, message: "Valid amount required" });
        }

        const method = String(req.body?.method || "UPI").toUpperCase();
        if (!PAYOUT_METHODS.includes(method)) {
            return res.status(400).json({
                success: false,
                message: `method must be one of: ${PAYOUT_METHODS.join(", ")}`,
            });
        }

        if (!(owed > 0)) {
            return res.status(400).json({
                success: false,
                message: "Set driver fare (or company/driver split) before payout",
            });
        }

        const nextPaid = round2(prevPaid + amount);
        const remainingBefore = Math.max(0, round2(owed - prevPaid));
        if (nextPaid > owed + 0.05) {
            return res.status(400).json({
                success: false,
                message: `Amount exceeds pending. Owed ₹${owed}, already paid ₹${prevPaid}, pending ₹${remainingBefore}`,
            });
        }

        let payoutType =
            normalizePayoutType(req.body?.payoutType || req.body?.paymentType) ||
            "";
        // Auto label: clears remaining → FULL; ~half of remaining → HALF; else PARTIAL
        if (!payoutType) {
            if (amount + 0.05 >= remainingBefore) payoutType = "FULL";
            else if (Math.abs(amount - remainingBefore / 2) <= 0.05) payoutType = "HALF";
            else payoutType = "PARTIAL";
        } else if (
            payoutType === "PARTIAL" &&
            amount + 0.05 >= remainingBefore
        ) {
            payoutType = "FULL";
        }

        const reference = String(req.body?.reference || "").trim();
        const notes = String(req.body?.notes || "").trim();
        const paymentDate = req.body?.paymentDate
            ? new Date(req.body.paymentDate)
            : new Date();

        let proof = {};
        try {
            const uploadedProof = await uploadPayoutProofFromReq(req);
            if (uploadedProof) proof = uploadedProof;
        } catch (uploadErr) {
            return res.status(uploadErr.status || 500).json({
                success: false,
                message: uploadErr.message || "Proof upload failed",
            });
        }

        booking.driverPayoutHistory = booking.driverPayoutHistory || [];
        booking.driverPayoutHistory.push({
            amount,
            method,
            payoutType,
            reference,
            notes,
            paymentDate,
            proof,
            recordedBy: req.user?._id || null,
            createdAt: new Date(),
        });
        syncDriverPayoutTotals(booking, lead);
        // Per-entry 1h edit window (no trip auto-lock)
        booking.driverPayoutLocked = false;
        booking.driverPayoutLockedAt = null;
        booking.driverPayoutLockedBy = null;
        await booking.save();
        await booking.populate("driverPayoutHistory.recordedBy", "name email");

        await logLeadActivity({
            leadId: lead._id,
            type: "PAYMENT",
            title: "Driver payout recorded",
            message: `₹${amount} → driver · ${payoutType} · status ${booking.driverPayoutStatus}`,
            meta: {
                bookingId: booking._id,
                amount,
                method,
                payoutType,
                driverPayoutPaid: booking.driverPayoutPaid,
                driverPayoutStatus: booking.driverPayoutStatus,
                owed,
                proofUrl: proof.url || "",
            },
            userId: req.user?._id,
        });

        res.status(201).json({
            success: true,
            data: {
                leadCode: lead.code,
                bookingId: String(booking._id),
                bookingUniqueId: booking.uniqueId || "",
                driver: booking.driver
                    ? {
                          id: String(booking.driver._id || ""),
                          name: booking.driver.name || "",
                          phone: booking.driver.phone || "",
                      }
                    : null,
                driverPayout: mapPayoutSnapshot(booking, lead),
            },
            message: "Driver payout saved",
        });
    } catch (error) {
        next(error);
    }
};

/**
 * PUT /admin/accounts/driver-payout/:bookingId/entries/:entryId
 * Edit payout entry — creator within 1h; admin anytime.
 */
const updateDriverPayoutEntry = async (req, res, next) => {
    try {
        const { bookingId, entryId } = req.params;
        if (!odm.Types.ObjectId.isValid(bookingId)) {
            return res.status(400).json({ success: false, message: "Invalid booking id" });
        }
        if (!odm.Types.ObjectId.isValid(entryId)) {
            return res.status(400).json({ success: false, message: "Invalid entry id" });
        }

        const booking = await Booking.findById(bookingId)
            .populate("driver", "name phone")
            .populate("driverPayoutHistory.recordedBy", "name email");
        if (!booking) {
            return res.status(404).json({ success: false, message: "Booking not found" });
        }

        const lead = booking.lead
            ? await Lead.findById(booking.lead)
                  .select("code tollCharges parkingCharges otherCharges")
                  .lean()
            : null;

        const entry = (booking.driverPayoutHistory || []).id(entryId);
        if (!entry) {
            return res.status(404).json({ success: false, message: "Payout entry not found" });
        }

        if (!canEditPayoutEntry(req.user, entry)) {
            const createdAt = entry.createdAt ? new Date(entry.createdAt).getTime() : 0;
            const withinHour =
                createdAt && Date.now() - createdAt <= PAYOUT_EDIT_WINDOW_MS;
            return res.status(403).json({
                success: false,
                message: withinHour
                    ? "Only the person who created this entry can edit it within 1 hour"
                    : "Edit window (1 hour) expired — only admin can edit now",
                code: "PAYOUT_EDIT_LOCKED",
            });
        }

        const amount = round2(
            req.body?.amount != null && req.body?.amount !== ""
                ? req.body.amount
                : entry.amount
        );
        if (!(amount > 0)) {
            return res.status(400).json({ success: false, message: "Valid amount required" });
        }

        const method = String(req.body?.method || entry.method || "UPI").toUpperCase();
        if (!PAYOUT_METHODS.includes(method)) {
            return res.status(400).json({
                success: false,
                message: `method must be one of: ${PAYOUT_METHODS.join(", ")}`,
            });
        }

        const payoutTypeRaw = req.body?.payoutType ?? req.body?.paymentType;
        const payoutType =
            payoutTypeRaw != null && payoutTypeRaw !== ""
                ? normalizePayoutType(payoutTypeRaw) || entry.payoutType || "PARTIAL"
                : entry.payoutType || "";

        const owed = owedToDriver(booking, lead);
        const othersPaid = round2(
            (booking.driverPayoutHistory || [])
                .filter((h) => String(h._id) !== String(entryId))
                .reduce((sum, h) => sum + (Number(h.amount) || 0), 0)
        );
        if (othersPaid + amount > owed + 0.05) {
            return res.status(400).json({
                success: false,
                message: `Amount exceeds owed. Owed ₹${owed}, other entries ₹${othersPaid}, max for this entry ₹${round2(Math.max(0, owed - othersPaid))}`,
            });
        }

        const reference =
            req.body?.reference != null
                ? String(req.body.reference).trim()
                : entry.reference || "";
        const notes =
            req.body?.notes != null ? String(req.body.notes).trim() : entry.notes || "";
        const paymentDate = req.body?.paymentDate
            ? new Date(req.body.paymentDate)
            : entry.paymentDate || new Date();

        try {
            const uploadedProof = await uploadPayoutProofFromReq(req);
            if (uploadedProof) entry.proof = uploadedProof;
        } catch (uploadErr) {
            return res.status(uploadErr.status || 500).json({
                success: false,
                message: uploadErr.message || "Proof upload failed",
            });
        }

        entry.amount = amount;
        entry.method = method;
        if (payoutType) entry.payoutType = payoutType;
        entry.reference = reference;
        entry.notes = notes;
        entry.paymentDate = paymentDate;

        syncDriverPayoutTotals(booking, lead);
        booking.driverPayoutLocked = false;
        booking.driverPayoutLockedAt = null;
        booking.driverPayoutLockedBy = null;
        await booking.save();
        await booking.populate("driverPayoutHistory.recordedBy", "name email");

        const leadId = booking.lead || null;
        if (leadId) {
            await logLeadActivity({
                leadId,
                type: "PAYMENT",
                title: "Driver payout entry updated",
                message: `Entry edited · ₹${amount} · ${payoutType || entry.payoutType || ""} · status ${booking.driverPayoutStatus}`,
                meta: {
                    bookingId: booking._id,
                    entryId,
                    amount,
                    method,
                    payoutType: payoutType || entry.payoutType || "",
                    driverPayoutPaid: booking.driverPayoutPaid,
                    driverPayoutStatus: booking.driverPayoutStatus,
                },
                userId: req.user?._id,
            });
        }

        res.status(200).json({
            success: true,
            data: {
                bookingId: String(booking._id),
                bookingUniqueId: booking.uniqueId || "",
                driver: booking.driver
                    ? {
                          id: String(booking.driver._id || ""),
                          name: booking.driver.name || "",
                          phone: booking.driver.phone || "",
                      }
                    : null,
                driverPayout: mapPayoutSnapshot(booking, lead),
            },
            message: "Payout entry updated",
        });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /admin/accounts/driver-payout/:bookingId/unlock
 * Super admin only — unlock so an entry can be edited (including fully paid trips).
 */
const unlockDriverPayout = async (req, res, next) => {
    try {
        if (!req.user?.isSuperAdmin) {
            return res.status(403).json({
                success: false,
                message: "Only admin can unlock driver payout",
            });
        }
        const id = req.params.bookingId;
        if (!odm.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, message: "Invalid booking id" });
        }
        const booking = await Booking.findById(id);
        if (!booking) {
            return res.status(404).json({ success: false, message: "Booking not found" });
        }
        if (!booking.driverPayoutLocked) {
            return res.status(400).json({ success: false, message: "Payout is not locked" });
        }
        if (!(booking.driverPayoutHistory || []).length) {
            return res.status(400).json({
                success: false,
                message: "No payout entries to edit",
            });
        }

        booking.driverPayoutLocked = false;
        booking.driverPayoutLockedAt = null;
        booking.driverPayoutLockedBy = null;
        await booking.save();

        const lead = booking.lead
            ? await Lead.findById(booking.lead)
                  .select("tollCharges parkingCharges otherCharges")
                  .lean()
            : null;

        if (booking.lead) {
            await logLeadActivity({
                leadId: booking.lead,
                type: "PAYMENT",
                title: "Driver payout unlocked",
                message: "Admin unlocked driver payout so an entry can be edited",
                meta: { bookingId: booking._id },
                userId: req.user?._id,
            });
        }

        res.status(200).json({
            success: true,
            data: {
                bookingId: String(booking._id),
                driverPayout: mapPayoutSnapshot(booking, lead),
            },
            message: "Unlocked — you can edit a payout entry",
        });
    } catch (error) {
        next(error);
    }
};

const mapTripPayoutRow = (booking, lead, driver) => {
    const snap = mapPayoutSnapshot(booking, lead);
    return {
        id: String(booking._id),
        bookingId: String(booking._id),
        bookingUniqueId: booking.uniqueId || "",
        leadCode: lead?.code || "",
        leadUniqueId: lead?.uniqueId || booking.uniqueId || "",
        customerName: lead?.name || booking.customerName || "",
        customerPhone: lead?.phone || booking.customerPhone || "",
        driverName: driver?.name || "",
        driverPhone: driver?.phone || "",
        travelDate: booking.travelDate
            ? new Date(booking.travelDate).toISOString().slice(0, 10)
            : "",
        travelEndDate: booking.travelEndDate
            ? new Date(booking.travelEndDate).toISOString().slice(0, 10)
            : "",
        owed: snap.owed,
        paidTotal: snap.paid,
        pending: snap.pending,
        baseFare: snap.baseFare,
        extras: snap.extras,
        advance: snap.advance,
        payoutStatus: snap.status,
        locked: snap.locked,
        entryCount: Array.isArray(booking.driverPayoutHistory)
            ? booking.driverPayoutHistory.length
            : 0,
        lastPayoutAt: booking.driverPayoutLastAt
            ? new Date(booking.driverPayoutLastAt).toISOString().slice(0, 10)
            : "",
        lastMethod: booking.driverPayoutLastMethod || "",
    };
};

/**
 * GET /admin/accounts/driver-payments
 * view=entries (default): payout history rows
 * view=trips: one row per trip with owed / paid / pending
 */
const listDriverPayouts = async (req, res, next) => {
    try {
        const view = String(req.query.view || "entries").trim().toLowerCase();
        const { pageNum, limitNum, skip } = parsePagination(
            req.query.page,
            req.query.limit
        );
        const search = String(req.query.search || "").trim();
        const status = String(req.query.status || "").trim().toUpperCase();
        const method = String(req.query.method || "").trim().toUpperCase();
        const lockedQ = String(req.query.locked || "").trim().toLowerCase();
        const dateFrom = req.query.dateFrom
            ? new Date(`${req.query.dateFrom}T00:00:00.000Z`)
            : null;
        const dateTo = req.query.dateTo
            ? new Date(`${req.query.dateTo}T23:59:59.999Z`)
            : null;

        const payoutTotals = await computeDriverPayoutTotals();

        if (view === "trips") {
            const bookingFilter = {
                $or: [
                    { driverFare: { $gt: 0 } },
                    { driverShare: { $gt: 0 } },
                    { driverPending: { $gt: 0 } },
                    { driverAdvancePaid: { $gt: 0 } },
                ],
            };
            if (lockedQ === "true" || lockedQ === "1") {
                bookingFilter.driverPayoutLocked = true;
            } else if (lockedQ === "false" || lockedQ === "0") {
                bookingFilter.driverPayoutLocked = false;
            }

            let bookings = await Booking.find(bookingFilter)
                .populate(
                    "lead",
                    "code uniqueId name phone tollCharges parkingCharges otherCharges"
                )
                .populate("driver", "name phone")
                .sort({ travelDate: -1, updatedAt: -1 })
                .limit(5000)
                .lean();

            let rows = bookings
                .map((b) => mapTripPayoutRow(b, b.lead, b.driver))
                .filter((r) => r.owed > 0);

            if (status === "PAID") {
                rows = rows.filter((r) => r.payoutStatus === "PAID");
            } else if (status === "PARTIAL") {
                rows = rows.filter((r) => r.payoutStatus === "PARTIAL");
            } else if (status === "UNPAID") {
                rows = rows.filter((r) => r.payoutStatus === "UNPAID");
            } else if (status === "PENDING") {
                rows = rows.filter((r) => r.pending > 0);
            }

            if (search) {
                const q = search.toLowerCase();
                const digits = search.replace(/\D/g, "");
                rows = rows.filter((r) => {
                    const hay = `${r.leadUniqueId} ${r.leadCode} ${r.customerName} ${r.customerPhone} ${r.driverName} ${r.driverPhone} ${r.bookingUniqueId}`.toLowerCase();
                    if (hay.includes(q)) return true;
                    if (digits && String(r.customerPhone || "").includes(digits)) return true;
                    if (digits && String(r.driverPhone || "").includes(digits)) return true;
                    return false;
                });
            }

            if (dateFrom || dateTo) {
                rows = rows.filter((r) => {
                    if (!r.travelDate) return false;
                    const d = new Date(`${r.travelDate}T12:00:00.000Z`);
                    if (dateFrom && d < dateFrom) return false;
                    if (dateTo && d > dateTo) return false;
                    return true;
                });
            }

            const total = rows.length;
            const pageRows = rows.slice(skip, skip + limitNum);

            return res.status(200).json({
                success: true,
                view: "trips",
                data: pageRows,
                summary: {
                    ...payoutTotals,
                    entryCount: total,
                    tripCount: total,
                    amountSum: payoutTotals.driverPaid,
                    pendingSum: payoutTotals.driverPayable,
                    paidSum: payoutTotals.driverPaid,
                },
                pagination: {
                    total,
                    page: pageNum,
                    limit: limitNum,
                    pages: Math.max(1, Math.ceil(total / limitNum) || 1),
                },
            });
        }

        const bookingMatch = {
            "driverPayoutHistory.0": { $exists: true },
        };
        if (["UNPAID", "PARTIAL", "PAID"].includes(status)) {
            bookingMatch.driverPayoutStatus = status;
        }
        if (lockedQ === "true" || lockedQ === "1") {
            bookingMatch.driverPayoutLocked = true;
        } else if (lockedQ === "false" || lockedQ === "0") {
            bookingMatch.driverPayoutLocked = false;
        }

        const pipeline = [
            { $match: bookingMatch },
            {
                $lookup: {
                    from: "leads",
                    localField: "lead",
                    foreignField: "_id",
                    as: "leadDoc",
                },
            },
            {
                $lookup: {
                    from: "drivers",
                    localField: "driver",
                    foreignField: "_id",
                    as: "driverDoc",
                },
            },
            {
                $addFields: {
                    leadDoc: { $arrayElemAt: ["$leadDoc", 0] },
                    driverDoc: { $arrayElemAt: ["$driverDoc", 0] },
                },
            },
            { $unwind: "$driverPayoutHistory" },
        ];

        const entryMatch = {};
        if (method && PAYOUT_METHODS.includes(method)) {
            entryMatch["driverPayoutHistory.method"] = method;
        }
        if (dateFrom || dateTo) {
            entryMatch["driverPayoutHistory.paymentDate"] = {};
            if (dateFrom) entryMatch["driverPayoutHistory.paymentDate"].$gte = dateFrom;
            if (dateTo) entryMatch["driverPayoutHistory.paymentDate"].$lte = dateTo;
        }
        if (Object.keys(entryMatch).length) {
            pipeline.push({ $match: entryMatch });
        }

        if (search) {
            const rx = new RegExp(escapeRegex(search), "i");
            const digits = String(search).replace(/\D/g, "");
            const or = [
                { uniqueId: rx },
                { code: rx },
                { customerName: rx },
                { customerPhone: rx },
                { "leadDoc.uniqueId": rx },
                { "leadDoc.code": rx },
                { "leadDoc.name": rx },
                { "leadDoc.phone": rx },
                { "driverDoc.name": rx },
                { "driverDoc.phone": rx },
                { "driverPayoutHistory.reference": rx },
                { "driverPayoutHistory.notes": rx },
            ];
            if (digits && /^[\d\s+-]+$/.test(String(search).trim())) {
                or.push({ customerPhone: { $regex: escapeRegex(digits) } });
                or.push({ "leadDoc.phone": { $regex: escapeRegex(digits) } });
                or.push({ "driverDoc.phone": { $regex: escapeRegex(digits) } });
            }
            pipeline.push({ $match: { $or: or } });
        }

        pipeline.push({
            $sort: {
                "driverPayoutHistory.paymentDate": -1,
                "driverPayoutHistory.createdAt": -1,
            },
        });

        pipeline.push({
            $facet: {
                rows: [
                    { $skip: skip },
                    { $limit: limitNum },
                    {
                        $project: {
                            _id: 0,
                            entryId: { $toString: "$driverPayoutHistory._id" },
                            bookingId: { $toString: "$_id" },
                            bookingUniqueId: { $ifNull: ["$uniqueId", ""] },
                            leadCode: { $ifNull: ["$leadDoc.code", ""] },
                            leadUniqueId: {
                                $ifNull: ["$leadDoc.uniqueId", "$uniqueId"],
                            },
                            customerName: {
                                $ifNull: [
                                    "$leadDoc.name",
                                    { $ifNull: ["$customerName", ""] },
                                ],
                            },
                            customerPhone: {
                                $ifNull: [
                                    "$leadDoc.phone",
                                    { $ifNull: ["$customerPhone", ""] },
                                ],
                            },
                            driverName: { $ifNull: ["$driverDoc.name", ""] },
                            driverPhone: { $ifNull: ["$driverDoc.phone", ""] },
                            travelDate: "$travelDate",
                            travelEndDate: "$travelEndDate",
                            amount: "$driverPayoutHistory.amount",
                            method: "$driverPayoutHistory.method",
                            reference: "$driverPayoutHistory.reference",
                            notes: "$driverPayoutHistory.notes",
                            paymentDate: "$driverPayoutHistory.paymentDate",
                            proofUrl: {
                                $ifNull: ["$driverPayoutHistory.proof.url", ""],
                            },
                            proofName: {
                                $ifNull: [
                                    "$driverPayoutHistory.proof.originalName",
                                    "",
                                ],
                            },
                            createdAt: "$driverPayoutHistory.createdAt",
                            owed: {
                                $cond: [
                                    {
                                        $and: [
                                            { $ne: ["$driverFare", null] },
                                            { $gte: ["$driverFare", 0] },
                                        ],
                                    },
                                    "$driverFare",
                                    { $ifNull: ["$driverShare", 0] },
                                ],
                            },
                            paidTotal: { $ifNull: ["$driverPayoutPaid", 0] },
                            payoutStatus: {
                                $ifNull: ["$driverPayoutStatus", "UNPAID"],
                            },
                            locked: { $ifNull: ["$driverPayoutLocked", false] },
                        },
                    },
                ],
                total: [{ $count: "count" }],
                totals: [
                    {
                        $group: {
                            _id: null,
                            amountSum: { $sum: "$driverPayoutHistory.amount" },
                            bookingIds: { $addToSet: "$_id" },
                        },
                    },
                ],
            },
        });

        const agg = await Booking.aggregate(pipeline);
        const facet = agg[0] || { rows: [], total: [], totals: [] };
        const total = facet.total[0]?.count || 0;
        const amountSum = round2(facet.totals[0]?.amountSum || 0);
        const tripCount = facet.totals[0]?.bookingIds?.length || 0;

        const data = (facet.rows || []).map((r) => {
            const owed = round2(r.owed);
            const paidTotal = round2(r.paidTotal);
            return {
                id: r.entryId || `${r.bookingId}-${r.paymentDate}`,
                entryId: r.entryId || "",
                bookingId: r.bookingId || "",
                bookingUniqueId: r.bookingUniqueId || "",
                leadCode: r.leadCode || "",
                leadUniqueId: r.leadUniqueId || "",
                customerName: r.customerName || "",
                customerPhone: r.customerPhone || "",
                driverName: r.driverName || "",
                driverPhone: r.driverPhone || "",
                travelDate: r.travelDate
                    ? new Date(r.travelDate).toISOString().slice(0, 10)
                    : "",
                travelEndDate: r.travelEndDate
                    ? new Date(r.travelEndDate).toISOString().slice(0, 10)
                    : "",
                amount: round2(r.amount),
                method: r.method || "",
                reference: r.reference || "",
                notes: r.notes || "",
                paymentDate: r.paymentDate
                    ? new Date(r.paymentDate).toISOString().slice(0, 10)
                    : "",
                proofUrl: r.proofUrl || "",
                proofName: r.proofName || "",
                createdAt: r.createdAt
                    ? new Date(r.createdAt).toISOString()
                    : null,
                owed,
                paidTotal,
                pending: Math.max(0, round2(owed - paidTotal)),
                payoutStatus: computePayoutStatus(owed, paidTotal),
                locked: Boolean(r.locked),
            };
        });

        res.status(200).json({
            success: true,
            view: "entries",
            data,
            summary: {
                ...payoutTotals,
                entryCount: total,
                tripCount,
                amountSum,
                pendingSum: payoutTotals.driverPayable,
                paidSum: payoutTotals.driverPaid,
            },
            pagination: {
                total,
                page: pageNum,
                limit: limitNum,
                pages: Math.max(1, Math.ceil(total / limitNum) || 1),
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * One row per booking/lead — full A–Z accounts snapshot.
 */
const mapCompleteReportRow = (booking, paymentAgg = null) => {
    const lead = booking.lead && typeof booking.lead === "object" ? booking.lead : null;
    const quotation =
        booking.quotation && typeof booking.quotation === "object"
            ? booking.quotation
            : null;
    const customer =
        lead?.convertedCustomer && typeof lead.convertedCustomer === "object"
            ? lead.convertedCustomer
            : null;
    const driver =
        booking.driver && typeof booking.driver === "object" ? booking.driver : null;
    const vendor =
        booking.vendor && typeof booking.vendor === "object" ? booking.vendor : null;
    const vehicle =
        booking.vehicle && typeof booking.vehicle === "object" ? booking.vehicle : null;

    const fareWithGst = round2(quotation?.grandTotal || booking.totalAmount || 0);
    const gstAmount = round2(quotation?.gstAmount || 0);
    const gstPercent = Number(quotation?.gstPercent) || 0;
    const fareWithoutGst = round2(
        quotation?.baseFare != null
            ? Number(quotation.baseFare)
            : Math.max(0, fareWithGst - gstAmount)
    );
    const driverFare = owedToDriver(booking, lead);
    const driverPayoutPaid = round2(booking.driverPayoutPaid || 0);
    const driverPayoutPending = Math.max(0, round2(driverFare - driverPayoutPaid));
    const driverPayoutStatus = computePayoutStatus(driverFare, driverPayoutPaid);
    const driverBaseFare =
        booking.driverFare != null && Number(booking.driverFare) >= 0
            ? round2(booking.driverFare)
            : round2(booking.driverShare || 0);
    const driverExtras = sumLeadExtras(lead);
    const commission = round2(Math.max(0, fareWithoutGst - driverBaseFare));
    const customerPaid = round2(booking.totalReceived || 0);
    const customerPending = Math.max(0, round2(fareWithGst - customerPaid));
    const collectionType = String(
        booking.collectionType || booking.companyCollectionType || "FULL"
    ).toUpperCase();

    const payCount = paymentAgg?.count || 0;
    const paySum = round2(paymentAgg?.sum || 0);
    const lastPayAt = paymentAgg?.lastDate
        ? new Date(paymentAgg.lastDate).toISOString().slice(0, 10)
        : "";
    const lastPayMethod = paymentAgg?.lastMethod || "";

    const payoutHistory = Array.isArray(booking.driverPayoutHistory)
        ? booking.driverPayoutHistory
        : [];

    return {
        id: String(booking._id),
        bookingId: String(booking._id),
        bookingUniqueId: booking.uniqueId || "",
        bookingCode: booking.code || "",
        bookingStatus: booking.status || "",
        tripStatus: booking.tripStatus || "",
        assignmentStatus: booking.assignmentStatus || "",

        leadCode: lead?.code || "",
        leadUniqueId: lead?.uniqueId || "",
        leadStatus: lead?.status || "",
        customerName: lead?.name || booking.customerName || "",
        customerPhone: lead?.phone || booking.customerPhone || "",
        customerEmail: lead?.email || booking.customerEmail || "",
        customerType: customer?.customerType || "UNVERIFIED",

        travelDate: booking.travelDate
            ? new Date(booking.travelDate).toISOString().slice(0, 10)
            : "",
        travelEndDate: booking.travelEndDate
            ? new Date(booking.travelEndDate).toISOString().slice(0, 10)
            : "",
        pickupTime: booking.pickupTime || "",
        pickupAddress: booking.pickupAddress || "",
        dropAddress: booking.dropAddress || "",
        travelType: booking.travelType || "",
        vehicleType: booking.vehicleType || "",
        totalDays: Number(booking.totalDays) || 1,

        driverName: driver?.name || "",
        driverPhone: driver?.phone || "",
        driverCode: driver?.code || driver?.uniqueId || "",
        vendorName: vendor?.name || "",
        vendorCode: vendor?.code || "",
        vehicleNumber: vehicle?.vehicleNumber || "",
        vehicleLabel: vehicle?.makerModel || booking.vehicleType || "",

        quotationUniqueId: quotation?.uniqueId || quotation?.code || "",
        fareWithoutGst,
        gstPercent,
        gstAmount,
        fareWithGst,
        tripTotal: round2(booking.totalAmount || fareWithGst),

        paymentMode: booking.paymentMode || "",
        collectionType: collectionType === "HALF" ? "HALF" : "FULL",
        advancePercent: Number(booking.advancePercent) || 0,
        requiredAdvance: round2(booking.requiredAdvance || 0),
        paymentStatus: booking.paymentStatus || "",
        customerPaid,
        customerPending,
        companyReceived: round2(booking.companyReceived || 0),
        driverReceived: round2(booking.driverReceived || 0),

        paymentEntryCount: payCount,
        paymentEntrySum: paySum,
        lastCustomerPaymentDate: lastPayAt,
        lastCustomerPaymentMethod: lastPayMethod,

        driverFare,
        driverBaseFare,
        driverExtras,
        driverAdvancePaid:
            booking.driverAdvancePaid != null
                ? round2(booking.driverAdvancePaid)
                : null,
        driverPendingAssign:
            booking.driverPending != null ? round2(booking.driverPending) : null,
        driverPayoutPaid,
        driverPayoutPending,
        driverPayoutStatus,
        driverPayoutLocked: Boolean(booking.driverPayoutLocked),
        driverPayoutEntryCount: payoutHistory.length,
        lastDriverPayoutDate: booking.driverPayoutLastAt
            ? new Date(booking.driverPayoutLastAt).toISOString().slice(0, 10)
            : "",
        lastDriverPayoutMethod: booking.driverPayoutLastMethod || "",
        lastDriverPayoutReference: booking.driverPayoutLastReference || "",

        companyCommission: commission,
        companyShareStored: round2(booking.companyShare || 0),
        driverShareStored: round2(booking.driverShare || 0),

        specialNotes: booking.specialNotes || "",
        createdAt: booking.createdAt
            ? new Date(booking.createdAt).toISOString().slice(0, 10)
            : "",
    };
};

const fetchCompleteReportRows = async (query = {}) => {
    const search = String(query.search || "").trim();
    const paymentStatus = String(query.paymentStatus || "").trim().toUpperCase();
    const payoutStatus = String(query.payoutStatus || "").trim().toUpperCase();
    const leadStatus = String(query.leadStatus || "").trim().toUpperCase();
    const customerType = String(query.customerType || "").trim().toUpperCase();
    const dateFrom = query.dateFrom
        ? new Date(`${query.dateFrom}T00:00:00.000Z`)
        : null;
    const dateTo = query.dateTo
        ? new Date(`${query.dateTo}T23:59:59.999Z`)
        : null;

    const filter = {};
    if (paymentStatus) filter.paymentStatus = paymentStatus;
    if (["UNPAID", "PARTIAL", "PAID"].includes(payoutStatus)) {
        filter.driverPayoutStatus = payoutStatus;
    }
    if (dateFrom || dateTo) {
        filter.travelDate = {};
        if (dateFrom) filter.travelDate.$gte = dateFrom;
        if (dateTo) filter.travelDate.$lte = dateTo;
    }

    let bookings = await Booking.find(filter)
        .populate({
            path: "lead",
            select:
                "code uniqueId name phone email status convertedCustomer tollCharges parkingCharges otherCharges",
            populate: {
                path: "convertedCustomer",
                select: "customerType uniqueId code",
            },
        })
        .populate("quotation", "uniqueId code baseFare gstPercent gstAmount grandTotal")
        .populate("driver", "name phone code uniqueId")
        .populate("vendor", "name code")
        .populate("vehicle", "vehicleNumber makerModel")
        .sort({ travelDate: -1, createdAt: -1 })
        .limit(5000)
        .lean();

    if (search) {
        const q = search.toLowerCase();
        const digits = search.replace(/\D/g, "");
        bookings = bookings.filter((b) => {
            const lead = b.lead || {};
            const driver = b.driver || {};
            const hay = `${lead.uniqueId || ""} ${lead.code || ""} ${lead.name || ""} ${lead.phone || ""} ${b.customerName || ""} ${b.customerPhone || ""} ${b.uniqueId || ""} ${driver.name || ""} ${driver.phone || ""}`.toLowerCase();
            if (hay.includes(q)) return true;
            if (digits && String(lead.phone || b.customerPhone || "").includes(digits)) {
                return true;
            }
            return false;
        });
    }

    if (leadStatus) {
        bookings = bookings.filter(
            (b) => String(b.lead?.status || "").toUpperCase() === leadStatus
        );
    }
    if (customerType) {
        bookings = bookings.filter((b) => {
            const t =
                b.lead?.convertedCustomer?.customerType || "UNVERIFIED";
            return String(t).toUpperCase() === customerType;
        });
    }

    const bookingIds = bookings.map((b) => b._id);
    let payAggs = [];
    if (bookingIds.length) {
        payAggs = await PaymentRecord.aggregate([
            {
                $match: {
                    booking: { $in: bookingIds },
                    isVoid: { $ne: true },
                },
            },
            {
                $sort: { paymentDate: -1, createdAt: -1 },
            },
            {
                $group: {
                    _id: "$booking",
                    count: { $sum: 1 },
                    sum: { $sum: "$amount" },
                    lastDate: { $first: "$paymentDate" },
                    lastMethod: { $first: "$paymentMethod" },
                },
            },
        ]);
    }
    const payMap = new Map(payAggs.map((p) => [String(p._id), p]));

    return bookings.map((b) =>
        mapCompleteReportRow(b, payMap.get(String(b._id)) || null)
    );
};

const buildCompleteReportSummary = (rows) => {
    let fareWithoutGst = 0;
    let gstTotal = 0;
    let fareWithGst = 0;
    let customerPaid = 0;
    let customerPending = 0;
    let driverOwed = 0;
    let driverPaid = 0;
    let driverPending = 0;
    let commission = 0;

    for (const r of rows) {
        fareWithoutGst = round2(fareWithoutGst + (Number(r.fareWithoutGst) || 0));
        gstTotal = round2(gstTotal + (Number(r.gstAmount) || 0));
        fareWithGst = round2(fareWithGst + (Number(r.fareWithGst) || 0));
        customerPaid = round2(customerPaid + (Number(r.customerPaid) || 0));
        customerPending = round2(
            customerPending + (Number(r.customerPending) || 0)
        );
        driverOwed = round2(driverOwed + (Number(r.driverFare) || 0));
        driverPaid = round2(driverPaid + (Number(r.driverPayoutPaid) || 0));
        driverPending = round2(
            driverPending + (Number(r.driverPayoutPending) || 0)
        );
        commission = round2(commission + (Number(r.companyCommission) || 0));
    }

    return {
        tripCount: rows.length,
        fareWithoutGst,
        gstTotal,
        fareWithGst,
        customerPaid,
        customerPending,
        driverOwed,
        driverPaid,
        driverPending,
        companyCommission: commission,
    };
};

/** GET /admin/accounts/complete-report */
const listCompleteReport = async (req, res, next) => {
    try {
        const { pageNum, limitNum, skip } = parsePagination(
            req.query.page,
            req.query.limit
        );
        const allRows = await fetchCompleteReportRows(req.query);
        const summary = buildCompleteReportSummary(allRows);
        const total = allRows.length;
        const rows = allRows.slice(skip, skip + limitNum);

        res.status(200).json({
            success: true,
            data: rows,
            summary,
            pagination: {
                total,
                page: pageNum,
                limit: limitNum,
                pages: Math.max(1, Math.ceil(total / limitNum) || 1),
            },
        });
    } catch (error) {
        next(error);
    }
};

/** GET /admin/accounts/complete-report/export.xlsx */
const exportCompleteReportExcel = async (req, res, next) => {
    try {
        const rows = await fetchCompleteReportRows(req.query);
        const summary = buildCompleteReportSummary(rows);
        const sheetRows = rows.map((r) => ({
            "Lead ID": r.leadUniqueId,
            "Lead code": r.leadCode,
            "Lead status": r.leadStatus,
            "Booking ID": r.bookingUniqueId,
            "Booking status": r.bookingStatus,
            "Trip status": r.tripStatus,
            "Assignment": r.assignmentStatus,
            Customer: r.customerName,
            Phone: r.customerPhone,
            Email: r.customerEmail,
            "Customer type": r.customerType,
            "Travel from": r.travelDate,
            "Travel to": r.travelEndDate,
            "Pickup time": r.pickupTime,
            Pickup: r.pickupAddress,
            Drop: r.dropAddress,
            "Travel type": r.travelType,
            "Vehicle type": r.vehicleType,
            Days: r.totalDays,
            Driver: r.driverName,
            "Driver phone": r.driverPhone,
            "Driver code": r.driverCode,
            Vendor: r.vendorName,
            Vehicle: r.vehicleNumber || r.vehicleLabel,
            Quotation: r.quotationUniqueId,
            "Fare (ex-GST)": r.fareWithoutGst,
            "GST %": r.gstPercent,
            GST: r.gstAmount,
            "Fare (with GST)": r.fareWithGst,
            "Trip total": r.tripTotal,
            "Payment mode": r.paymentMode,
            "Full / Half": r.collectionType,
            "Payment status": r.paymentStatus,
            "Customer paid": r.customerPaid,
            "Customer pending": r.customerPending,
            "Company received": r.companyReceived,
            "Driver received (customer→driver)": r.driverReceived,
            "Customer payment entries": r.paymentEntryCount,
            "Last customer payment": r.lastCustomerPaymentDate,
            "Last pay method": r.lastCustomerPaymentMethod,
            "Driver fare (assign)": round2(
                (Number(r.driverBaseFare) || 0) + (Number(r.driverExtras) || 0)
            ),
            "Driver payout paid": r.driverPayoutPaid,
            "Driver payout pending": r.driverPayoutPending,
            "Driver payout status": r.driverPayoutStatus,
            "Driver payout locked": r.driverPayoutLocked ? "YES" : "NO",
            "Driver payout entries": r.driverPayoutEntryCount,
            "Last driver payout": r.lastDriverPayoutDate,
            "Last payout mode": r.lastDriverPayoutMethod,
            "Last payout ref": r.lastDriverPayoutReference,
            "Company commission": r.companyCommission,
            Notes: r.specialNotes,
            Created: r.createdAt,
        }));

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(
            sheetRows.length
                ? sheetRows
                : [{ Message: "No bookings for selected filters" }]
        );
        XLSX.utils.book_append_sheet(wb, ws, "Complete report");
        const sumWs = XLSX.utils.json_to_sheet([summary]);
        XLSX.utils.book_append_sheet(wb, sumWs, "Summary");
        const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
        const filename = `accounts-complete-report-${new Date()
            .toISOString()
            .slice(0, 10)}.xlsx`;
        res.setHeader(
            "Content-Type",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        res.setHeader(
            "Content-Disposition",
            `attachment; filename="${filename}"`
        );
        res.setHeader("Content-Length", buffer.length);
        return res.send(buffer);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    listPaymentDetails,
    exportPaymentDetailsExcel,
    exportPaymentDetailsPdf,
    searchPayableTrips,
    listDriverPayouts,
    listCompleteReport,
    exportCompleteReportExcel,
    recordDriverPayout,
    updateDriverPayoutEntry,
    unlockDriverPayout,
    ONLINE_METHODS,
};
