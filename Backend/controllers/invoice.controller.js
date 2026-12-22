const Lead = require("../models/Lead");
const Booking = require("../models/Booking");
const Invoice = require("../models/Invoice");
const InvoiceCommunication = require("../models/InvoiceCommunication");
const Company = require("../models/Company");
const Quotation = require("../models/Quotation");
const { allocateUniqueId } = require("../utils/idSeries");
const { logLeadActivity } = require("../utils/leadWorkflow");
const { sendMailWithAttachment, getSmtpConfig } = require("../utils/mailer");
const { buildInvoiceMessages } = require("../utils/bookingMessages");
const { buildInvoicePdf } = require("../utils/invoicePdf");
const { calcTotalDays } = require("../utils/travelDates");
const {
    getPaymentSummaryData,
} = require("./bookingWorkflow.controller");
const {
    pickOtherChargeItems,
    sumOtherChargeItems,
    normalizeOtherChargeItems,
} = require("../utils/otherCharges");

const findLeadByCode = async (code) => {
    const ref = String(code || "").trim();
    if (!ref || !ref.startsWith("led_")) return null;
    return Lead.findOne({ code: ref });
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const toPublicInvoice = (doc) => {
    if (!doc) return null;
    const o = doc.toObject ? doc.toObject() : { ...doc };
    o.id = String(o._id);
    delete o.__v;
    o.otherChargeItems = pickOtherChargeItems(o, {
        otherCharges: o.additionalCharges,
        otherChargeItems: o.otherChargeItems,
    });
    return o;
};

const getCompany = async () => {
    try {
        return await Company.findOne({ key: "default" }).lean();
    } catch {
        return null;
    }
};

const buildAutoInvoicePayload = async (lead, booking, userId) => {
    await booking.populate([
        { path: "driver", select: "name phone" },
        { path: "vehicle", select: "vehicleNumber" },
        {
            path: "quotation",
            select:
                "baseFare gstPercent gstAmount discount additionalCharges tollCharges parkingCharges otherCharges otherChargeItems grandTotal",
        },
    ]);

    // Reload quotation explicitly if populate only left an id
    let quotation = booking.quotation;
    if (quotation && typeof quotation === "object" && !quotation.grandTotal && quotation._id) {
        quotation = await Quotation.findById(quotation._id).lean();
    } else if (booking.quotation && !quotation?.baseFare) {
        const qid = booking.quotation._id || booking.quotation;
        quotation = await Quotation.findById(qid).lean();
    }

    const summary = await getPaymentSummaryData(lead);

    let gstPercent = 0;
    let gstAmount = 0;
    let discount = 0;
    let additionalCharges = 0;
    let baseFare = 0;
    let tollAmt = 0;
    let parkingAmt = 0;
    let otherAmt = 0;

    const bookingTotal = round2(booking.totalAmount || 0);

    if (quotation && typeof quotation === "object") {
        baseFare = round2(Number(quotation.baseFare) > 0 ? quotation.baseFare : 0);
        gstPercent = Number(quotation.gstPercent) || 0;
        gstAmount = round2(Number(quotation.gstAmount) > 0 ? quotation.gstAmount : 0);
        discount = round2(Number(quotation.discount) || 0);
        tollAmt = round2(Number(quotation.tollCharges) || 0);
        parkingAmt = round2(Number(quotation.parkingCharges) || 0);
        otherAmt = round2(Number(quotation.otherCharges) || 0);
        const extrasSum = round2(tollAmt + parkingAmt + otherAmt);
        additionalCharges = round2(
            extrasSum > 0 ? extrasSum : Number(quotation.additionalCharges) || 0
        );
        if (!(baseFare > 0) && Number(quotation.grandTotal) > 0) {
            // Derive base from grand total when base missing
            baseFare = round2(
                Number(quotation.grandTotal) - gstAmount + discount - additionalCharges
            );
        }
    }

    // Fallback to lead extras if quotation has no breakdown
    if (!(tollAmt > 0 || parkingAmt > 0 || otherAmt > 0)) {
        tollAmt = round2(Number(lead.tollCharges) || 0);
        parkingAmt = round2(Number(lead.parkingCharges) || 0);
        otherAmt = round2(Number(lead.otherCharges) || 0);
        const leadExtras = round2(tollAmt + parkingAmt + otherAmt);
        if (leadExtras > 0 && !(additionalCharges > 0)) {
            additionalCharges = leadExtras;
        }
    }

    // Fallback to booking total (often already includes GST)
    if (!(baseFare > 0) && bookingTotal > 0) {
        if (gstPercent > 0) {
            // booking total = base + gst → reverse
            baseFare = round2(bookingTotal / (1 + gstPercent / 100));
            gstAmount = round2(bookingTotal - baseFare);
        } else if (gstAmount > 0 && gstAmount < bookingTotal) {
            baseFare = round2(bookingTotal - gstAmount);
        } else {
            baseFare = bookingTotal;
        }
    }

    if (!(gstAmount > 0) && gstPercent > 0 && baseFare > 0) {
        gstAmount = round2((baseFare * gstPercent) / 100);
    }

    // Line items = journey only. Toll/parking/other go in PDF fare fields (no double-count).
    const lineItems = [
        {
            description: `Trip — ${booking.pickupAddress} → ${booking.dropAddress}`,
            quantity: Math.max(1, booking.totalDays || 1),
            unitPrice: baseFare,
            amount: baseFare,
        },
    ];

    const subtotal = round2(baseFare);
    // PDF "Other Charges" = other only when breakdown exists; else legacy lump
    const invoiceOtherCharges =
        tollAmt > 0 || parkingAmt > 0 || otherAmt > 0
            ? otherAmt
            : round2(Number(quotation?.additionalCharges) || additionalCharges || 0);
    const grandTotal = round2(
        bookingTotal > 0
            ? bookingTotal
            : Number(quotation?.grandTotal) > 0
              ? quotation.grandTotal
              : subtotal + gstAmount - discount + tollAmt + parkingAmt + invoiceOtherCharges
    );
    const amountPaid = round2(
        Number(summary.totalReceived) > 0
            ? summary.totalReceived
            : Number(booking.totalReceived) || 0
    );
    const amountDue = Math.max(0, round2(grandTotal - amountPaid));

    const company = await getCompany();

    return {
        lead: lead._id,
        booking: booking._id,
        status: "DRAFT",
        invoiceDate: new Date(),
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        customerEmail: booking.customerEmail || lead.email || "",
        customerAddress: booking.pickupAddress || "",
        firmName: "",
        customerGstin: "",
        bookingNo: booking.uniqueId || booking.code,
        travelDate: booking.travelDate,
        travelEndDate: booking.travelEndDate || lead.travelEndDate || null,
        pickupAddress: booking.pickupAddress,
        dropAddress: booking.dropAddress,
        vehicleType: booking.vehicleType || "",
        vehicleNumber: booking.vehicle?.vehicleNumber || "",
        driverName: booking.driver?.name || "",
        driverPhone: booking.driver?.phone || "",
        travelType: booking.travelType || "",
        totalDays: calcTotalDays(
            booking.travelDate,
            booking.travelEndDate || lead.travelEndDate,
            booking.totalDays || 1
        ),
        journeyFare: baseFare,
        tollPlaza: tollAmt > 0 ? String(tollAmt) : "Inclusive",
        parkingFee: parkingAmt > 0 ? String(parkingAmt) : "",
        nightCharges: 0,
        lineItems,
        subtotal,
        gstPercent,
        gstAmount,
        discount,
        additionalCharges: invoiceOtherCharges,
        otherChargeItems: pickOtherChargeItems(
            quotation,
            lead,
            invoiceOtherCharges > 0 ? { otherCharges: invoiceOtherCharges } : null
        ),
        grandTotal,
        amountPaid,
        amountDue,
        notes: "",
        terms: company?.termsAndConditions
            ? String(company.termsAndConditions).replace(/<[^>]+>/g, " ").slice(0, 2000)
            : "",
        paymentSnapshot: (summary.records || []).map((p) => ({
            amount: p.amount,
            paymentMethod: p.paymentMethod,
            paidTo: p.paidTo,
            transactionReference: p.transactionReference || "",
            paymentDate: p.paymentDate,
        })),
        createdBy: userId || null,
        updatedBy: userId || null,
    };
};

const recalcTotals = (body, existing = {}) => {
    const lineItems = Array.isArray(body.lineItems)
        ? body.lineItems.map((i) => {
              const qty = Math.max(0, Number(i.quantity) || 0);
              const unit = Math.max(0, Number(i.unitPrice) || 0);
              const amount =
                  i.amount != null ? round2(i.amount) : round2(qty * unit);
              return {
                  description: String(i.description || "").trim() || "Item",
                  quantity: qty,
                  unitPrice: unit,
                  amount,
              };
          })
        : existing.lineItems || [];

    const subtotal = round2(
        body.subtotal != null
            ? body.subtotal
            : lineItems.reduce((s, i) => s + (Number(i.amount) || 0), 0)
    );
    const gstPercent = Math.min(
        100,
        Math.max(0, Number(body.gstPercent != null ? body.gstPercent : existing.gstPercent) || 0)
    );
    const gstAmount =
        body.gstAmount != null
            ? round2(body.gstAmount)
            : round2((subtotal * gstPercent) / 100);
    const discount = round2(
        body.discount != null ? body.discount : existing.discount || 0
    );
    const namedItems =
        body.otherChargeItems != null
            ? normalizeOtherChargeItems(body.otherChargeItems)
            : Array.isArray(existing.otherChargeItems)
              ? normalizeOtherChargeItems(existing.otherChargeItems)
              : [];
    const additionalCharges = round2(
        body.otherChargeItems != null
            ? sumOtherChargeItems(namedItems)
            : body.additionalCharges != null
              ? body.additionalCharges
              : existing.additionalCharges || 0
    );
    const grandTotal =
        body.grandTotal != null
            ? round2(body.grandTotal)
            : Math.max(0, round2(subtotal + gstAmount - discount + additionalCharges));
    const amountPaid = round2(
        body.amountPaid != null ? body.amountPaid : existing.amountPaid || 0
    );
    const amountDue = Math.max(0, round2(grandTotal - amountPaid));

    return {
        lineItems,
        subtotal,
        gstPercent,
        gstAmount,
        discount,
        additionalCharges,
        otherChargeItems:
            body.otherChargeItems != null
                ? namedItems
                : namedItems.length
                  ? namedItems
                  : additionalCharges > 0
                    ? [{ name: "Other", amount: additionalCharges }]
                    : [],
        grandTotal,
        amountPaid,
        amountDue,
    };
};

/** POST /admin/leads/:code/invoices — auto-create from completed booking */
const createInvoice = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        if (lead.status !== "COMPLETED") {
            return res.status(400).json({
                success: false,
                message: "Invoice can be created only after trip is completed",
            });
        }
        if (!lead.booking) {
            return res.status(400).json({ success: false, message: "Booking missing" });
        }

        const booking = await Booking.findById(lead.booking);
        if (!booking || booking.tripStatus !== "COMPLETED") {
            return res.status(400).json({
                success: false,
                message: "Booking trip must be completed",
            });
        }

        const uniqueId = await allocateUniqueId("invoice");
        const payload = await buildAutoInvoicePayload(lead, booking, req.user?._id);

        // Optional overrides — only when body actually sends fare fields
        const body = req.body && typeof req.body === "object" ? req.body : {};
        const hasFareOverride =
            body.lineItems != null ||
            body.grandTotal != null ||
            body.subtotal != null ||
            body.journeyFare != null ||
            body.gstAmount != null ||
            body.amountPaid != null;

        if (hasFareOverride) {
            Object.assign(payload, recalcTotals(body, payload));
            if (body.journeyFare != null) {
                payload.journeyFare = round2(body.journeyFare);
            }
        }
        if (body.notes != null) payload.notes = String(body.notes).trim();
        if (body.terms != null) payload.terms = String(body.terms).trim();
        if (body.invoiceDate) payload.invoiceDate = new Date(body.invoiceDate);
        if (body.dueDate) payload.dueDate = new Date(body.dueDate);

        if (!(Number(payload.journeyFare) > 0) && Number(payload.subtotal) > 0) {
            payload.journeyFare = payload.subtotal;
        }
        if (!(Number(payload.grandTotal) > 0)) {
            return res.status(400).json({
                success: false,
                message: "Could not resolve invoice amounts from booking / quotation",
                data: {
                    bookingTotal: booking.totalAmount,
                    journeyFare: payload.journeyFare,
                    grandTotal: payload.grandTotal,
                },
            });
        }

        const invoice = await Invoice.create({ ...payload, uniqueId });

        await logLeadActivity({
            leadId: lead._id,
            type: "INVOICE",
            title: "Invoice created",
            message: uniqueId,
            meta: { invoiceId: invoice._id, uniqueId, grandTotal: invoice.grandTotal },
            userId: req.user?._id,
        });

        res.status(201).json({
            success: true,
            data: toPublicInvoice(invoice),
            message: "Invoice created",
        });
    } catch (error) {
        next(error);
    }
};

