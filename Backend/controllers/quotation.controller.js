const fs = require("fs");
const path = require("path");
const os = require("os");
const Lead = require("../models/Lead");
const Quotation = require("../models/Quotation");
const QuotationCommunication = require("../models/QuotationCommunication");
const Company = require("../models/Company");
const CarCategory = require("../models/CarCategory");
const { allocateUniqueId } = require("../utils/idSeries");
const {
    changeLeadStatus,
    logLeadActivity,
    calcQuotationTotals,
} = require("../utils/leadWorkflow");
const { buildQuotationPdf } = require("../utils/quotationPdf");
const { buildQuotationMessages } = require("../utils/quotationMessages");
const { calcTotalDays, resolveTravelEndDate } = require("../utils/travelDates");
const {
    applyOtherChargesFromBody,
    pickOtherChargeItems,
    sumOtherChargeItems,
} = require("../utils/otherCharges");
const { sendMailWithAttachment, getSmtpConfig } = require("../utils/mailer");
const { uploadFile, isCloudinaryConfigured } = require("../config/cloudinary");
const { notifyAdmins } = require("../services/notification.service");

const findLeadByCode = async (code) => {
    const ref = String(code || "").trim();
    if (!ref || !ref.startsWith("led_")) return null;
    return Lead.findOne({ code: ref });
};

const syncLeadExtrasFromQuote = async (lead, quote) => {
    if (!lead || !quote) return;
    if (quote.tollCharges != null) lead.tollCharges = Number(quote.tollCharges) || 0;
    if (quote.parkingCharges != null) lead.parkingCharges = Number(quote.parkingCharges) || 0;
    lead.otherCharges = Number(quote.otherCharges) || 0;
    lead.otherChargeItems = pickOtherChargeItems(quote);
    await lead.save();
};

const getCompany = async () => {
    let company = await Company.findOne({ key: "default" });
    if (!company) company = await Company.create({ key: "default" });
    return company;
};

const toPublic = (doc) => {
    if (!doc) return null;
    const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
    delete obj.__v;
    obj.id = String(obj._id);
    if (obj.travelDate) obj.travelDate = new Date(obj.travelDate).toISOString().slice(0, 10);
    if (obj.travelEndDate) {
        obj.travelEndDate = new Date(obj.travelEndDate).toISOString().slice(0, 10);
    } else obj.travelEndDate = "";
    if (obj.validUntil) obj.validUntil = new Date(obj.validUntil).toISOString().slice(0, 10);
    else obj.validUntil = "";
    if (obj.tripType && typeof obj.tripType === "object") {
        obj.tripType = {
            id: String(obj.tripType._id || ""),
            name: obj.tripType.name || "",
        };
    }
    if (obj.vehicleCategory && typeof obj.vehicleCategory === "object") {
        obj.vehicleCategory = {
            id: String(obj.vehicleCategory._id || ""),
            name: obj.vehicleCategory.name || "",
        };
    }
    obj.otherChargeItems = pickOtherChargeItems(obj);
    return obj;
};

const prefillFromLead = async (lead) => {
    await lead.populate([
        { path: "tripType", select: "name" },
        { path: "vehicleCategory", select: "name" },
    ]);
    const travelType = lead.tripType?.name || "";
    const vehicleType = lead.vehicleCategory?.name || "";
    return {
        customerName: lead.name,
        customerPhone: lead.phone,
        customerEmail: lead.email || "",
        travelDate: lead.travelDate,
        travelEndDate: lead.travelEndDate || null,
        pickupTime: lead.travelTime || "",
        pickupAddress: lead.pickupLocation,
        dropAddress: lead.dropLocation,
        travelSchedule: `${lead.pickupLocation} to ${lead.dropLocation}`,
        travelType,
        tripType: lead.tripType?._id || lead.tripType || null,
        vehicleType,
        vehicleCategory: lead.vehicleCategory?._id || lead.vehicleCategory || null,
        totalDays: lead.totalDays || 1,
        specialNotes: lead.remark || "",
    };
};

