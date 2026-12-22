const odm = require("../db/odm");
const Lead = require("../models/Lead");
const TripType = require("../models/TripType");
const CarCategory = require("../models/CarCategory");
const Customer = require("../models/Customer");
const LeadActivityLog = require("../models/LeadActivityLog");
const LeadFollowUp = require("../models/LeadFollowUp");
const Quotation = require("../models/Quotation");
const Booking = require("../models/Booking");
const {
    LEAD_SOURCES,
    LEAD_STATUSES,
    LEAD_STATUS_TRANSITIONS,
} = require("../models/Lead");
const { allocateUniqueId } = require("../utils/idSeries");
const { changeLeadStatus, logLeadActivity } = require("../utils/leadWorkflow");
const { notifyAdmins } = require("../services/notification.service");
const { releaseFleetIfIdle } = require("../utils/fleetAvailability");
const { assertTravelNotTooSoon } = require("../utils/travelTimePolicy");
const { computePaymentPlan, round2 } = require("../utils/paymentPlan");
const PaymentRecord = require("../models/PaymentRecord");
const { PAID_TO, PAYMENT_METHODS } = require("../models/PaymentRecord");
const { postFromPayment } = require("../services/ledger.service");
const {
    resolveZoneFromPickup,
    getZoneIdsForEmployee,
    canViewAllLeads,
} = require("../utils/geoZone");
const { calcTotalDays } = require("../utils/travelDates");
const {
    applyOtherChargesFromBody,
    pickOtherChargeItems,
} = require("../utils/otherCharges");
const { buildLeadListFilter } = require("../utils/buildLeadListFilter");
const {
    MAX_EXPORT_ROWS,
    sendExcel,
    sendPdfTable,
    stampFilename,
} = require("../utils/listExport");

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePagination = (page, limit) => {
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const skip = (pageNum - 1) * limitNum;
    return { pageNum, limitNum, skip };
};

const digitsOnly = (v, max = 15) => String(v || "").replace(/\D/g, "").slice(0, max);

const TIME_12H = /^(0?[1-9]|1[0-2]):([0-5]\d)\s?(AM|PM)$/i;

const normalizeTravelTime = (raw) => {
    const s = String(raw || "").trim().replace(/\s+/g, " ");
    const m = s.match(TIME_12H);
    if (!m) return null;
    const hour = String(parseInt(m[1], 10)).padStart(2, "0");
    const minute = m[2];
    const period = m[3].toUpperCase();
    return `${hour}:${minute} ${period}`;
};

const parseTravelDate = (raw) => {
    if (!raw) return null;
    const s = String(raw).trim();
    // YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        const d = new Date(`${s}T00:00:00.000Z`);
        return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return null;
    d.setUTCHours(0, 0, 0, 0);
    return d;
};