const escapeRegex = (str) => String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePagination = (page, limit) => {
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const skip = (pageNum - 1) * limitNum;
    return { pageNum, limitNum, skip };
};

const mapInvoiceRow = (doc) => {
    const o = toPublicInvoice(doc);
    if (o.lead && typeof o.lead === "object") {
        o.lead = {
            id: String(o.lead._id || ""),
            code: o.lead.code || "",
            uniqueId: o.lead.uniqueId || "",
            name: o.lead.name || "",
            phone: o.lead.phone || "",
        };
    }
    if (o.booking && typeof o.booking === "object") {
        o.booking = {
            id: String(o.booking._id || ""),
            code: o.booking.code || "",
            uniqueId: o.booking.uniqueId || "",
        };
    }
    if (o.invoiceDate) o.invoiceDate = new Date(o.invoiceDate).toISOString().slice(0, 10);
    if (o.dueDate) o.dueDate = new Date(o.dueDate).toISOString().slice(0, 10);
    else o.dueDate = "";
    if (o.travelDate) o.travelDate = new Date(o.travelDate).toISOString().slice(0, 10);
    else o.travelDate = "";
    if (o.travelEndDate) o.travelEndDate = new Date(o.travelEndDate).toISOString().slice(0, 10);
    else o.travelEndDate = "";
    return o;
};