const parseQuotationBody = async (body, lead, { partial = false, existing = null } = {}) => {
    const base = existing
        ? {}
        : await prefillFromLead(lead);
    const out = { ...base };

    const str = (key, field = key) => {
        if (!partial || body[key] != null) out[field] = String(body[key] ?? out[field] ?? "").trim();
    };

    str("customerName");
    if (!partial || body.customerPhone != null) {
        out.customerPhone = String(body.customerPhone || out.customerPhone || "")
            .replace(/\D/g, "")
            .slice(0, 10);
    }
    str("customerEmail");
    str("pickupTime");
    str("pickupAddress");
    str("dropAddress");
    str("travelSchedule");
    str("travelType");
    str("vehicleType");
    str("specialNotes");
    str("validityNotes");

    if (!partial || body.travelDate != null) {
        const d = new Date(body.travelDate || out.travelDate);
        if (Number.isNaN(d.getTime())) {
            const err = new Error("Valid travel date is required");
            err.status = 400;
            throw err;
        }
        out.travelDate = d;
    }
    // Only override when client explicitly sends travelEndDate — otherwise keep lead prefill
    if (Object.prototype.hasOwnProperty.call(body, "travelEndDate")) {
        out.travelEndDate = body.travelEndDate ? new Date(body.travelEndDate) : null;
    }
    if (!partial || body.validUntil != null) {
        out.validUntil = body.validUntil ? new Date(body.validUntil) : null;
    }
    {
        const start = out.travelDate || existing?.travelDate || null;
        const end =
            Object.prototype.hasOwnProperty.call(out, "travelEndDate")
                ? out.travelEndDate
                : existing?.travelEndDate || null;
        const fallback =
            body.totalDays != null
                ? Number(body.totalDays)
                : existing?.totalDays || out.totalDays || 1;
        out.totalDays = calcTotalDays(start, end, fallback);
    }
    if (!partial || body.vehicleCategory != null) {
        const ref = body.vehicleCategory;
        if (ref) {
            out.vehicleCategory = ref;
            const cat = await CarCategory.findById(ref).select("name");
            if (cat) out.vehicleType = cat.name;
        }
    }

    if (!out.customerName || !out.customerPhone || !out.pickupAddress || !out.dropAddress) {
        const err = new Error("Customer name, phone, pickup and drop are required");
        err.status = 400;
        throw err;
    }

    const moneyField = (key) => {
        if (body[key] != null && body[key] !== "") {
            return Math.max(0, Number(body[key]) || 0);
        }
        if (existing && existing[key] != null) {
            return Math.max(0, Number(existing[key]) || 0);
        }
        // New quotation: pull extras from lead so auto-quote keeps toll/parking/other
        if (!partial && !existing && lead && lead[key] != null) {
            return Math.max(0, Number(lead[key]) || 0);
        }
        return 0;
    };

    const hasBreakdownInput =
        body.tollCharges != null ||
        body.parkingCharges != null ||
        body.otherCharges != null ||
        body.otherChargeItems != null ||
        (!partial &&
            !existing &&
            ((Number(lead?.tollCharges) || 0) > 0 ||
                (Number(lead?.parkingCharges) || 0) > 0 ||
                (Number(lead?.otherCharges) || 0) > 0 ||
                (Array.isArray(lead?.otherChargeItems) && lead.otherChargeItems.length > 0)));

    const otherItems = pickOtherChargeItems(
        body.otherChargeItems != null ? { otherChargeItems: body.otherChargeItems } : null,
        body.otherCharges != null ? { otherCharges: body.otherCharges } : null,
        existing,
        !existing ? lead : null
    );
    const otherFromItems = sumOtherChargeItems(otherItems);
    const otherChargesValue =
        body.otherChargeItems != null || otherItems.length
            ? otherFromItems
            : hasBreakdownInput
              ? moneyField("otherCharges")
              : existing?.otherCharges ?? 0;

    const totals = calcQuotationTotals({
        baseFare: body.baseFare != null ? body.baseFare : existing?.baseFare ?? 0,
        gstPercent: body.gstPercent != null ? body.gstPercent : existing?.gstPercent ?? 0,
        discount: body.discount != null ? body.discount : existing?.discount ?? 0,
        tollCharges: hasBreakdownInput ? moneyField("tollCharges") : existing?.tollCharges ?? 0,
        parkingCharges: hasBreakdownInput
            ? moneyField("parkingCharges")
            : existing?.parkingCharges ?? 0,
        otherCharges: otherChargesValue,
        additionalCharges:
            body.additionalCharges != null
                ? body.additionalCharges
                : existing?.additionalCharges ?? 0,
    });

    if (!partial && body.baseFare == null && existing?.baseFare == null) {
        const err = new Error("Base trip fare is required");
        err.status = 400;
        throw err;
    }
    if (
        !partial ||
        body.baseFare != null ||
        body.gstPercent != null ||
        body.discount != null ||
        body.additionalCharges != null ||
        body.tollCharges != null ||
        body.parkingCharges != null ||
        body.otherCharges != null ||
        body.otherChargeItems != null
    ) {
        Object.assign(out, totals);
        out.otherChargeItems = otherItems;
        out.otherCharges = totals.otherCharges;
    }

    return out;
};