const toPublic = (doc) => {
    if (!doc) return null;
    const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
    delete obj.__v;
    delete obj._id;
    if (obj.tripType && typeof obj.tripType === "object") {
        obj.tripType = {
            id: String(obj.tripType._id || obj.tripType.id || ""),
            name: obj.tripType.name || "",
            description: obj.tripType.description || "",
            requiresEndDate: Boolean(obj.tripType.requiresEndDate),
        };
    } else if (obj.tripType) {
        obj.tripType = {
            id: String(obj.tripType),
            name: "",
            description: "",
            requiresEndDate: false,
        };
    } else {
        obj.tripType = null;
    }
    if (obj.travelDate) {
        obj.travelDate = new Date(obj.travelDate).toISOString().slice(0, 10);
    }
    if (obj.travelEndDate) {
        obj.travelEndDate = new Date(obj.travelEndDate).toISOString().slice(0, 10);
    } else {
        obj.travelEndDate = "";
    }
    if (obj.convertedCustomer && typeof obj.convertedCustomer === "object") {
        obj.convertedCustomer = {
            code: obj.convertedCustomer.code || "",
            uniqueId: obj.convertedCustomer.uniqueId || "",
            name: obj.convertedCustomer.name || "",
            customerType: obj.convertedCustomer.customerType || "",
        };
    } else if (obj.convertedCustomer) {
        obj.convertedCustomer = {
            code: "",
            uniqueId: "",
            name: "",
            customerType: "",
        };
    } else {
        obj.convertedCustomer = null;
    }
    // Only count as customer when we have a real customer code (not a bare ObjectId stub)
    obj.becameCustomer = Boolean(obj.convertedCustomer?.code);
    // Legacy: never expose CONVERTED as status — conversion is a separate flag
    if (obj.status === "CONVERTED") obj.status = "NEW";
    if (obj.convertedAt) {
        obj.convertedAt = new Date(obj.convertedAt).toISOString();
    } else {
        obj.convertedAt = null;
    }
    if (obj.vehicleCategory && typeof obj.vehicleCategory === "object") {
        obj.vehicleCategory = {
            id: String(obj.vehicleCategory._id || obj.vehicleCategory.id || ""),
            name: obj.vehicleCategory.name || "",
        };
    } else if (obj.vehicleCategory) {
        obj.vehicleCategory = { id: String(obj.vehicleCategory), name: "" };
    } else {
        obj.vehicleCategory = null;
    }
    if (obj.assignedTo && typeof obj.assignedTo === "object") {
        obj.assignedTo = {
            id: String(obj.assignedTo._id || ""),
            name: obj.assignedTo.name || "",
            email: obj.assignedTo.email || "",
        };
    } else if (obj.assignedTo) {
        obj.assignedTo = { id: String(obj.assignedTo), name: "", email: "" };
    } else {
        obj.assignedTo = null;
    }
    if (obj.zone && typeof obj.zone === "object") {
        obj.zone = {
            id: String(obj.zone._id || obj.zone.id || ""),
            name: obj.zone.name || "",
            color: obj.zone.color || "#2563EB",
        };
    } else if (obj.zone) {
        obj.zone = { id: String(obj.zone), name: "", color: "#2563EB" };
    } else {
        obj.zone = null;
    }
    if (obj.acceptedQuotation && typeof obj.acceptedQuotation === "object") {
        obj.acceptedQuotation = {
            id: String(obj.acceptedQuotation._id || ""),
            uniqueId: obj.acceptedQuotation.uniqueId || "",
            code: obj.acceptedQuotation.code || "",
            status: obj.acceptedQuotation.status || "",
            grandTotal: obj.acceptedQuotation.grandTotal,
            baseFare: obj.acceptedQuotation.baseFare ?? null,
            gstPercent: obj.acceptedQuotation.gstPercent ?? null,
            gstAmount: obj.acceptedQuotation.gstAmount ?? null,
            discount: obj.acceptedQuotation.discount ?? 0,
            revisionNumber: obj.acceptedQuotation.revisionNumber,
            tollCharges: obj.acceptedQuotation.tollCharges ?? null,
            parkingCharges: obj.acceptedQuotation.parkingCharges ?? null,
            otherCharges: obj.acceptedQuotation.otherCharges ?? null,
            otherChargeItems: pickOtherChargeItems(obj.acceptedQuotation),
        };
    }
    if (obj.booking && typeof obj.booking === "object") {
        obj.booking = {
            id: String(obj.booking._id || ""),
            uniqueId: obj.booking.uniqueId || "",
            code: obj.booking.code || "",
            status: obj.booking.status || "",
            totalAmount: obj.booking.totalAmount,
            totalReceived: obj.booking.totalReceived,
            paymentStatus: obj.booking.paymentStatus || "",
            paymentMode: obj.booking.paymentMode || "",
            assignmentStatus: obj.booking.assignmentStatus || "UNASSIGNED",
            tripStatus: obj.booking.tripStatus || "NOT_STARTED",
            driverFare: obj.booking.driverFare ?? null,
            driverAdvancePaid: obj.booking.driverAdvancePaid ?? null,
            driverPending: obj.booking.driverPending ?? null,
            vendor: obj.booking.vendor
                ? {
                      id: String(obj.booking.vendor._id || obj.booking.vendor),
                      name: obj.booking.vendor.name || "",
                      code: obj.booking.vendor.code || "",
                      phone: obj.booking.vendor.phone || "",
                  }
                : null,
            driver: obj.booking.driver
                ? {
                      id: String(obj.booking.driver._id || obj.booking.driver),
                      name: obj.booking.driver.name || "",
                      phone: obj.booking.driver.phone || "",
                      code: obj.booking.driver.code || "",
                  }
                : null,
            vehicleType: obj.booking.vehicleType || "",
            vehicle: obj.booking.vehicle
                ? {
                      id: String(obj.booking.vehicle._id || obj.booking.vehicle),
                      vehicleNumber: obj.booking.vehicle.vehicleNumber || "",
                      code: obj.booking.vehicle.code || "",
                      category:
                          obj.booking.vehicle.category &&
                          typeof obj.booking.vehicle.category === "object"
                              ? {
                                    id: String(
                                        obj.booking.vehicle.category._id ||
                                            obj.booking.vehicle.category.id ||
                                            ""
                                    ),
                                    name: obj.booking.vehicle.category.name || "",
                                }
                              : null,
                  }
                : null,
        };
    }
    obj.customerApproved = Boolean(obj.customerApproved);
    obj.nextFollowUp = obj.nextFollowUp || null;
    obj.quotationAmount = obj.quotationAmount ?? null;
    obj.paymentStatus = obj.paymentStatus || null;

    if (obj.cancelledBy && typeof obj.cancelledBy === "object") {
        obj.cancelledBy = {
            id: String(obj.cancelledBy._id || obj.cancelledBy.id || ""),
            name: obj.cancelledBy.name || "",
            email: obj.cancelledBy.email || "",
            designation: obj.cancelledBy.designation?.name || "",
            department: obj.cancelledBy.department?.name || "",
        };
    } else if (obj.cancelledBy) {
        obj.cancelledBy = { id: String(obj.cancelledBy), name: "", email: "", designation: "", department: "" };
    } else {
        obj.cancelledBy = null;
    }

    const snap = obj.cancelledBySnapshot || {};
    obj.cancelledBySnapshot = {
        userId: snap.userId ? String(snap.userId) : "",
        name: snap.name || obj.cancelledBy?.name || "",
        email: snap.email || obj.cancelledBy?.email || "",
        designation: snap.designation || obj.cancelledBy?.designation || "",
        department: snap.department || obj.cancelledBy?.department || "",
    };
    if (obj.cancelledAt) {
        obj.cancelledAt = new Date(obj.cancelledAt).toISOString();
    } else {
        obj.cancelledAt = null;
    }

    obj.otherChargeItems = Array.isArray(obj.otherChargeItems)
        ? obj.otherChargeItems
              .map((row) => ({
                  name: String(row?.name || "").trim(),
                  amount: Number(row?.amount) || 0,
              }))
              .filter((row) => row.name || row.amount > 0)
        : [];
    return obj;
};

/** Repair legacy statuses */
const normalizeLeadStatus = async (doc) => {
    if (!doc) return doc;
    if (doc.status === "CONVERTED") {
        doc.status = "NEW";
        await doc.save().catch(() => {});
        return doc;
    }
    // Booking-confirmed legacy → Unassigned (awaiting fleet)
    if (doc.status === "CONFIRMED") {
        doc.status = "UNASSIGNED";
        await doc.save().catch(() => {});
    }
    return doc;
};

const findLeadByCode = async (code) => {
    const ref = String(code || "").trim();
    if (!ref || !ref.startsWith("led_")) return null;
    return Lead.findOne({ code: ref });
};

const resolveTripType = async (raw) => {
    const ref = String(raw || "").trim();
    if (!ref || !odm.Types.ObjectId.isValid(ref)) {
        const err = new Error("Trip type is required");
        err.status = 400;
        throw err;
    }
    const tt = await TripType.findById(ref);
    if (!tt) {
        const err = new Error("Trip type not found");
        err.status = 404;
        throw err;
    }
    if (tt.status === "INACTIVE") {
        const err = new Error("Selected trip type is inactive");
        err.status = 400;
        throw err;
    }
    return tt;
};