/** GET /admin/leads/:code/invoices — per-lead list with optional filters/pagination */
const listInvoices = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const { search, status, page = 1, limit = 50 } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);
        const filter = { lead: lead._id, isDeleted: false };

        if (status) {
            const st = String(status).toUpperCase();
            if (!["DRAFT", "FINALIZED", "SENT", "VOID"].includes(st)) {
                return res.status(400).json({ success: false, message: "Invalid invoice status" });
            }
            filter.status = st;
        }
        if (search) {
            const rx = { $regex: escapeRegex(search), $options: "i" };
            filter.$or = [
                { uniqueId: rx },
                { code: rx },
                { customerName: rx },
                { customerPhone: rx },
                { bookingNo: rx },
            ];
        }

        const [total, rows] = await Promise.all([
            Invoice.countDocuments(filter),
            Invoice.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
        ]);

        res.status(200).json({
            success: true,
            data: rows.map(mapInvoiceRow),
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

/** GET /admin/invoices — all invoices across leads */
const listAllInvoices = async (req, res, next) => {
    try {
        const {
            search,
            status,
            dateFrom,
            dateTo,
            travelFrom,
            travelTo,
            sort = "createdAt",
            order = "desc",
            page = 1,
            limit = 10,
        } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);
        const filter = { isDeleted: false };

        if (status) {
            const st = String(status).toUpperCase();
            if (!["DRAFT", "FINALIZED", "SENT", "VOID"].includes(st)) {
                return res.status(400).json({ success: false, message: "Invalid invoice status" });
            }
            filter.status = st;
        }

        if (dateFrom || dateTo) {
            filter.invoiceDate = {};
            if (dateFrom) filter.invoiceDate.$gte = new Date(`${dateFrom}T00:00:00.000Z`);
            if (dateTo) filter.invoiceDate.$lte = new Date(`${dateTo}T23:59:59.999Z`);
        }
        if (travelFrom || travelTo) {
            filter.travelDate = {};
            if (travelFrom) filter.travelDate.$gte = new Date(`${travelFrom}T00:00:00.000Z`);
            if (travelTo) filter.travelDate.$lte = new Date(`${travelTo}T23:59:59.999Z`);
        }

        if (search) {
            const rx = { $regex: escapeRegex(search), $options: "i" };
            const digits = String(search).replace(/\D/g, "").slice(0, 15);
            filter.$or = [
                { uniqueId: rx },
                { code: rx },
                { customerName: rx },
                { customerEmail: rx },
                { bookingNo: rx },
                { pickupAddress: rx },
                { dropAddress: rx },
                ...(digits ? [{ customerPhone: { $regex: escapeRegex(digits) } }] : [{ customerPhone: rx }]),
            ];
        }

        const sortField = ["createdAt", "invoiceDate", "grandTotal", "customerName", "status"].includes(
            String(sort)
        )
            ? String(sort)
            : "createdAt";
        const sortDir = String(order).toLowerCase() === "asc" ? 1 : -1;

        const [total, rows] = await Promise.all([
            Invoice.countDocuments(filter),
            Invoice.find(filter)
                .populate("lead", "code uniqueId name phone")
                .populate("booking", "code uniqueId")
                .sort({ [sortField]: sortDir })
                .skip(skip)
                .limit(limitNum),
        ]);

        res.status(200).json({
            success: true,
            data: rows.map(mapInvoiceRow),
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

/** GET /admin/leads/:code/invoices/:invoiceId */
const getInvoice = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        const invoice = await Invoice.findOne({
            _id: req.params.invoiceId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!invoice) {
            return res.status(404).json({ success: false, message: "Invoice not found" });
        }
        res.status(200).json({ success: true, data: toPublicInvoice(invoice) });
    } catch (error) {
        next(error);
    }
};

/** PATCH /admin/leads/:code/invoices/:invoiceId */
const updateInvoice = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        const invoice = await Invoice.findOne({
            _id: req.params.invoiceId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!invoice) {
            return res.status(404).json({ success: false, message: "Invoice not found" });
        }
        if (invoice.status === "VOID") {
            return res.status(400).json({ success: false, message: "Void invoice cannot be edited" });
        }

        const body = req.body || {};
        const totals = recalcTotals(body, invoice);
        Object.assign(invoice, totals);
        if (body.otherChargeItems != null) {
            invoice.otherChargeItems = totals.otherChargeItems;
            invoice.additionalCharges = totals.additionalCharges;
        }

        const fields = [
            "customerName",
            "customerPhone",
            "customerEmail",
            "customerAddress",
            "firmName",
            "customerGstin",
            "pickupAddress",
            "dropAddress",
            "vehicleType",
            "vehicleNumber",
            "driverName",
            "driverPhone",
            "travelType",
            "tollPlaza",
            "parkingFee",
            "notes",
            "terms",
            "bookingNo",
        ];
        for (const f of fields) {
            if (body[f] != null) invoice[f] = String(body[f]).trim();
        }
        if (body.journeyFare != null) invoice.journeyFare = Math.max(0, Number(body.journeyFare) || 0);
        if (body.nightCharges != null) {
            invoice.nightCharges = Math.max(0, Number(body.nightCharges) || 0);
        }
        if (body.totalDays != null) invoice.totalDays = Math.max(1, Number(body.totalDays) || 1);
        if (body.invoiceDate) invoice.invoiceDate = new Date(body.invoiceDate);
        if (body.dueDate) invoice.dueDate = new Date(body.dueDate);
        if (body.status && ["DRAFT", "FINALIZED", "SENT"].includes(String(body.status).toUpperCase())) {
            invoice.status = String(body.status).toUpperCase();
        }
        invoice.updatedBy = req.user?._id || null;
        await invoice.save();

        await logLeadActivity({
            leadId: lead._id,
            type: "INVOICE",
            title: "Invoice updated",
            message: invoice.uniqueId,
            meta: { invoiceId: invoice._id },
            userId: req.user?._id,
        });

        res.status(200).json({
            success: true,
            data: toPublicInvoice(invoice),
            message: "Invoice updated",
        });
    } catch (error) {
        next(error);
    }
};

/** DELETE /admin/leads/:code/invoices/:invoiceId — soft delete / void */
const deleteInvoice = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        const invoice = await Invoice.findOne({
            _id: req.params.invoiceId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!invoice) {
            return res.status(404).json({ success: false, message: "Invoice not found" });
        }

        invoice.isDeleted = true;
        invoice.status = "VOID";
        invoice.deletedAt = new Date();
        invoice.deletedBy = req.user?._id || null;
        await invoice.save();

        await logLeadActivity({
            leadId: lead._id,
            type: "INVOICE",
            title: "Invoice deleted",
            message: invoice.uniqueId,
            meta: { invoiceId: invoice._id },
            userId: req.user?._id,
        });

        res.status(200).json({ success: true, message: "Invoice deleted" });
    } catch (error) {
        next(error);
    }
};

/** POST /admin/leads/:code/invoices/:invoiceId/send */
const sendInvoice = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        const invoice = await Invoice.findOne({
            _id: req.params.invoiceId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!invoice) {
            return res.status(404).json({ success: false, message: "Invoice not found" });
        }

        await hydrateInvoiceAmounts(invoice, lead);

        const channels = Array.isArray(req.body?.channels)
            ? req.body.channels.map((c) => String(c).toUpperCase())
            : [];
        const allowed = ["WHATSAPP", "EMAIL", "SMS"];
        const selected = [...new Set(channels.filter((c) => allowed.includes(c)))];
        if (!selected.length) {
            return res.status(400).json({
                success: false,
                message: "Select at least one channel: WHATSAPP, EMAIL, SMS",
            });
        }

        const company = await getCompany();
        const defaults = buildInvoiceMessages({
            companyName: company?.name || "",
            companyPhone: company?.phone || "",
            companyEmail: company?.email || "",
            customerName: invoice.customerName,
            invoiceNo: invoice.uniqueId || invoice.code,
            bookingNo: invoice.bookingNo,
            travelDate: invoice.travelDate,
            travelEndDate: invoice.travelEndDate,
            pickupAddress: invoice.pickupAddress,
            dropAddress: invoice.dropAddress,
            grandTotal: invoice.grandTotal,
            amountPaid: invoice.amountPaid,
            amountDue: invoice.amountDue,
            vehicleNumber: invoice.vehicleNumber,
            driverName: invoice.driverName,
        });

        const results = [];
        let anySuccess = false;

        for (const channel of selected) {
            const comm = {
                invoice: invoice._id,
                lead: lead._id,
                channel,
                recipient: "",
                subject: "",
                message: "",
                status: "PENDING",
                providerMessageId: "",
                failureReason: "",
                shareUrl: "",
                initiatedBy: req.user?._id || null,
                sentAt: null,
            };

            if (channel === "EMAIL") {
                const to = String(
                    req.body.emailTo || invoice.customerEmail || lead.email || ""
                )
                    .trim()
                    .toLowerCase();
                comm.recipient = to;
                comm.subject =
                    String(req.body.emailSubject || "").trim() || defaults.emailSubject;
                comm.message =
                    String(req.body.emailMessage || "").trim() || defaults.email;
                if (!to) {
                    comm.status = "FAILED";
                    comm.failureReason = "Customer email is missing";
                } else {
                    try {
                        const smtp = await getSmtpConfig();
                        if (!smtp.configured) {
                            throw Object.assign(new Error("Email not configured"), {
                                code: "EMAIL_NOT_CONFIGURED",
                            });
                        }
                        const companyDoc = await getCompany();
                        const { buffer } = await buildInvoicePdf(invoice, companyDoc || {});
                        const info = await sendMailWithAttachment({
                            to,
                            subject: comm.subject,
                            text: comm.message,
                            attachments: [
                                {
                                    filename: `${invoice.uniqueId || "invoice"}.pdf`,
                                    content: buffer,
                                    contentType: "application/pdf",
                                },
                            ],
                        });
                        comm.status = "SENT";
                        comm.providerMessageId = info.messageId || "";
                        comm.sentAt = new Date();
                        anySuccess = true;
                    } catch (e) {
                        comm.status = "FAILED";
                        comm.failureReason =
                            e.code === "EMAIL_NOT_CONFIGURED"
                                ? e.message
                                : e.message || "Email send failed";
                    }
                }
            } else if (channel === "WHATSAPP") {
                const phone = String(
                    req.body.whatsappTo || invoice.customerPhone || lead.phone || ""
                )
                    .replace(/\D/g, "")
                    .slice(-10);
                comm.recipient = phone;
                const msg =
                    String(req.body.whatsappMessage || "").trim() || defaults.whatsapp;
                comm.message = msg;
                if (!phone || phone.length !== 10) {
                    comm.status = "FAILED";
                    comm.failureReason = "Valid 10-digit mobile required for WhatsApp";
                } else {
                    const shareUrl = `https://wa.me/91${phone}?text=${encodeURIComponent(msg)}`;
                    comm.shareUrl = shareUrl;
                    comm.status = "SENT";
                    comm.providerMessageId = "manual_wa_link";
                    comm.sentAt = new Date();
                    anySuccess = true;
                }
            } else if (channel === "SMS") {
                const phone = String(
                    req.body.smsTo || invoice.customerPhone || lead.phone || ""
                )
                    .replace(/\D/g, "")
                    .slice(-10);
                comm.recipient = phone;
                const msg = String(req.body.smsMessage || "").trim() || defaults.sms;
                comm.message = msg;
                if (!phone || phone.length !== 10) {
                    comm.status = "FAILED";
                    comm.failureReason = "Valid 10-digit mobile required for SMS";
                } else {
                    const shareUrl = `sms:+91${phone}?body=${encodeURIComponent(msg)}`;
                    comm.shareUrl = shareUrl;
                    if (!process.env.SMS_API_KEY && !process.env.SMS_PROVIDER_URL) {
                        comm.status = "SENT";
                        comm.providerMessageId = "manual_sms_link";
                        comm.failureReason =
                            "SMS gateway not configured — use share link";
                        comm.sentAt = new Date();
                        anySuccess = true;
                    } else {
                        comm.status = "SENT";
                        comm.providerMessageId = "manual_sms_link";
                        comm.failureReason =
                            "SMS adapter not connected — use share link";
                        comm.sentAt = new Date();
                        anySuccess = true;
                    }
                }
            }

            const saved = await InvoiceCommunication.create(comm);
            results.push({
                ...saved.toObject(),
                id: String(saved._id),
            });
        }

        if (anySuccess) {
            if (invoice.status === "DRAFT" || invoice.status === "FINALIZED") {
                invoice.status = "SENT";
            }
            invoice.lastSentAt = new Date();
            invoice.lastSentChannels = selected;
            await invoice.save();
        }

        await logLeadActivity({
            leadId: lead._id,
            type: "INVOICE",
            title: "Invoice send attempted",
            message: selected.join(", "),
            meta: { invoiceId: invoice._id, results: results.map((r) => r.status) },
            userId: req.user?._id,
        });

        res.status(200).json({
            success: true,
            data: {
                invoice: toPublicInvoice(invoice),
                communications: results,
                defaults,
            },
            message: anySuccess ? "Invoice sent on selected channels" : "Send failed",
        });
    } catch (error) {
        next(error);
    }
};

/** Repair zeroed fare fields / missing travel end from booking before PDF */
const hydrateInvoiceAmounts = async (invoice, lead) => {
    const needsAmounts =
        !(Number(invoice.journeyFare) > 0) ||
        !(Number(invoice.grandTotal) > 0) ||
        !(Number(invoice.amountPaid) > 0);
    const needsEnd = !invoice.travelEndDate;

    if ((!needsAmounts && !needsEnd) || !invoice.booking) {
        if (needsEnd && lead?.travelEndDate) {
            invoice.travelEndDate = lead.travelEndDate;
            invoice.totalDays = calcTotalDays(
                invoice.travelDate,
                lead.travelEndDate,
                invoice.totalDays || 1
            );
            await invoice.save();
        }
        if (
            (!invoice.otherChargeItems || !invoice.otherChargeItems.length) &&
            Number(invoice.additionalCharges) > 0 &&
            lead
        ) {
            const fromLead = pickOtherChargeItems(lead);
            invoice.otherChargeItems = fromLead.length
                ? fromLead
                : [{ name: "Other", amount: round2(invoice.additionalCharges) }];
            await invoice.save();
        }
        return invoice;
    }

    const booking = await Booking.findById(invoice.booking);
    if (!booking) return invoice;

    const payload = await buildAutoInvoicePayload(lead, booking, null);
    let dirty = false;

    if (!invoice.travelEndDate && (booking.travelEndDate || lead?.travelEndDate || payload.travelEndDate)) {
        invoice.travelEndDate =
            booking.travelEndDate || lead?.travelEndDate || payload.travelEndDate;
        invoice.totalDays = calcTotalDays(
            invoice.travelDate || booking.travelDate,
            invoice.travelEndDate,
            invoice.totalDays || booking.totalDays || 1
        );
        dirty = true;
    }

    const fillIfEmpty = (field) => {
        if (!(Number(invoice[field]) > 0) && Number(payload[field]) > 0) {
            invoice[field] = payload[field];
            dirty = true;
        }
    };

    [
        "journeyFare",
        "subtotal",
        "gstPercent",
        "gstAmount",
        "discount",
        "additionalCharges",
        "grandTotal",
        "amountPaid",
        "amountDue",
        "nightCharges",
    ].forEach(fillIfEmpty);

    if ((!invoice.lineItems || !invoice.lineItems.length) && payload.lineItems?.length) {
        invoice.lineItems = payload.lineItems;
        dirty = true;
    }
    if (
        (!invoice.paymentSnapshot || !invoice.paymentSnapshot.length) &&
        payload.paymentSnapshot?.length
    ) {
        invoice.paymentSnapshot = payload.paymentSnapshot;
        dirty = true;
    }
    if (!(String(invoice.tollPlaza || "").trim()) || String(invoice.tollPlaza).toLowerCase() === "inclusive") {
        if (payload.tollPlaza && String(payload.tollPlaza).toLowerCase() !== "inclusive") {
            invoice.tollPlaza = payload.tollPlaza;
            dirty = true;
        } else if (!(String(invoice.tollPlaza || "").trim())) {
            invoice.tollPlaza = payload.tollPlaza || "Inclusive";
            dirty = true;
        }
    }
    if (!(String(invoice.parkingFee || "").trim()) && payload.parkingFee) {
        invoice.parkingFee = payload.parkingFee;
        dirty = true;
    }
    if (
        (!invoice.otherChargeItems || !invoice.otherChargeItems.length) &&
        payload.otherChargeItems?.length
    ) {
        invoice.otherChargeItems = payload.otherChargeItems;
        dirty = true;
    }

    if (dirty) {
        invoice.amountDue = Math.max(
            0,
            round2((Number(invoice.grandTotal) || 0) - (Number(invoice.amountPaid) || 0))
        );
        await invoice.save();
    }
    return invoice;
};

/** GET /admin/leads/:code/invoices/:invoiceId/pdf — stream Trueway-style PDF */
const downloadInvoicePdf = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        let invoice = await Invoice.findOne({
            _id: req.params.invoiceId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!invoice) {
            return res.status(404).json({ success: false, message: "Invoice not found" });
        }

        invoice = await hydrateInvoiceAmounts(invoice, lead);

        const company = await getCompany();
        const { buffer } = await buildInvoicePdf(invoice, company || {});
        const filename = `${invoice.uniqueId || "invoice"}.pdf`;

        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
        res.setHeader("Content-Length", buffer.length);
        return res.send(buffer);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    createInvoice,
    listInvoices,
    listAllInvoices,
    getInvoice,
    updateInvoice,
    deleteInvoice,
    sendInvoice,
    downloadInvoicePdf,
};