const escapeRegex = (str) => String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePagination = (page, limit) => {
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const skip = (pageNum - 1) * limitNum;
    return { pageNum, limitNum, skip };
};

const QUOTATION_STATUS_SET = [
    "DRAFT",
    "SENT",
    "VIEWED",
    "ACCEPTED",
    "REJECTED",
    "EXPIRED",
    "CANCELLED",
];

const mapQuotationRow = (doc) => {
    const o = toPublic(doc);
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
    if (o.quotationDate) {
        o.quotationDate = new Date(o.quotationDate).toISOString().slice(0, 10);
    }
    return o;
};

/** GET /admin/leads/:code/quotations — filters + pagination */
const listQuotations = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const { search, status, page = 1, limit = 50 } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);
        const filter = { lead: lead._id, isDeleted: false };

        if (status) {
            const st = String(status).toUpperCase();
            if (!QUOTATION_STATUS_SET.includes(st)) {
                return res.status(400).json({ success: false, message: "Invalid quotation status" });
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
                { pickupAddress: rx },
                { dropAddress: rx },
            ];
        }

        const [total, rows] = await Promise.all([
            Quotation.countDocuments(filter),
            Quotation.find(filter)
                .populate("tripType", "name")
                .populate("vehicleCategory", "name")
                .sort({ revisionNumber: -1, createdAt: -1 })
                .skip(skip)
                .limit(limitNum),
        ]);

        res.status(200).json({
            success: true,
            data: rows.map(mapQuotationRow),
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

/** GET /admin/quotations — all quotations across leads */
const listAllQuotations = async (req, res, next) => {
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
            if (!QUOTATION_STATUS_SET.includes(st)) {
                return res.status(400).json({ success: false, message: "Invalid quotation status" });
            }
            filter.status = st;
        }

        if (dateFrom || dateTo) {
            filter.quotationDate = {};
            if (dateFrom) filter.quotationDate.$gte = new Date(`${dateFrom}T00:00:00.000Z`);
            if (dateTo) filter.quotationDate.$lte = new Date(`${dateTo}T23:59:59.999Z`);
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
                { pickupAddress: rx },
                { dropAddress: rx },
                { vehicleType: rx },
                ...(digits ? [{ customerPhone: { $regex: escapeRegex(digits) } }] : [{ customerPhone: rx }]),
            ];
        }

        const sortField = [
            "createdAt",
            "quotationDate",
            "grandTotal",
            "customerName",
            "status",
            "travelDate",
        ].includes(String(sort))
            ? String(sort)
            : "createdAt";
        const sortDir = String(order).toLowerCase() === "asc" ? 1 : -1;

        const [total, rows] = await Promise.all([
            Quotation.countDocuments(filter),
            Quotation.find(filter)
                .populate("lead", "code uniqueId name phone status")
                .populate("tripType", "name")
                .populate("vehicleCategory", "name")
                .sort({ [sortField]: sortDir })
                .skip(skip)
                .limit(limitNum),
        ]);

        res.status(200).json({
            success: true,
            data: rows.map(mapQuotationRow),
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

const getQuotation = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const doc = await Quotation.findOne({
            _id: req.params.quotationId,
            lead: lead._id,
            isDeleted: false,
        })
            .populate("tripType", "name")
            .populate("vehicleCategory", "name");

        if (!doc) return res.status(404).json({ success: false, message: "Quotation not found" });
        res.status(200).json({ success: true, data: toPublic(doc) });
    } catch (error) {
        next(error);
    }
};

const createQuotation = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        if (!["NEW", "FOLLOW_UP", "QUOTATION_SENT", "QUOTATION_ACCEPTED"].includes(lead.status)) {
            return res.status(400).json({
                success: false,
                message:
                    "Quotation can be created from NEW / FOLLOW_UP / QUOTATION_SENT / QUOTATION_ACCEPTED",
            });
        }

        const payload = await parseQuotationBody(req.body || {}, lead, { partial: false });
        const last = await Quotation.findOne({ lead: lead._id, isDeleted: false })
            .sort({ revisionNumber: -1 })
            .select("revisionNumber");
        const revisionNumber = (last?.revisionNumber || 0) + 1;

        let doc = null;
        let uniqueId = "";
        for (let attempt = 0; attempt < 5; attempt += 1) {
            try {
                uniqueId = await allocateUniqueId("quotation");
                doc = await Quotation.create({
                    ...payload,
                    lead: lead._id,
                    uniqueId,
                    revisionNumber,
                    status: "DRAFT",
                    quotationDate: new Date(),
                    createdBy: req.user?._id || null,
                    updatedBy: req.user?._id || null,
                });
                break;
            } catch (e) {
                if (e?.code !== 11000) throw e;
            }
        }
        if (!doc) {
            return res.status(409).json({
                success: false,
                message: "Quotation ID already exists — please try again",
            });
        }

        await syncLeadExtrasFromQuote(lead, doc);

        await logLeadActivity({
            leadId: lead._id,
            type: "QUOTATION",
            title: "Quotation draft created",
            message: `${uniqueId} (rev ${revisionNumber})`,
            meta: { quotationId: doc._id, uniqueId },
            userId: req.user?._id,
        });

        // Creating quotation must NOT change lead status
        res.status(201).json({
            success: true,
            data: toPublic(doc),
            message: "Quotation draft created",
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        if (error?.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Quotation ID already exists — please try again",
            });
        }
        next(error);
    }
};