const parseLeadPayload = async (body, { partial = false, existing = null } = {}) => {
    const out = {};

    if (!partial || body.name != null) {
        const name = String(body.name || "").trim();
        if (!name) {
            const err = new Error("Name is required");
            err.status = 400;
            throw err;
        }
        out.name = name;
    }

    if (!partial || body.phone != null) {
        const phone = digitsOnly(body.phone, 10);
        if (!phone || phone.length !== 10) {
            const err = new Error("Phone number must be exactly 10 digits");
            err.status = 400;
            throw err;
        }
        out.phone = phone;
    }

    if (body.alternatePhone !== undefined) {
        const alt = digitsOnly(body.alternatePhone, 10);
        if (body.alternatePhone === "" || body.alternatePhone == null || !alt) {
            out.alternatePhone = "";
        } else if (alt.length !== 10) {
            const err = new Error("Alternate phone must be exactly 10 digits");
            err.status = 400;
            throw err;
        } else {
            out.alternatePhone = alt;
        }
    }

    if (!partial || body.email != null) {
        out.email = String(body.email || "").trim().toLowerCase();
    }

    let tripTypeDoc = null;
    if (!partial || body.tripType != null) {
        tripTypeDoc = await resolveTripType(body.tripType);
        out.tripType = tripTypeDoc._id;
    } else if (existing?.tripType) {
        const ref =
            typeof existing.tripType === "object"
                ? existing.tripType._id || existing.tripType
                : existing.tripType;
        tripTypeDoc = await TripType.findById(ref);
    }

    if (!partial || body.pickupLocation != null) {
        const pickupLocation = String(body.pickupLocation || "").trim();
        if (!pickupLocation) {
            const err = new Error("Pickup location is required");
            err.status = 400;
            throw err;
        }
        out.pickupLocation = pickupLocation;
    }

    if (!partial || body.dropLocation != null) {
        const dropLocation = String(body.dropLocation || "").trim();
        if (!dropLocation) {
            const err = new Error("Drop location is required");
            err.status = 400;
            throw err;
        }
        out.dropLocation = dropLocation;
    }

    if (!partial || body.travelDate != null) {
        const travelDate = parseTravelDate(body.travelDate);
        if (!travelDate) {
            const err = new Error("Valid travel date is required (YYYY-MM-DD)");
            err.status = 400;
            throw err;
        }
        out.travelDate = travelDate;
    }

    const needsEndDate = tripTypeDoc?.requiresEndDate === true;
    const hasEndKey = Object.prototype.hasOwnProperty.call(body, "travelEndDate");
    const endRaw = hasEndKey
        ? body.travelEndDate == null || body.travelEndDate === ""
            ? ""
            : String(body.travelEndDate).trim()
        : undefined;
    const existingEnd = existing?.travelEndDate || null;

    if (needsEndDate) {
        const travelEndDate = parseTravelDate(
            endRaw !== undefined ? endRaw : existingEnd
        );
        if (!travelEndDate) {
            const err = new Error("End date is required for this trip type");
            err.status = 400;
            throw err;
        }
        const start = out.travelDate || existing?.travelDate || null;
        if (start && travelEndDate < new Date(start)) {
            const err = new Error("End date cannot be before travel / start date");
            err.status = 400;
            throw err;
        }
        out.travelEndDate = travelEndDate;
    } else if (endRaw !== undefined) {
        if (!endRaw) {
            out.travelEndDate = null;
        } else {
            const travelEndDate = parseTravelDate(endRaw);
            if (!travelEndDate) {
                const err = new Error("Invalid end date");
                err.status = 400;
                throw err;
            }
            const start = out.travelDate || existing?.travelDate || null;
            if (start && travelEndDate < new Date(start)) {
                const err = new Error("End date cannot be before travel / start date");
                err.status = 400;
                throw err;
            }
            out.travelEndDate = travelEndDate;
        }
    } else if (!needsEndDate) {
        // Create, or switch away from multi-day type without sending end date
        if (!partial || out.tripType) {
            out.travelEndDate = null;
        }
    }

    {
        const start = out.travelDate || existing?.travelDate || null;
        const end =
            Object.prototype.hasOwnProperty.call(out, "travelEndDate")
                ? out.travelEndDate
                : existing?.travelEndDate || null;
        out.totalDays = calcTotalDays(start, end, body.totalDays || existing?.totalDays || 1);
    }

    if (!partial || body.travelTime != null) {
        const travelTime = normalizeTravelTime(body.travelTime);
        if (!travelTime) {
            const err = new Error("Travel time must be 12-hour format e.g. 02:30 PM");
            err.status = 400;
            throw err;
        }
        out.travelTime = travelTime;
    }

    if (!partial || body.leadSource != null) {
        const leadSource = String(body.leadSource || "").trim().toUpperCase();
        if (!LEAD_SOURCES.includes(leadSource)) {
            const err = new Error(
                `Lead source must be one of: ${LEAD_SOURCES.join(", ")}`
            );
            err.status = 400;
            throw err;
        }
        out.leadSource = leadSource;
    }

    if (!partial || body.remark != null) {
        out.remark = String(body.remark || "").trim();
    }

    // Optional enquiry estimate (prefilled into quotation later)
    if (body.vehicleCategory !== undefined) {
        const raw = body.vehicleCategory;
        if (raw === "" || raw == null) {
            out.vehicleCategory = null;
        } else {
            const ref = String(raw).trim();
            if (!odm.Types.ObjectId.isValid(ref)) {
                const err = new Error("Invalid vehicle type");
                err.status = 400;
                throw err;
            }
            const cat = await CarCategory.findById(ref).select("_id");
            if (!cat) {
                const err = new Error("Vehicle type not found");
                err.status = 400;
                throw err;
            }
            out.vehicleCategory = cat._id;
        }
    }

    if (body.tripPrice !== undefined) {
        if (body.tripPrice === "" || body.tripPrice == null) {
            out.tripPrice = null;
        } else {
            const n = Number(body.tripPrice);
            if (!Number.isFinite(n) || n < 0) {
                const err = new Error("Trip price must be a non-negative number");
                err.status = 400;
                throw err;
            }
            out.tripPrice = n;
        }
    }

    if (body.gstPercent !== undefined) {
        if (body.gstPercent === "" || body.gstPercent == null) {
            out.gstPercent = null;
        } else {
            const n = Number(body.gstPercent);
            if (!Number.isFinite(n) || n < 0) {
                const err = new Error("GST % must be a non-negative number");
                err.status = 400;
                throw err;
            }
            out.gstPercent = n;
        }
    }

    const parseOptionalMoney = (key, label) => {
        if (body[key] === undefined) return;
        if (body[key] === "" || body[key] == null) {
            out[key] = null;
            return;
        }
        const n = Number(body[key]);
        if (!Number.isFinite(n) || n < 0) {
            const err = new Error(`${label} must be a non-negative number`);
            err.status = 400;
            throw err;
        }
        out[key] = n;
    };
    parseOptionalMoney("tollCharges", "Toll charges");
    parseOptionalMoney("parkingCharges", "Parking charges");
    parseOptionalMoney("otherCharges", "Other charges");
    if (body.otherChargeItems !== undefined || body.otherCharges !== undefined) {
        applyOtherChargesFromBody(out, body, { allowNull: true });
    }

    // Status changes go through dedicated changeLeadStatusEndpoint — never via update

    return out;
};

/** Geocode pickup and set zone / lat / lng on a plain object or document fields. */
const applyPickupZone = async (pickupLocation, target) => {
    if (!pickupLocation || !target) return target;
    try {
        const resolved = await resolveZoneFromPickup(pickupLocation);
        target.zone = resolved.zoneId || null;
        target.pickupLat = resolved.lat;
        target.pickupLng = resolved.lng;
    } catch {
        target.zone = null;
        target.pickupLat = null;
        target.pickupLng = null;
    }
    return target;
};

/** Zone visibility filter for non–super-admin staff. */
const applyZoneVisibilityFilter = async (req, filter) => {
    if (canViewAllLeads(req.user)) return filter;
    const zoneIds = await getZoneIdsForEmployee(req.user?._id);
    if (!zoneIds.length) {
        filter.zone = { $in: [] }; // no zones → no leads
        return filter;
    }
    filter.zone = { $in: zoneIds };
    return filter;
};

const assertLeadZoneAccess = async (req, leadDoc) => {
    if (canViewAllLeads(req.user)) return true;
    const zoneIds = await getZoneIdsForEmployee(req.user?._id);
    const zid = leadDoc.zone
        ? String(leadDoc.zone._id || leadDoc.zone)
        : null;
    if (!zid || !zoneIds.some((id) => String(id) === zid)) {
        const err = new Error("You do not have access to this lead (zone)");
        err.status = 403;
        throw err;
    }
    return true;
};

const populateLead = async (doc) => {
    if (!doc) return doc;
    await normalizeLeadStatus(doc);
    await doc.populate([
        { path: "tripType", select: "name description status requiresEndDate" },
        { path: "vehicleCategory", select: "name" },
        { path: "assignedTo", select: "name email" },
        { path: "zone", select: "name color status" },
        {
            path: "acceptedQuotation",
            select:
                "uniqueId code status grandTotal baseFare gstPercent gstAmount discount revisionNumber tollCharges parkingCharges otherCharges otherChargeItems",
        },
        {
            path: "booking",
            select: "uniqueId code status totalAmount totalReceived paymentStatus paymentMode assignmentStatus vendor driver vehicle vehicleType tripStatus driverFare driverAdvancePaid driverPending",
            populate: [
                { path: "vendor", select: "code uniqueId name phone" },
                { path: "driver", select: "code uniqueId name phone" },
                {
                    path: "vehicle",
                    select: "code uniqueId vehicleNumber category",
                    populate: { path: "category", select: "name" },
                },
            ],
        },
        { path: "convertedCustomer", select: "code uniqueId name customerType status" },
        {
            path: "cancelledBy",
            select: "name email",
            populate: [
                { path: "designation", select: "name" },
                { path: "department", select: "name" },
            ],
        },
    ]);
    return doc;
};

const formatDuplicateLead = (row) => ({
    id: String(row._id),
    code: row.code || "",
    uniqueId: row.uniqueId || "",
    name: row.name || "",
    phone: row.phone || "",
    email: row.email || "",
    status: row.status || "",
    travelDate: row.travelDate
        ? new Date(row.travelDate).toISOString().slice(0, 10)
        : "",
    pickupLocation: row.pickupLocation || "",
    dropLocation: row.dropLocation || "",
    matchOn: row.matchOn || [],
});

/** Soft match — phone / email / exact name. Never blocks create. */
const findDuplicateLeads = async ({ name, phone, email, excludeId } = {}) => {
    const phoneDigits = digitsOnly(phone, 10);
    const emailNorm = String(email || "")
        .trim()
        .toLowerCase();
    const nameNorm = String(name || "").trim();

    const clauses = [];
    if (phoneDigits.length === 10) {
        clauses.push({ key: "phone", filter: { phone: phoneDigits } });
    }
    if (emailNorm) {
        clauses.push({ key: "email", filter: { email: emailNorm } });
    }
    if (nameNorm.length >= 2) {
        clauses.push({
            key: "name",
            filter: { name: { $regex: `^${escapeRegex(nameNorm)}$`, $options: "i" } },
        });
    }
    if (!clauses.length) return [];

    const filter = { $or: clauses.map((c) => c.filter) };
    if (excludeId && odm.Types.ObjectId.isValid(excludeId)) {
        filter._id = { $ne: excludeId };
    }

    const rows = await Lead.find(filter)
        .select("code uniqueId name phone email status travelDate pickupLocation dropLocation")
        .sort({ createdAt: -1 })
        .limit(12)
        .lean();

    return rows.map((row) => {
        const matchOn = [];
        if (phoneDigits.length === 10 && String(row.phone || "") === phoneDigits) {
            matchOn.push("phone");
        }
        if (emailNorm && String(row.email || "").toLowerCase() === emailNorm) {
            matchOn.push("email");
        }
        if (nameNorm && String(row.name || "").toLowerCase() === nameNorm.toLowerCase()) {
            matchOn.push("name");
        }
        return formatDuplicateLead({ ...row, matchOn });
    });
};

// GET /admin/leads/check-duplicates?name=&phone=&email=
const checkLeadDuplicates = async (req, res, next) => {
    try {
        const matches = await findDuplicateLeads({
            name: req.query.name,
            phone: req.query.phone,
            email: req.query.email,
            excludeId: req.query.excludeId,
        });
        res.status(200).json({
            success: true,
            data: { matches, hasDuplicates: matches.length > 0 },
        });
    } catch (error) {
        next(error);
    }
};