const updateQuotationDraft = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const doc = await Quotation.findOne({
            _id: req.params.quotationId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!doc) return res.status(404).json({ success: false, message: "Quotation not found" });
        if (doc.status !== "DRAFT") {
            return res.status(400).json({
                success: false,
                message: "Only DRAFT quotations can be edited. Duplicate to create a revision.",
            });
        }

        const payload = await parseQuotationBody(req.body || {}, lead, {
            partial: true,
            existing: doc,
        });
        Object.assign(doc, payload, { updatedBy: req.user?._id || null });
        // Clear cached PDF when draft changes
        doc.pdf = {};
        await doc.save();
        await syncLeadExtrasFromQuote(lead, doc);

        res.status(200).json({ success: true, data: toPublic(doc), message: "Quotation updated" });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

const deleteQuotationDraft = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const doc = await Quotation.findOne({
            _id: req.params.quotationId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!doc) return res.status(404).json({ success: false, message: "Quotation not found" });
        if (doc.status !== "DRAFT") {
            return res.status(400).json({
                success: false,
                message: "Only DRAFT quotations can be deleted",
            });
        }

        doc.isDeleted = true;
        doc.deletedAt = new Date();
        await doc.save();

        res.status(200).json({ success: true, message: "Draft quotation deleted" });
    } catch (error) {
        next(error);
    }
};

const duplicateQuotation = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const src = await Quotation.findOne({
            _id: req.params.quotationId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!src) return res.status(404).json({ success: false, message: "Quotation not found" });

        const last = await Quotation.findOne({ lead: lead._id, isDeleted: false })
            .sort({ revisionNumber: -1 })
            .select("revisionNumber");
        const revisionNumber = (last?.revisionNumber || 0) + 1;
        const uniqueId = await allocateUniqueId("quotation");

        const doc = await Quotation.create({
            lead: lead._id,
            uniqueId,
            revisionNumber,
            parentQuotation: src._id,
            status: "DRAFT",
            quotationDate: new Date(),
            validUntil: src.validUntil,
            validityNotes: src.validityNotes,
            customerName: src.customerName,
            customerPhone: src.customerPhone,
            customerEmail: src.customerEmail,
            travelDate: src.travelDate,
            travelEndDate: src.travelEndDate,
            pickupTime: src.pickupTime,
            pickupAddress: src.pickupAddress,
            dropAddress: src.dropAddress,
            travelSchedule: src.travelSchedule,
            travelType: src.travelType,
            tripType: src.tripType,
            vehicleType: src.vehicleType,
            vehicleCategory: src.vehicleCategory,
            totalDays: src.totalDays,
            specialNotes: src.specialNotes,
            baseFare: src.baseFare,
            gstPercent: src.gstPercent,
            gstAmount: src.gstAmount,
            discount: src.discount,
            tollCharges: src.tollCharges || 0,
            parkingCharges: src.parkingCharges || 0,
            otherCharges: src.otherCharges || 0,
            otherChargeItems: pickOtherChargeItems(src),
            additionalCharges: src.additionalCharges,
            grandTotal: src.grandTotal,
            createdBy: req.user?._id || null,
            updatedBy: req.user?._id || null,
        });

        await logLeadActivity({
            leadId: lead._id,
            type: "QUOTATION",
            title: "Quotation revision created",
            message: `${uniqueId} from ${src.uniqueId}`,
            meta: { quotationId: doc._id, parent: src._id },
            userId: req.user?._id,
        });

        res.status(201).json({
            success: true,
            data: toPublic(doc),
            message: "Quotation revision created",
        });
    } catch (error) {
        next(error);
    }
};