// POST /admin/leads/create
const createLead = async (req, res, next) => {
    try {
        const payload = await parseLeadPayload(req.body || {}, { partial: false });
        await applyPickupZone(payload.pickupLocation, payload);
        await assertTravelNotTooSoon({
            travelDate: payload.travelDate,
            travelTime: payload.travelTime,
        });
        const duplicates = await findDuplicateLeads({
            name: payload.name,
            phone: payload.phone,
            email: payload.email,
        });

        let doc = null;
        let lastErr = null;
        for (let attempt = 0; attempt < 5; attempt += 1) {
            try {
                const uniqueId = await allocateUniqueId("lead");
                doc = await Lead.create({
                    ...payload,
                    uniqueId,
                    status: "NEW",
                    createdBy: req.user?._id || null,
                });
                lastErr = null;
                break;
            } catch (e) {
                lastErr = e;
                if (e?.code !== 11000) throw e;
            }
        }
        if (!doc) {
            return res.status(409).json({
                success: false,
                message:
                    lastErr?.message ||
                    "Lead ID already exists — ID series was out of sync. Please try again.",
            });
        }

        await logLeadActivity({
            leadId: doc._id,
            type: "SYSTEM",
            title: "Lead created",
            message: duplicates.length
                ? `Status: NEW · Similar lead(s) found: ${duplicates
                      .map((d) => d.uniqueId || d.code)
                      .join(", ")}`
                : `Status: NEW`,
            newStatus: "NEW",
            userId: req.user?._id,
            meta: duplicates.length ? { duplicates } : undefined,
        });

        /** Optional payment plan + offline payment at create (does not block lead) */
        let initialPaymentRecord = null;
        const payBody = req.body?.paymentConfig;
        const payAmtHint = Number(req.body?.paymentTotalAmount);
        const tripBase = Number(payload.tripPrice) || 0;
        const gstP = Number(payload.gstPercent) || 0;
        const extras =
            (Number(payload.tollCharges) || 0) +
            (Number(payload.parkingCharges) || 0) +
            (Number(payload.otherCharges) || 0);
        const estimatedTotal = round2(
            Number.isFinite(payAmtHint) && payAmtHint > 0
                ? payAmtHint
                : tripBase + round2((tripBase * gstP) / 100) + extras
        );

        if (payBody && typeof payBody === "object" && estimatedTotal > 0) {
            const plan = computePaymentPlan(estimatedTotal, payBody);
            doc.paymentConfig = plan;
            await doc.save();
            await logLeadActivity({
                leadId: doc._id,
                type: "PAYMENT",
                title: "Payment mode configured",
                message: `${plan.paymentMode} · ₹${plan.totalAmount}`,
                meta: plan,
                userId: req.user?._id,
            });

            const init = req.body?.initialPayment;
            if (init && typeof init === "object") {
                const amount = round2(init.amount);
                const paymentMethod = String(init.paymentMethod || "").toUpperCase();
                const paidTo = String(
                    init.paidTo || (plan.paymentMode === "DRIVER" ? "DRIVER" : "COMPANY")
                ).toUpperCase();
                if (
                    amount > 0 &&
                    paymentMethod &&
                    paymentMethod !== "RAZORPAY" &&
                    PAYMENT_METHODS.includes(paymentMethod) &&
                    PAID_TO.includes(paidTo)
                ) {
                    if (plan.paymentMode === "COMPANY" && paidTo !== "COMPANY") {
                        /* skip invalid paidTo silently — lead already created */
                    } else if (plan.paymentMode === "DRIVER" && paidTo !== "DRIVER") {
                        /* skip */
                    } else {
                        initialPaymentRecord = await PaymentRecord.create({
                            lead: doc._id,
                            booking: null,
                            amount,
                            paidTo,
                            paymentMethod,
                            transactionReference: String(init.transactionReference || "").trim(),
                            paymentDate: init.paymentDate
                                ? new Date(init.paymentDate)
                                : new Date(),
                            notes: String(init.notes || "Payment at lead create").trim(),
                            recordedBy: req.user?._id || null,
                        });
                        try {
                            await postFromPayment(
                                {
                                    ...initialPaymentRecord.toObject(),
                                    lead: { _id: doc._id, name: doc.name || "" },
                                },
                                req.user?._id || null
                            );
                        } catch {
                            /* ledger optional at create */
                        }
                        await logLeadActivity({
                            leadId: doc._id,
                            type: "PAYMENT",
                            title: `Payment recorded — ${paidTo}`,
                            message: `₹${amount} · ${paymentMethod}`,
                            meta: { paymentId: initialPaymentRecord._id },
                            userId: req.user?._id,
                        });
                    }
                }
            }
        }

        await notifyAdmins("LEADS", {
            title: "New lead",
            message: `${doc.uniqueId || doc.code} — ${doc.name || "Customer"}${
                duplicates.length ? " · possible duplicate" : ""
            }`,
            link: `/leads/${doc.code}`,
            meta: { leadCode: doc.code, uniqueId: doc.uniqueId },
            excludeUserId: req.user?._id,
        });
        await populateLead(doc);
        res.status(201).json({
            success: true,
            data: toPublic(doc),
            message: "Lead created",
            warnings: duplicates.length ? { duplicates } : undefined,
            initialPayment: initialPaymentRecord
                ? { id: String(initialPaymentRecord._id), amount: initialPaymentRecord.amount }
                : null,
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        if (error?.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Lead ID already exists — please try again",
            });
        }
        next(error);
    }
};

// GET /admin/leads/list
const getLeads = async (req, res, next) => {
    try {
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
            page = 1,
            limit = 10,
        } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);
        const filter = {};

        if (status) {
            // Single status or comma-separated: ASSIGNED,TRIP_STARTED,COMPLETED
            const parts = String(status)
                .split(",")
                .map((s) => s.trim().toUpperCase())
                .filter(Boolean);
            const invalid = parts.find((st) => !LEAD_STATUSES.includes(st));
            if (invalid) {
                return res.status(400).json({ success: false, message: `Invalid status: ${invalid}` });
            }
            if (parts.length === 1) filter.status = parts[0];
            else if (parts.length > 1) filter.status = { $in: parts };
        }

        if (leadSource) {
            const src = String(leadSource).toUpperCase();
            if (!LEAD_SOURCES.includes(src)) {
                return res.status(400).json({ success: false, message: "Invalid lead source" });
            }
            filter.leadSource = src;
        }

        if (tripType) {
            if (!odm.Types.ObjectId.isValid(tripType)) {
                return res.status(400).json({ success: false, message: "Invalid trip type" });
            }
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
            if (!d) {
                return res.status(400).json({ success: false, message: "Invalid travelDate" });
            }
            const next = new Date(d);
            next.setUTCDate(next.getUTCDate() + 1);
            filter.travelDate = { $gte: d, $lt: next };
        } else {
            const from = travelDateFrom ? parseTravelDate(travelDateFrom) : null;
            const to = travelDateTo ? parseTravelDate(travelDateTo) : null;
            if (travelDateFrom && !from) {
                return res.status(400).json({ success: false, message: "Invalid travelDateFrom" });
            }
            if (travelDateTo && !to) {
                return res.status(400).json({ success: false, message: "Invalid travelDateTo" });
            }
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
        if (createdFrom && !cFrom) {
            return res.status(400).json({ success: false, message: "Invalid createdFrom" });
        }
        if (createdTo && !cTo) {
            return res.status(400).json({ success: false, message: "Invalid createdTo" });
        }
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
            const q = String(search).trim();
            const rx = { $regex: escapeRegex(q), $options: "i" };
            const digits = digitsOnly(q, 15);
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

            // Customer join is expensive — only when query is meaningful (2+ chars / 3+ digits)
            const runCustomerLookup = digits.length >= 3 || q.length >= 2;
            if (runCustomerLookup) {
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
                    .limit(40)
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
            }

            filter.$and = [...(filter.$and || []), { $or: searchOr }];
        }

        const sortField = ["createdAt", "travelDate", "name", "status"].includes(String(sort))
            ? String(sort)
            : "createdAt";
        const sortDir = String(order).toLowerCase() === "asc" ? 1 : -1;

        // New-lead search: contact fields only (no trip/booking/quote — faster)
        const contactOnly =
            req.query.contactOnly === "1" ||
            req.query.contactOnly === "true" ||
            String(req.query.fields || "").toLowerCase() === "contact";

        if (contactOnly) {
            const [total, rows] = await Promise.all([
                Lead.countDocuments(filter),
                Lead.find(filter)
                    .select(
                        "code uniqueId name phone alternatePhone email convertedCustomer status createdAt"
                    )
                    .populate(
                        "convertedCustomer",
                        "code uniqueId name customerType phone email altPhone locality city state pincode status"
                    )
                    .lean()
                    .skip(skip)
                    .limit(limitNum)
                    .sort({ [sortField]: sortDir }),
            ]);

            const data = rows.map((doc) => {
                const cust =
                    doc.convertedCustomer && typeof doc.convertedCustomer === "object"
                        ? {
                              code: doc.convertedCustomer.code || "",
                              uniqueId: doc.convertedCustomer.uniqueId || "",
                              name: doc.convertedCustomer.name || "",
                              customerType: doc.convertedCustomer.customerType || "",
                              phone: doc.convertedCustomer.phone || "",
                              email: doc.convertedCustomer.email || "",
                              altPhone: doc.convertedCustomer.altPhone || "",
                              locality: doc.convertedCustomer.locality || "",
                              city: doc.convertedCustomer.city || "",
                              state: doc.convertedCustomer.state || "",
                              pincode: doc.convertedCustomer.pincode || "",
                          }
                        : null;
                return {
                    code: doc.code || "",
                    uniqueId: doc.uniqueId || "",
                    name: doc.name || "",
                    phone: doc.phone || "",
                    alternatePhone: doc.alternatePhone || "",
                    email: doc.email || "",
                    status: doc.status === "CONVERTED" ? "NEW" : doc.status,
                    convertedCustomer: cust,
                    becameCustomer: Boolean(cust?.code),
                    createdAt: doc.createdAt || null,
                };
            });

            return res.status(200).json({
                success: true,
                data,
                pagination: {
                    total,
                    page: pageNum,
                    pages: Math.ceil(total / limitNum) || 1,
                    limit: limitNum,
                },
            });
        }

        const [total, rows] = await Promise.all([
            Lead.countDocuments(filter),
            Lead.find(filter)
                .populate("tripType", "name description status requiresEndDate")
                .populate("vehicleCategory", "name")
                .populate("assignedTo", "name email")
                .populate("zone", "name color status")
                .populate("convertedCustomer", "code uniqueId name customerType status")
                .populate({
                    path: "booking",
                    select:
                        "uniqueId code status paymentStatus paymentMode totalAmount totalReceived assignmentStatus vendor driver vehicle vehicleType tripStatus driverFare driverAdvancePaid driverPending",
                    populate: [
                        { path: "vendor", select: "code uniqueId name phone" },
                        { path: "driver", select: "code uniqueId name phone" },
                        {
                            path: "vehicle",
                            select: "code uniqueId vehicleNumber category",
                            populate: { path: "category", select: "name" },
                        },
                    ],
                })
                .populate(
                    "acceptedQuotation",
                    "uniqueId grandTotal baseFare gstPercent gstAmount discount status tollCharges parkingCharges otherCharges otherChargeItems"
                )
                .skip(skip)
                .limit(limitNum)
                .sort({ [sortField]: sortDir }),
        ]);

        const leadIds = rows.map((r) => r._id);
        const nextFollowUps = await LeadFollowUp.aggregate([
            {
                $match: {
                    lead: { $in: leadIds },
                    isDeleted: false,
                    status: { $in: ["PENDING", "RESCHEDULED"] },
                    followUpDate: { $gte: new Date(new Date().setHours(0, 0, 0, 0)) },
                },
            },
            { $sort: { followUpDate: 1 } },
            {
                $group: {
                    _id: "$lead",
                    nextFollowUpDate: { $first: "$followUpDate" },
                    nextFollowUpTime: { $first: "$followUpTime" },
                },
            },
        ]);
        const nextMap = Object.fromEntries(
            nextFollowUps.map((n) => [String(n._id), n])
        );

        const latestQuotes = await Quotation.aggregate([
            { $match: { lead: { $in: leadIds }, isDeleted: false } },
            { $sort: { revisionNumber: -1 } },
            {
                $group: {
                    _id: "$lead",
                    quotationId: { $first: "$_id" },
                    grandTotal: { $first: "$grandTotal" },
                    status: { $first: "$status" },
                    uniqueId: { $first: "$uniqueId" },
                    tollCharges: { $first: "$tollCharges" },
                    parkingCharges: { $first: "$parkingCharges" },
                    otherCharges: { $first: "$otherCharges" },
                    otherChargeItems: { $first: "$otherChargeItems" },
                },
            },
        ]);
        const quoteMap = Object.fromEntries(latestQuotes.map((q) => [String(q._id), q]));

        const pickCharge = (...vals) => {
            for (const v of vals) {
                if (v != null && v !== "" && Number.isFinite(Number(v))) return Number(v);
            }
            return null;
        };

        const data = rows.map((doc) => {
            const pub = toPublic(doc);
            const nf = nextMap[String(doc._id)];
            const q = quoteMap[String(doc._id)];
            const aq = doc.acceptedQuotation;
            pub.nextFollowUp = nf
                ? {
                      date: nf.nextFollowUpDate,
                      time: nf.nextFollowUpTime || "",
                  }
                : null;
            pub.latestQuotationId = q?.quotationId ? String(q.quotationId) : null;
            pub.latestQuotationUniqueId = q?.uniqueId || null;
            pub.quotationAmount = q?.grandTotal ?? doc.acceptedQuotation?.grandTotal ?? null;
            pub.quotationStatus = q?.status || null;
            pub.tollCharges = pickCharge(doc.tollCharges, aq?.tollCharges, q?.tollCharges);
            pub.parkingCharges = pickCharge(
                doc.parkingCharges,
                aq?.parkingCharges,
                q?.parkingCharges
            );
            pub.otherCharges = pickCharge(doc.otherCharges, aq?.otherCharges, q?.otherCharges);
            pub.otherChargeItems = pickOtherChargeItems(
                Array.isArray(doc.otherChargeItems) && doc.otherChargeItems.length
                    ? { otherChargeItems: doc.otherChargeItems }
                    : null,
                aq,
                q,
                pub.otherCharges > 0 ? { otherCharges: pub.otherCharges } : null
            );
            pub.paymentStatus =
                doc.booking?.paymentStatus ||
                (doc.paymentConfig ? "UNPAID" : null);
            pub.paymentMode =
                doc.booking?.paymentMode || doc.paymentConfig?.paymentMode || null;
            return pub;
        });

        res.status(200).json({
            success: true,
            data,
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

// GET /admin/leads/details/:code
const getLeadById = async (req, res, next) => {
    try {
        const doc = await findLeadByCode(req.params.code);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }
        await assertLeadZoneAccess(req, doc);
        await populateLead(doc);
        res.status(200).json({ success: true, data: toPublic(doc) });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

// PATCH /admin/leads/update/:code
const updateLead = async (req, res, next) => {
    try {
        const doc = await findLeadByCode(req.params.code);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }
        await assertLeadZoneAccess(req, doc);
        const payload = await parseLeadPayload(req.body || {}, {
            partial: true,
            existing: doc,
        });
        if (payload.pickupLocation != null) {
            await applyPickupZone(payload.pickupLocation, payload);
        }
        await assertTravelNotTooSoon({
            travelDate: payload.travelDate != null ? payload.travelDate : doc.travelDate,
            travelTime: payload.travelTime != null ? payload.travelTime : doc.travelTime,
            existing: doc,
        });
        Object.assign(doc, payload);
        await doc.save();
        await populateLead(doc);
        res.status(200).json({ success: true, data: toPublic(doc), message: "Lead updated" });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

// DELETE /admin/leads/:code
const deleteLead = async (req, res, next) => {
    try {
        const doc = await findLeadByCode(req.params.code);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }
        await assertLeadZoneAccess(req, doc);
        await doc.deleteOne();
        res.status(200).json({ success: true, message: "Lead deleted successfully" });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

// PATCH /admin/leads/:code/status
const changeLeadStatusEndpoint = async (req, res, next) => {
    try {
        const doc = await findLeadByCode(req.params.code);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }
        await assertLeadZoneAccess(req, doc);

        const status = String(req.body?.status || "").trim().toUpperCase();
        const reason = String(req.body?.reason || "").trim();
        const notes = String(req.body?.notes || "").trim();

        if (!LEAD_STATUSES.includes(status)) {
            return res.status(400).json({
                success: false,
                message: `Status must be one of: ${LEAD_STATUSES.join(", ")}`,
            });
        }
        if (status === "UNASSIGNED" || status === "CONFIRMED") {
            return res.status(400).json({
                success: false,
                message: "UNASSIGNED is only set via booking confirmation",
            });
        }
        if (status === "ASSIGNED") {
            return res.status(400).json({
                success: false,
                message: "ASSIGNED is only set via vendor/driver/vehicle assignment",
            });
        }
        if (status === "TRIP_STARTED") {
            return res.status(400).json({
                success: false,
                message:
                    "Trip start step removed — complete the trip from Assigned after fleet assign",
            });
        }
        if (status === "COMPLETED") {
            return res.status(400).json({
                success: false,
                message: "COMPLETED is only set via Trip Complete after full payment",
            });
        }
        if (status === "QUOTATION_SENT") {
            return res.status(400).json({
                success: false,
                message: "QUOTATION_SENT is only set after a quotation is successfully sent",
            });
        }
        if (status === "QUOTATION_ACCEPTED") {
            return res.status(400).json({
                success: false,
                message: "QUOTATION_ACCEPTED is only set when a quotation is accepted",
            });
        }
        if ((status === "LOST" || status === "CANCELLED") && !reason) {
            return res.status(400).json({
                success: false,
                message: `${status} requires a reason`,
            });
        }

        // Cancel booking is a privileged action — only leads.bookings_cancel (or super admin)
        if (status === "CANCELLED") {
            const { userHasPermission } = require("../utils/resolvePermissions");
            const canCancel =
                req.user?.isSuperAdmin === true ||
                userHasPermission(req.user?.permissions, "leads.bookings_cancel");
            if (!canCancel) {
                return res.status(403).json({
                    success: false,
                    message: "You do not have permission to cancel bookings",
                });
            }
        }

        await changeLeadStatus(doc, status, {
            userId: req.user?._id,
            actor: req.user,
            reason,
            notes,
        });

        // Cancel / lost → close booking and free assigned driver & vehicle
        if ((status === "CANCELLED" || status === "LOST") && doc.booking) {
            const booking = await Booking.findById(doc.booking);
            if (booking && booking.status !== "COMPLETED" && booking.status !== "CANCELLED") {
                const prevDriver = booking.driver;
                const prevVehicle = booking.vehicle;
                booking.status = "CANCELLED";
                await booking.save();
                if (prevDriver || prevVehicle) {
                    await releaseFleetIfIdle(prevDriver, prevVehicle, booking._id);
                }
            }
        }

        await notifyAdmins("LEADS", {
            title: `Lead → ${status}`,
            message: `${doc.uniqueId || doc.code} — ${doc.name || ""}${
                reason ? ` · ${reason}` : ""
            }`,
            link: `/leads/${doc.code}`,
            meta: { leadCode: doc.code, status },
            excludeUserId: req.user?._id,
        });

        await populateLead(doc);
        res.status(200).json({
            success: true,
            data: toPublic(doc),
            message: `Lead status updated to ${status}`,
            allowedTransitions: LEAD_STATUS_TRANSITIONS[doc.status] || [],
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

// GET /admin/leads/:code/activity
const getLeadActivity = async (req, res, next) => {
    try {
        const doc = await findLeadByCode(req.params.code);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }
        await assertLeadZoneAccess(req, doc);
        const rows = await LeadActivityLog.find({ lead: doc._id })
            .populate("createdBy", "name email")
            .sort({ createdAt: -1 })
            .limit(Math.min(parseInt(req.query.limit, 10) || 100, 500));

        res.status(200).json({
            success: true,
            data: rows.map((r) => {
                const o = r.toObject();
                o.id = String(o._id);
                if (o.createdBy && typeof o.createdBy === "object") {
                    o.createdBy = {
                        id: String(o.createdBy._id || ""),
                        name: o.createdBy.name || "",
                        email: o.createdBy.email || "",
                    };
                }
                return o;
            }),
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

// GET /admin/leads/stats
const getLeadStats = async (req, res, next) => {
    try {
        const zoneFilter = {};
        await applyZoneVisibilityFilter(req, zoneFilter);

        const byStatus = await Lead.aggregate([
            ...(Object.keys(zoneFilter).length ? [{ $match: zoneFilter }] : []),
            { $group: { _id: "$status", count: { $sum: 1 } } },
        ]);
        const statusCounts = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0]));
        let total = 0;
        for (const row of byStatus) {
            const key = row._id === "CONFIRMED" ? "UNASSIGNED" : row._id;
            if (statusCounts[key] != null) statusCounts[key] += row.count;
            total += row.count;
        }

        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const todayEnd = new Date();
        todayEnd.setHours(23, 59, 59, 999);

        // Follow-ups: for non-admins, only count those on zone-visible leads
        let followLeadIds = null;
        if (!canViewAllLeads(req.user)) {
            followLeadIds = await Lead.find(zoneFilter).distinct("_id");
        }
        const followBase = {
            isDeleted: false,
            status: { $in: ["PENDING", "RESCHEDULED", "MISSED"] },
            ...(followLeadIds ? { lead: { $in: followLeadIds } } : {}),
        };

        const [todayFollowUps, overdueFollowUps] = await Promise.all([
            LeadFollowUp.countDocuments({
                ...followBase,
                followUpDate: { $gte: todayStart, $lte: todayEnd },
            }),
            LeadFollowUp.countDocuments({
                ...followBase,
                followUpDate: { $lt: todayStart },
            }),
        ]);

        res.status(200).json({
            success: true,
            data: {
                total,
                ...statusCounts,
                todayFollowUps,
                overdueFollowUps,
            },
        });
    } catch (error) {
        next(error);
    }
};

const loadLeadsForExport = async (req) => {
    const { filter, sortField, sortDir } = await buildLeadListFilter(req);
    return Lead.find(filter)
        .populate("tripType", "name")
        .populate("vehicleCategory", "name")
        .populate("assignedTo", "name email")
        .populate("zone", "name")
        .populate("convertedCustomer", "code uniqueId name customerType")
        .populate({
            path: "booking",
            select: "uniqueId paymentStatus paymentMode totalAmount totalReceived assignmentStatus",
        })
        .sort({ [sortField]: sortDir })
        .limit(MAX_EXPORT_ROWS)
        .lean();
};

const leadExportRows = (rows) =>
    rows.map((l, idx) => ({
        "Sr. No.": idx + 1,
        "Unique ID": l.uniqueId || "",
        Code: l.code || "",
        Name: l.name || "",
        Phone: l.phone || "",
        Email: l.email || "",
        Status: l.status || "",
        Source: l.leadSource || "",
        "Trip Type": l.tripType?.name || "",
        "Vehicle Category": l.vehicleCategory?.name || "",
        Pickup: l.pickupLocation || "",
        Drop: l.dropLocation || "",
        "Travel Date": l.travelDate ? new Date(l.travelDate).toISOString().slice(0, 10) : "",
        "Travel Time": l.travelTime || "",
        Zone: l.zone?.name || "",
        Assigned: l.assignedTo?.name || "",
        "Booking ID": l.booking?.uniqueId || "",
        "Payment Status": l.booking?.paymentStatus || "",
        "Total Amount": l.booking?.totalAmount ?? "",
        Customer: l.convertedCustomer?.uniqueId || l.convertedCustomer?.name || "",
        "Created At": l.createdAt ? new Date(l.createdAt).toISOString() : "",
    }));

// GET /admin/leads/export.xlsx
const exportLeadsExcel = async (req, res, next) => {
    try {
        const rows = await loadLeadsForExport(req);
        sendExcel(res, {
            rows: leadExportRows(rows),
            sheetName: "Leads",
            filename: stampFilename("leads", "xlsx"),
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

// GET /admin/leads/export.pdf
const exportLeadsPdf = async (req, res, next) => {
    try {
        const rows = await loadLeadsForExport(req);
        const mapped = leadExportRows(rows);
        await sendPdfTable(res, {
            title: "Leads",
            filename: stampFilename("leads", "pdf"),
            columns: [
                { header: "#", width: 24 },
                { header: "ID", width: 65 },
                { header: "Name", width: 90 },
                { header: "Phone", width: 70 },
                { header: "Status", width: 70 },
                { header: "Trip", width: 70 },
                { header: "Travel", width: 65 },
                { header: "Pickup", width: 100 },
                { header: "Drop", width: 100 },
            ],
            rows: mapped.map((r) => [
                r["Sr. No."],
                r["Unique ID"],
                r.Name,
                r.Phone,
                r.Status,
                r["Trip Type"],
                r["Travel Date"],
                r.Pickup,
                r.Drop,
            ]),
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

module.exports = {
    createLead,
    checkLeadDuplicates,
    getLeads,
    getLeadById,
    updateLead,
    deleteLead,
    changeLeadStatusEndpoint,
    getLeadActivity,
    getLeadStats,
    exportLeadsExcel,
    exportLeadsPdf,
    LEAD_SOURCES,
    LEAD_STATUSES,
};