const quotationCloudUrl = (quotation) => {
    const cloud = quotation?.pdf?.cloudUrl || "";
    const url = quotation?.pdf?.url || "";
    if (String(cloud).startsWith("http")) return cloud;
    if (String(url).startsWith("http")) return url;
    return "";
};

/**
 * Build PDF if missing and store on Cloudinary only (no public /uploads).
 */
const ensurePdf = async (quotation, { force = false } = {}) => {
    // Backfill end date for older multiday quotes that only stored totalDays
    if (!quotation.travelEndDate && Number(quotation.totalDays || 1) > 1 && quotation.travelDate) {
        const derived = resolveTravelEndDate(
            quotation.travelDate,
            null,
            quotation.totalDays
        );
        if (derived) {
            quotation.travelEndDate = derived;
            await quotation.save();
        }
    }

    if (!force && quotationCloudUrl(quotation)) {
        // Normalize: prefer https URL as primary url
        const remote = quotationCloudUrl(quotation);
        if (quotation.pdf?.url !== remote || !quotation.pdf?.cloudUrl) {
            quotation.pdf = {
                ...(quotation.pdf?.toObject?.() || quotation.pdf || {}),
                url: remote,
                cloudUrl: remote,
            };
            await quotation.save();
        }
        return quotation;
    }

    // Cloudinary optional for send: getQuotationPdfBuffer rebuilds PDF in memory for email attach.
    // Without Cloudinary we skip remote store so EMAIL/WA send still works.
    if (!isCloudinaryConfigured()) {
        return quotation;
    }

    const company = await getCompany();
    const { buffer, companySnapshot } = await buildQuotationPdf(quotation, company);
    const filename = `${quotation.uniqueId || quotation._id}.pdf`;
    const tmp = path.join(os.tmpdir(), `quote-${quotation._id}-${Date.now()}.pdf`);
    fs.writeFileSync(tmp, buffer);
    try {
        const uploaded = await uploadFile(tmp, {
            folder: "taxi/quotations",
            mimeType: "application/pdf",
            publicId: `taxi/quotations/${quotation.uniqueId || quotation._id}`,
        });
        quotation.pdf = {
            url: uploaded.url,
            cloudUrl: uploaded.url,
            publicId: uploaded.publicId,
            resourceType: uploaded.resourceType,
            originalName: filename,
            mimeType: "application/pdf",
            size: buffer.length,
            uploadedAt: new Date(),
        };
    } finally {
        try {
            fs.unlinkSync(tmp);
        } catch {
            /* ignore */
        }
    }

    quotation.companySnapshot = companySnapshot;
    await quotation.save();
    return quotation;
};

/** Return PDF buffer for download / email attach (Cloudinary or rebuild). */
const getQuotationPdfBuffer = async (quotation) => {
    const company = await getCompany();
    const { buffer } = await buildQuotationPdf(quotation, company);
    return buffer;
};

const generatePdf = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        let doc = await Quotation.findOne({
            _id: req.params.quotationId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!doc) return res.status(404).json({ success: false, message: "Quotation not found" });

        const force = String(req.query.force || "") === "1";
        if (force) {
            doc.pdf = {};
            await doc.save();
        }

        doc = await ensurePdf(doc, { force });
        const publicUrl = quotationCloudUrl(doc);
        res.status(200).json({
            success: true,
            data: {
                url: publicUrl,
                cloudUrl: publicUrl,
                quotation: toPublic(doc),
            },
            message: "PDF ready",
        });
    } catch (error) {
        next(error);
    }
};

const downloadPdf = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        let doc = await Quotation.findOne({
            _id: req.params.quotationId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!doc) return res.status(404).json({ success: false, message: "Quotation not found" });

        doc = await ensurePdf(doc, { force: false });
        const buffer = await getQuotationPdfBuffer(doc);
        const filename = doc.pdf?.originalName || `${doc.uniqueId || "quotation"}.pdf`;
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        return res.send(buffer);
    } catch (error) {
        next(error);
    }
};

const acceptQuotation = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const doc = await Quotation.findOne({
            _id: req.params.quotationId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!doc) return res.status(404).json({ success: false, message: "Quotation not found" });
        if (!["SENT", "VIEWED", "DRAFT", "ACCEPTED"].includes(doc.status)) {
            return res.status(400).json({
                success: false,
                message: `Cannot accept quotation in status ${doc.status}`,
            });
        }

        await Quotation.updateMany(
            { lead: lead._id, _id: { $ne: doc._id } },
            { $set: { isActiveAccepted: false } }
        );

        doc.status = "ACCEPTED";
        doc.acceptedAt = new Date();
        doc.isActiveAccepted = true;
        await doc.save();

        lead.customerApproved = true;
        lead.customerApprovedAt = new Date();
        lead.customerApprovedBy = req.user?._id || null;
        lead.acceptedQuotation = doc._id;
        lead.tollCharges = Number(doc.tollCharges) || 0;
        lead.parkingCharges = Number(doc.parkingCharges) || 0;
        lead.otherCharges = Number(doc.otherCharges) || 0;
        lead.otherChargeItems = pickOtherChargeItems(doc);

        const prevStatus = lead.status;
        if (prevStatus !== "QUOTATION_ACCEPTED" && prevStatus !== "UNASSIGNED") {
            await changeLeadStatus(lead, "QUOTATION_ACCEPTED", {
                userId: req.user?._id,
                actor: req.user,
                viaAccept: true,
                reason: "Quotation accepted",
                meta: { quotationId: doc._id },
            });
        } else {
            await lead.save();
        }

        await logLeadActivity({
            leadId: lead._id,
            type: "QUOTATION",
            title: "Quotation accepted (customer approved)",
            message: `${doc.uniqueId} — status: ${prevStatus} → ${lead.status}`,
            previousStatus: prevStatus,
            newStatus: lead.status,
            meta: { quotationId: doc._id },
            userId: req.user?._id,
        });

        res.status(200).json({
            success: true,
            data: {
                quotation: toPublic(doc),
                customerApproved: true,
                leadStatus: lead.status,
            },
            message: "Quotation accepted",
        });
    } catch (error) {
        next(error);
    }
};

const rejectQuotation = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const doc = await Quotation.findOne({
            _id: req.params.quotationId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!doc) return res.status(404).json({ success: false, message: "Quotation not found" });

        doc.status = "REJECTED";
        doc.rejectedAt = new Date();
        doc.isActiveAccepted = false;
        await doc.save();

        if (String(lead.acceptedQuotation) === String(doc._id)) {
            lead.acceptedQuotation = null;
            lead.customerApproved = false;
            await lead.save();
        }

        await logLeadActivity({
            leadId: lead._id,
            type: "QUOTATION",
            title: "Quotation rejected",
            message: doc.uniqueId,
            reason: String(req.body?.reason || ""),
            meta: { quotationId: doc._id },
            userId: req.user?._id,
        });

        res.status(200).json({ success: true, data: toPublic(doc), message: "Quotation rejected" });
    } catch (error) {
        next(error);
    }
};

const sendQuotation = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        let doc = await Quotation.findOne({
            _id: req.params.quotationId,
            lead: lead._id,
            isDeleted: false,
        });
        if (!doc) return res.status(404).json({ success: false, message: "Quotation not found" });

        const markAsSent =
            req.body?.markAsSent === true ||
            req.body?.skipDelivery === true ||
            String(req.body?.markAsSent || "").toLowerCase() === "true" ||
            String(req.body?.skipDelivery || "").toLowerCase() === "true";

        // Lead-create shortcut: no EMAIL / WhatsApp / SMS — still QUOTATION_SENT + list
        if (markAsSent) {
            try {
                doc = await ensurePdf(doc);
            } catch {
                /* PDF optional when only marking sent */
            }
            if (doc.status === "DRAFT" || doc.status === "EXPIRED") {
                doc.status = "SENT";
            }
            doc.sentAt = doc.sentAt || new Date();
            await doc.save();

            if (lead.status === "FOLLOW_UP" || lead.status === "NEW") {
                try {
                    await changeLeadStatus(lead, "QUOTATION_SENT", {
                        userId: req.user?._id,
                        viaSend: true,
                        reason: "Quotation marked as sent (delivery skipped)",
                        meta: { quotationId: doc._id, skipDelivery: true },
                    });
                } catch (statusErr) {
                    console.warn("[sendQuotation] markAsSent status skipped:", statusErr.message);
                }
            }

            const marked = await QuotationCommunication.create({
                quotation: doc._id,
                lead: lead._id,
                channel: "EMAIL",
                recipient: String(doc.customerEmail || lead.email || "").trim(),
                subject: "Marked as sent",
                message: "Delivery skipped — quotation marked SENT without email/WhatsApp/SMS",
                status: "SENT",
                providerMessageId: "skip_delivery",
                failureReason: "",
                shareUrl: quotationCloudUrl(doc) || "",
                initiatedBy: req.user?._id || null,
                sentAt: new Date(),
            });

            await logLeadActivity({
                leadId: lead._id,
                type: "COMMUNICATION",
                title: "Quotation marked as sent",
                message: "Email / WhatsApp / SMS delivery skipped",
                meta: { quotationId: doc._id, skipDelivery: true },
                userId: req.user?._id,
            });

            return res.status(200).json({
                success: true,
                data: {
                    quotation: toPublic(doc),
                    communications: [
                        {
                            id: String(marked._id),
                            channel: marked.channel,
                            recipient: marked.recipient,
                            status: marked.status,
                            failureReason: marked.failureReason,
                            shareUrl: marked.shareUrl,
                            providerMessageId: marked.providerMessageId,
                            sentAt: marked.sentAt,
                        },
                    ],
                    leadStatus: lead.status,
                    anySuccess: true,
                    skippedDelivery: true,
                },
                message: "Quotation marked as sent (delivery skipped)",
            });
        }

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

        doc = await ensurePdf(doc);
        const absPdf = quotationCloudUrl(doc);

        const company = await getCompany();
        const defaults = buildQuotationMessages({
            companyName: company?.name || "",
            companyPhone: company?.phone || "",
            companyEmail: company?.email || "",
            customerName: doc.customerName,
            quotationNo: doc.uniqueId || doc.code,
            travelDate: doc.travelDate,
            travelEndDate: resolveTravelEndDate(
                doc.travelDate,
                doc.travelEndDate,
                doc.totalDays
            ),
            pickupAddress: doc.pickupAddress,
            dropAddress: doc.dropAddress,
            vehicleType: doc.vehicleType,
            travelType: doc.travelType,
            grandTotal: doc.grandTotal,
            pdfLink: absPdf,
        });

        const results = [];
        let anySuccess = false;

        for (const channel of selected) {
            const comm = {
                quotation: doc._id,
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
                const to = String(req.body.emailTo || doc.customerEmail || lead.email || "")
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

                        // Attach PDF buffer (Cloudinary-backed meta; never depend on public /uploads)
                        doc = await ensurePdf(doc, { force: false });
                        const pdfBuffer = await getQuotationPdfBuffer(doc);
                        const attachments = [
                            {
                                filename: `${doc.uniqueId || "quotation"}.pdf`,
                                content: pdfBuffer,
                                contentType: "application/pdf",
                            },
                        ];

                        const info = await sendMailWithAttachment({
                            to,
                            subject: comm.subject,
                            text: comm.message,
                            attachments,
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
                const phone = String(req.body.whatsappTo || doc.customerPhone || lead.phone || "")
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
                    // No WhatsApp Business API configured — provide manual wa.me share
                    const shareUrl = `https://wa.me/91${phone}?text=${encodeURIComponent(msg)}`;
                    comm.shareUrl = shareUrl;
                    comm.status = "SENT";
                    comm.providerMessageId = "manual_wa_link";
                    comm.sentAt = new Date();
                    anySuccess = true;
                }
            } else if (channel === "SMS") {
                const phone = String(req.body.smsTo || doc.customerPhone || lead.phone || "")
                    .replace(/\D/g, "")
                    .slice(-10);
                comm.recipient = phone;
                const msg =
                    String(req.body.smsMessage || "").trim() || defaults.sms;
                comm.message = msg;

                if (!phone || phone.length !== 10) {
                    comm.status = "FAILED";
                    comm.failureReason = "Valid 10-digit mobile required for SMS";
                } else if (!process.env.SMS_API_KEY && !process.env.SMS_PROVIDER_URL) {
                    comm.status = "FAILED";
                    comm.failureReason =
                        "SMS provider is not configured. Set SMS_API_KEY / SMS_PROVIDER_URL or share the link manually.";
                    comm.shareUrl = absPdf;
                } else {
                    // Placeholder for real SMS provider — do not fake success without API
                    try {
                        // Intentionally minimal: without a known provider integration, fail clearly
                        comm.status = "FAILED";
                        comm.failureReason =
                            "SMS provider credentials present but integration adapter is not connected. Share link manually.";
                        comm.shareUrl = absPdf;
                    } catch (e) {
                        comm.status = "FAILED";
                        comm.failureReason = e.message || "SMS failed";
                    }
                }
            }

            const saved = await QuotationCommunication.create(comm);
            results.push({
                id: String(saved._id),
                channel: saved.channel,
                recipient: saved.recipient,
                status: saved.status,
                failureReason: saved.failureReason,
                shareUrl: saved.shareUrl,
                providerMessageId: saved.providerMessageId,
                sentAt: saved.sentAt,
            });
        }

        if (anySuccess) {
            if (doc.status === "DRAFT" || doc.status === "EXPIRED") {
                doc.status = "SENT";
            }
            doc.sentAt = doc.sentAt || new Date();
            await doc.save();

            if (lead.status === "FOLLOW_UP" || lead.status === "NEW") {
                try {
                    await changeLeadStatus(lead, "QUOTATION_SENT", {
                        userId: req.user?._id,
                        viaSend: true,
                        reason: "Quotation sent",
                        meta: { quotationId: doc._id, channels: selected },
                    });
                } catch (statusErr) {
                    console.warn(
                        "[sendQuotation] status update skipped:",
                        statusErr.message
                    );
                }
            } else if (lead.status === "QUOTATION_SENT") {
                await logLeadActivity({
                    leadId: lead._id,
                    type: "COMMUNICATION",
                    title: "Quotation resent",
                    meta: { quotationId: doc._id, channels: selected },
                    userId: req.user?._id,
                });
            }
        }

        await logLeadActivity({
            leadId: lead._id,
            type: "COMMUNICATION",
            title: anySuccess ? "Quotation send completed" : "Quotation send failed",
            message: results.map((r) => `${r.channel}:${r.status}`).join(", "),
            meta: { quotationId: doc._id, results },
            userId: req.user?._id,
        });

        if (anySuccess) {
            const sentChannels = results
                .filter((r) => r.status === "SENT")
                .map((r) => r.channel)
                .join(", ");
            await notifyAdmins("LEADS", {
                title: "Quotation sent",
                message: `${lead.uniqueId || lead.code || ""} — ${lead.name || "Customer"}${
                    sentChannels ? ` · ${sentChannels}` : ""
                }${doc.uniqueId ? ` · ${doc.uniqueId}` : ""}`,
                link: `/leads/${lead.code}`,
                meta: {
                    leadCode: lead.code,
                    quotationId: String(doc._id),
                    quotationUniqueId: doc.uniqueId || "",
                },
                createdBy: req.user?._id,
            });
        }

        res.status(200).json({
            success: true,
            data: {
                quotation: toPublic(doc),
                communications: results,
                leadStatus: lead.status,
                anySuccess,
            },
            message: anySuccess
                ? "Quotation sent on at least one channel"
                : "All selected channels failed — lead status unchanged",
        });
    } catch (error) {
        next(error);
    }
};

const listCommunications = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const filter = { lead: lead._id };
        if (req.params.quotationId) filter.quotation = req.params.quotationId;

        const rows = await QuotationCommunication.find(filter)
            .populate("initiatedBy", "name email")
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            data: rows.map((r) => {
                const o = r.toObject();
                o.id = String(o._id);
                return o;
            }),
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    listQuotations,
    listAllQuotations,
    getQuotation,
    createQuotation,
    updateQuotationDraft,
    deleteQuotationDraft,
    duplicateQuotation,
    generatePdf,
    downloadPdf,
    acceptQuotation,
    rejectQuotation,
    sendQuotation,
    listCommunications,
};
