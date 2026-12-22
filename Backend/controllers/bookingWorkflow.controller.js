const odm = require("../db/odm");
const Lead = require("../models/Lead");
const Quotation = require("../models/Quotation");
const Booking = require("../models/Booking");
const PaymentRecord = require("../models/PaymentRecord");
const Vendor = require("../models/Vendor");
const Driver = require("../models/Driver");
const Vehicle = require("../models/Vehicle");
const { allocateUniqueId } = require("../utils/idSeries");
const {
    changeLeadStatus,
    logLeadActivity,
    calcQuotationTotals,
} = require("../utils/leadWorkflow");
const { uploadFile, isCloudinaryConfigured } = require("../config/cloudinary");
const { removeLocalFile } = require("../config/upload");
const { PAID_TO, PAYMENT_METHODS } = require("../models/PaymentRecord");
const { round2, computePaymentPlan } = require("../utils/paymentPlan");
const {
    getRazorpayInstance,
    verifyPaymentSignature,
    getRazorpayConfig,
} = require("../utils/razorpayClient");
const QRCode = require("qrcode");
const Company = require("../models/Company");
const { sendMailWithAttachment, getSmtpConfig } = require("../utils/mailer");
const {
    buildBookingConfirmMessages,
    buildAssignmentMessages,
} = require("../utils/bookingMessages");
const { calcTotalDays } = require("../utils/travelDates");
const {
    applyOtherChargesFromBody,
    pickOtherChargeItems,
} = require("../utils/otherCharges");
const { postFromPayment } = require("../services/ledger.service");
const { notifyAdmins } = require("../services/notification.service");
const {
    syncFleetAvailabilityOnAssign,
    releaseFleetIfIdle,
} = require("../utils/fleetAvailability");

const findLeadByCode = async (code) => {
    const ref = String(code || "").trim();
    if (!ref || !ref.startsWith("led_")) return null;
    return Lead.findOne({ code: ref });
};

const PRE_BOOKING_STATUSES = ["NEW", "FOLLOW_UP", "QUOTATION_SENT", "QUOTATION_ACCEPTED"];

/** Optional money: undefined = leave unchanged; ""/null = clear; else >= 0 number */
const parseOptionalMoneyField = (raw, label) => {
    if (raw === undefined) return { skip: true };
    if (raw === null || raw === "") return { skip: false, value: null };
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) {
        const err = new Error(`${label} must be a non-negative number`);
        err.status = 400;
        throw err;
    }
    return { skip: false, value: round2(n) };
};

/**
 * Driver fare at assign time is the driver's cut.
 * Company commission = trip fare (ex-GST) − driver fare. GST stays separate.
 */
const resolveFareBaseExGst = async (booking) => {
    let base = null;
    if (booking?.quotation) {
        const qid =
            booking.quotation._id ||
            (typeof booking.quotation === "object" ? null : booking.quotation);
        let q = booking.quotation?.baseFare != null ? booking.quotation : null;
        if (!q && qid) {
            const Quotation = require("../models/Quotation");
            q = await Quotation.findById(qid).select("baseFare gstAmount grandTotal").lean();
        }
        if (q) {
            if (q.baseFare != null && Number(q.baseFare) >= 0) {
                base = round2(q.baseFare);
            } else if (q.grandTotal != null) {
                base = round2(
                    Math.max(0, Number(q.grandTotal) - (Number(q.gstAmount) || 0))
                );
            }
        }
    }
    if (base == null) {
        base = round2(booking.totalAmount || 0);
    }
    return base;
};

/** Sum toll + parking + other (driver settlement add-ons from lead extras). */
const sumExtraCharges = (src = {}) =>
    round2(
        (Number(src.tollCharges) || 0) +
            (Number(src.parkingCharges) || 0) +
            (Number(src.otherCharges) || 0)
    );

/** Customer complete fare = trip price + GST − discount + toll/parking/other. */
const syncBookingCompleteFare = async (lead, booking) => {
    if (!lead || !booking) return null;
    let quote = null;
    if (lead.acceptedQuotation) {
        quote = await Quotation.findById(lead.acceptedQuotation)
            .select("baseFare gstPercent discount")
            .lean();
    }
    const baseFare =
        quote?.baseFare != null && quote.baseFare !== ""
            ? quote.baseFare
            : lead.tripPrice;
    if (baseFare == null || baseFare === "") return null;

    const totals = calcQuotationTotals({
        baseFare,
        gstPercent: quote?.gstPercent ?? lead.gstPercent ?? 0,
        discount: quote?.discount ?? 0,
        tollCharges: lead.tollCharges,
        parkingCharges: lead.parkingCharges,
        otherCharges: lead.otherCharges,
    });
    const next = round2(totals.grandTotal);
    booking.totalAmount = next;
    booking.paymentStatus = derivePaymentStatus(
        next,
        round2(booking.totalReceived || 0)
    );
    if (String(booking.collectionType || "").toUpperCase() === "HALF") {
        const pct = Number(booking.advancePercent) || 50;
        booking.requiredAdvance = round2((next * pct) / 100);
    }
    if (lead.paymentConfig) {
        lead.paymentConfig.totalAmount = next;
        if (String(lead.paymentConfig.collectionType || "").toUpperCase() === "HALF") {
            const pct = Number(lead.paymentConfig.advancePercent) || 50;
            lead.paymentConfig.requiredAdvance = round2((next * pct) / 100);
        }
    }
    return totals;
};

/**
 * Apply optional driver fare / advance; pending = fare + extras − advance.
 * `extrasSum` is toll+parking+other (from lead or request body).
 */
const applyDriverFareFields = (booking, body = {}, fareBaseExGst = null, extrasSum = 0) => {
    const fareP = parseOptionalMoneyField(body.driverFare, "Driver fare");
    const advP = parseOptionalMoneyField(
        body.driverAdvancePaid ?? body.driverAdvance,
        "Driver advance"
    );
    if (!fareP.skip) booking.driverFare = fareP.value;
    if (!advP.skip) booking.driverAdvancePaid = advP.value;

    const fare = booking.driverFare;
    const adv = booking.driverAdvancePaid;
    const extras = round2(Math.max(0, Number(extrasSum) || 0));
    if (fare == null && extras <= 0) {
        booking.driverPending = null;
    } else {
        const due = round2((fare == null ? 0 : fare) + extras);
        booking.driverPending = round2(Math.max(0, due - (adv == null ? 0 : adv)));
        // Real split: not a fixed 70/30 — whatever remains after driver fare is company commission
        const base =
            fareBaseExGst != null
                ? round2(fareBaseExGst)
                : round2(booking.totalAmount || 0);
        booking.driverShare = round2(fare == null ? 0 : fare);
        booking.companyShare = round2(Math.max(0, base - (fare == null ? 0 : fare)));
    }
};

/** Patch lead toll/parking/other when provided on assign / fleet-fare body. */
const applyLeadExtraCharges = (lead, body = {}) => {
    if (!lead || !body || typeof body !== "object") return false;
    let changed = false;
    for (const key of ["tollCharges", "parkingCharges"]) {
        if (body[key] === undefined) continue;
        const p = parseOptionalMoneyField(body[key], key);
        if (p.skip) continue;
        lead[key] = p.value;
        changed = true;
    }
    if (body.otherChargeItems !== undefined || body.otherCharges !== undefined) {
        applyOtherChargesFromBody(lead, body, { allowNull: true });
        changed = true;
    }
    return changed;
};

/** Attach assigned driver/vendor onto payment for accounts visibility */
const resolvePaymentFleet = async (lead) => {
    const out = {
        driver: null,
        vendor: null,
        driverName: "",
        driverPhone: "",
        vendorName: "",
    };
    if (!lead?.booking) return out;
    const booking = await Booking.findById(lead.booking)
        .populate("driver", "name phone code")
        .populate("vendor", "name code")
        .lean();
    if (!booking) return out;
    if (booking.driver) {
        out.driver = booking.driver._id || booking.driver;
        out.driverName = booking.driver.name || "";
        out.driverPhone = booking.driver.phone || "";
    }
    if (booking.vendor) {
        out.vendor = booking.vendor._id || booking.vendor;
        out.vendorName = booking.vendor.name || "";
    }
    return out;
};

const PAYMENT_EDIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour

const toPublicPaymentRecord = (r) => {
    if (!r) return null;
    const obj = typeof r.toObject === "function" ? r.toObject() : { ...r };
    const recordedBy =
        obj.recordedBy && typeof obj.recordedBy === "object"
            ? {
                  id: String(obj.recordedBy._id || obj.recordedBy.id || ""),
                  name: obj.recordedBy.name || "",
                  email: obj.recordedBy.email || "",
              }
            : obj.recordedBy
              ? { id: String(obj.recordedBy), name: "", email: "" }
              : null;
    const note = String(obj.notes || "");
    const typeMatch = note.match(/^\[(FULL|HALF|PARTIAL|ADVANCE)\]\s*/i);
    const paymentType = typeMatch ? String(typeMatch[1]).toUpperCase() : "";
    const notesClean = typeMatch ? note.slice(typeMatch[0].length).trim() : note;
    return {
        id: String(obj._id || obj.id || ""),
        amount: obj.amount,
        paidTo: obj.paidTo || "",
        paymentMethod: obj.paymentMethod || "",
        paymentType,
        transactionReference: obj.transactionReference || "",
        paymentDate: obj.paymentDate || null,
        notes: notesClean,
        notesRaw: note,
        recordedBy,
        createdAt: obj.createdAt || null,
        updatedAt: obj.updatedAt || null,
        isVoid: Boolean(obj.isVoid),
        driverName: obj.driverName || "",
        vendorName: obj.vendorName || "",
        proof: obj.proof || null,
    };
};

const canEditPaymentRecord = (user, record) => {
    if (!user || !record || record.isVoid) return false;
    if (user.isSuperAdmin || String(user.role || "").toUpperCase() === "ADMIN") {
        return true;
    }
    const createdAt = record.createdAt ? new Date(record.createdAt).getTime() : 0;
    if (!createdAt) return false;
    const withinHour = Date.now() - createdAt <= PAYMENT_EDIT_WINDOW_MS;
    if (!withinHour) return false;
    const recorderId = String(
        record.recordedBy?._id || record.recordedBy?.id || record.recordedBy || ""
    );
    const userId = String(user._id || user.id || "");
    return Boolean(recorderId && userId && recorderId === userId);
};

/** Fare cap for payments — booking total, else paymentConfig / quotation. */
const resolveLeadPaymentCap = async (lead) => {
    if (lead?.booking) {
        const booking = await Booking.findById(lead.booking).select("totalAmount").lean();
        if (booking && Number(booking.totalAmount) > 0) {
            return round2(booking.totalAmount);
        }
    }
    if (lead?.paymentConfig?.totalAmount > 0) {
        return round2(lead.paymentConfig.totalAmount);
    }
    if (lead?.acceptedQuotation) {
        const q = await Quotation.findById(lead.acceptedQuotation).select("grandTotal").lean();
        if (q && Number(q.grandTotal) > 0) return round2(q.grandTotal);
    }
    return 0;
};

/**
 * Block overpayment: existing (non-void) + this amount must not exceed fare.
 * excludePaymentId — when editing, ignore that row's old amount.
 */
const assertPaymentWithinFare = async (lead, amount, excludePaymentId = null) => {
    const cap = await resolveLeadPaymentCap(lead);
    if (!(cap > 0)) return { ok: true, cap: 0 };

    const filter = { lead: lead._id, isVoid: false };
    if (excludePaymentId) filter._id = { $ne: excludePaymentId };
    const rows = await PaymentRecord.find(filter).select("amount").lean();
    const already = round2(rows.reduce((s, r) => s + (Number(r.amount) || 0), 0));
    const nextTotal = round2(already + amount);
    if (nextTotal > cap + 0.01) {
        const remaining = round2(Math.max(0, cap - already));
        const err = new Error(
            `Payment exceeds final fare ₹${cap}. Already paid ₹${already}, max more ₹${remaining}`
        );
        err.status = 400;
        err.data = { fare: cap, alreadyPaid: already, remaining, attempted: amount };
        throw err;
    }
    return { ok: true, cap, already, remaining: round2(Math.max(0, cap - already)) };
};

const sumPayments = async (leadId) => {
    const rows = await PaymentRecord.find({ lead: leadId, isVoid: false })
        .populate("recordedBy", "name email")
        .sort({ paymentDate: -1, createdAt: -1 });
    let companyReceived = 0;
    let driverReceived = 0;
    for (const r of rows) {
        if (r.paidTo === "COMPANY") companyReceived += r.amount;
        if (r.paidTo === "DRIVER") driverReceived += r.amount;
    }
    return {
        companyReceived: round2(companyReceived),
        driverReceived: round2(driverReceived),
        totalReceived: round2(companyReceived + driverReceived),
        records: rows,
    };
};

const derivePaymentStatus = (total, received) => {
    if (received <= 0) return "UNPAID";
    if (received + 0.001 >= total) return "PAID";
    return "PARTIALLY_PAID";
};

const approveCustomer = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        if (!PRE_BOOKING_STATUSES.includes(lead.status)) {
            return res.status(400).json({
                success: false,
                message: "Customer approval is available after quotation workflow",
            });
        }

        let quotation = null;
        if (req.body?.quotationId) {
            quotation = await Quotation.findOne({
                _id: req.body.quotationId,
                lead: lead._id,
                isDeleted: false,
            });
        } else if (lead.acceptedQuotation) {
            quotation = await Quotation.findById(lead.acceptedQuotation);
        } else {
            quotation = await Quotation.findOne({
                lead: lead._id,
                isActiveAccepted: true,
                isDeleted: false,
            });
        }

        if (!quotation) {
            return res.status(400).json({
                success: false,
                message: "Select / accept a quotation before proceeding to booking",
            });
        }

        await Quotation.updateMany(
            { lead: lead._id, _id: { $ne: quotation._id } },
            { $set: { isActiveAccepted: false } }
        );
        if (quotation.status !== "ACCEPTED") {
            quotation.status = "ACCEPTED";
            quotation.acceptedAt = new Date();
        }
        quotation.isActiveAccepted = true;
        await quotation.save();

        lead.customerApproved = true;
        lead.customerApprovedAt = new Date();
        lead.customerApprovedBy = req.user?._id || null;
        lead.acceptedQuotation = quotation._id;

        const prevStatus = lead.status;
        if (prevStatus !== "QUOTATION_ACCEPTED" && prevStatus !== "UNASSIGNED") {
            await changeLeadStatus(lead, "QUOTATION_ACCEPTED", {
                userId: req.user?._id,
                actor: req.user,
                viaAccept: true,
                reason: "Customer / quotation approved",
                meta: { quotationId: quotation._id },
            });
        } else {
            await lead.save();
        }

        await logLeadActivity({
            leadId: lead._id,
            type: "BOOKING",
            title: "Customer approved — proceed to booking",
            message: `Status: ${prevStatus} → ${lead.status}`,
            previousStatus: prevStatus,
            newStatus: lead.status,
            meta: { quotationId: quotation._id },
            userId: req.user?._id,
        });

        res.status(200).json({
            success: true,
            data: {
                customerApproved: true,
                acceptedQuotation: quotation._id,
                leadStatus: lead.status,
            },
            message: "Customer approved",
        });
    } catch (error) {
        next(error);
    }
};

const saveFinalTripDetails = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        if (!lead.customerApproved) {
            return res.status(400).json({
                success: false,
                message: "Customer approval required before final trip details",
            });
        }

        const body = req.body || {};
        const same =
            body.locationsSameAsLead === true ||
            String(body.locationsSameAsLead).toLowerCase() === "yes" ||
            String(body.locationsSameAsLead) === "1";

        const pickup = same
            ? lead.pickupLocation
            : String(body.pickupAddress || "").trim();
        const drop = same ? lead.dropLocation : String(body.dropAddress || "").trim();
        if (!pickup || !drop) {
            return res.status(400).json({
                success: false,
                message: "Pickup and drop addresses are required",
            });
        }

        const travelDate = body.travelDate
            ? new Date(body.travelDate)
            : lead.travelDate;
        if (!travelDate || Number.isNaN(travelDate.getTime())) {
            return res.status(400).json({ success: false, message: "Valid travel date required" });
        }

        const travelEndDate = body.travelEndDate
            ? new Date(body.travelEndDate)
            : lead.travelEndDate || null;
        lead.finalTrip = {
            locationsSameAsLead: same,
            pickupAddress: pickup,
            dropAddress: drop,
            travelDate,
            travelEndDate,
            pickupTime: String(body.pickupTime || lead.travelTime || "").trim(),
            travelType: String(body.travelType || "").trim(),
            vehicleType: String(body.vehicleType || "").trim(),
            totalDays: calcTotalDays(
                travelDate,
                travelEndDate,
                body.totalDays || lead.totalDays || 1
            ),
            specialNotes: String(body.specialNotes || lead.remark || "").trim(),
            verifiedAt: new Date(),
            verifiedBy: req.user?._id || null,
        };
        await lead.save();

        await logLeadActivity({
            leadId: lead._id,
            type: "BOOKING",
            title: "Final trip details verified",
            meta: { finalTrip: lead.finalTrip },
            userId: req.user?._id,
        });

        res.status(200).json({
            success: true,
            data: lead.finalTrip,
            message: "Final trip details saved",
        });
    } catch (error) {
        next(error);
    }
};

const uploadLeadDocument = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const file = req.file || req.files?.document?.[0] || req.files?.file?.[0];
        if (!file) {
            return res.status(400).json({ success: false, message: "Document file is required" });
        }

        const name = String(req.body?.documentName || req.body?.name || file.originalname || "Document").trim();

        if (!isCloudinaryConfigured()) {
            removeLocalFile(file);
            return res.status(500).json({
                success: false,
                message: "Cloudinary is not configured for document uploads",
            });
        }

        let media;
        try {
            const uploaded = await uploadFile(file.path, {
                folder: "taxi/lead-documents",
                mimeType: file.mimetype,
            });
            media = {
                name,
                url: uploaded.url,
                publicId: uploaded.publicId,
                resourceType: uploaded.resourceType,
                originalName: file.originalname,
                mimeType: file.mimetype,
                size: file.size,
                uploadedAt: new Date(),
                uploadedBy: req.user?._id || null,
            };
        } finally {
            removeLocalFile(file);
        }

        lead.documents = lead.documents || [];
        lead.documents.push(media);
        await lead.save();

        await logLeadActivity({
            leadId: lead._id,
            type: "DOCUMENT",
            title: "Document uploaded",
            message: name,
            userId: req.user?._id,
        });

        res.status(201).json({
            success: true,
            data: media,
            message: "Document uploaded",
        });
    } catch (error) {
        next(error);
    }
};

const configurePayment = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        if (!lead.customerApproved || !lead.acceptedQuotation) {
            return res.status(400).json({
                success: false,
                message: "Accept quotation and approve customer before payment config",
            });
        }
        if (!lead.finalTrip?.verifiedAt) {
            return res.status(400).json({
                success: false,
                message: "Verify final trip details before payment configuration",
            });
        }

        const quotation = await Quotation.findById(lead.acceptedQuotation);
        if (!quotation) {
            return res.status(400).json({ success: false, message: "Accepted quotation missing" });
        }

        const plan = computePaymentPlan(quotation.grandTotal, req.body || {});
        lead.paymentConfig = plan;
        await lead.save();

        await logLeadActivity({
            leadId: lead._id,
            type: "PAYMENT",
            title: "Payment mode configured",
            message: plan.paymentMode,
            meta: plan,
            userId: req.user?._id,
        });

        const sums = await sumPayments(lead._id);
        res.status(200).json({
            success: true,
            data: { ...plan, ...sums, paymentStatus: derivePaymentStatus(plan.totalAmount, sums.totalReceived) },
            message: "Payment configuration saved",
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

const recordPayment = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        const allowAnySideEarly =
            req.body?.allowAnySide === true ||
            req.body?.allowAnySide === "true" ||
            req.body?.allowAnySide === "1";
        if (!lead.paymentConfig) {
            if (allowAnySideEarly && lead.booking) {
                lead.paymentConfig = {
                    paymentMode: "COMPANY",
                    collectionType: "FULL",
                    advancePercent: 100,
                    companyPercent: 100,
                    driverPercent: 0,
                    companyCollectionType: "FULL",
                    driverCollectionType: "FULL",
                };
                await lead.save();
            } else {
                return res.status(400).json({
                    success: false,
                    message: "Configure payment mode before recording payments",
                });
            }
        }

        const amount = round2(req.body?.amount);
        if (!(amount > 0)) {
            return res.status(400).json({ success: false, message: "Valid payment amount required" });
        }
        const paidTo = String(req.body?.paidTo || "").toUpperCase();
        if (!PAID_TO.includes(paidTo)) {
            return res.status(400).json({
                success: false,
                message: `paidTo must be ${PAID_TO.join(" or ")}`,
            });
        }
        const paymentMethod = String(req.body?.paymentMethod || "").toUpperCase();
        if (!PAYMENT_METHODS.includes(paymentMethod)) {
            return res.status(400).json({
                success: false,
                message: `paymentMethod must be one of: ${PAYMENT_METHODS.join(", ")}`,
            });
        }

        const allowAnySide =
            req.body?.allowAnySide === true ||
            req.body?.allowAnySide === "true" ||
            req.body?.allowAnySide === "1";
        const mode = lead.paymentConfig.paymentMode;
        if (!allowAnySide) {
            if (mode === "COMPANY" && paidTo !== "COMPANY") {
                return res.status(400).json({
                    success: false,
                    message: "Payments must go to COMPANY for this plan",
                });
            }
            if (mode === "DRIVER" && paidTo !== "DRIVER") {
                return res.status(400).json({
                    success: false,
                    message: "Payments must go to DRIVER for this plan",
                });
            }
        }

        let proof = {};
        const file = req.file || req.files?.proof?.[0];
        if (file) {
            if (!isCloudinaryConfigured()) {
                removeLocalFile(file);
                return res.status(500).json({
                    success: false,
                    message: "Cloudinary is not configured for payment proof",
                });
            }
            try {
                const uploaded = await uploadFile(file.path, {
                    folder: "taxi/payment-proofs",
                    mimeType: file.mimetype,
                });
                proof = {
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
        }

        const fleet = await resolvePaymentFleet(lead);
        // Accounts / manual: allow picking any registered driver when paidTo=DRIVER
        if (paidTo === "DRIVER" && (req.body?.driverId || req.body?.driverCode)) {
            const dId = String(req.body.driverId || "").trim();
            const dCode = String(req.body.driverCode || "").trim();
            let d = null;
            if (/^[a-f\d]{24}$/i.test(dId)) {
                d = await Driver.findById(dId).select("name phone");
            } else if (dCode) {
                d = await Driver.findOne({
                    $or: [{ code: dCode }, { uniqueId: dCode.toUpperCase() }],
                }).select("name phone");
            }
            if (d) {
                fleet.driver = d._id;
                fleet.driverName = d.name || "";
                fleet.driverPhone = d.phone || "";
            }
        }

        const paymentType = String(req.body?.paymentType || "")
            .trim()
            .toUpperCase();
        const baseNotes = String(req.body?.notes || "").trim();
        const notes =
            paymentType && ["FULL", "HALF", "PARTIAL", "ADVANCE"].includes(paymentType)
                ? `[${paymentType}]${baseNotes ? ` ${baseNotes}` : ""}`
                : baseNotes;

        await assertPaymentWithinFare(lead, amount);

        const record = await PaymentRecord.create({
            lead: lead._id,
            booking: lead.booking || null,
            amount,
            paidTo,
            driver: fleet.driver,
            vendor: fleet.vendor,
            driverName: fleet.driverName,
            driverPhone: fleet.driverPhone,
            vendorName: fleet.vendorName,
            paymentMethod,
            transactionReference: String(req.body?.transactionReference || "").trim(),
            paymentDate: req.body?.paymentDate ? new Date(req.body.paymentDate) : new Date(),
            notes,
            proof,
            recordedBy: req.user?._id || null,
        });

        await postFromPayment(
            { ...record.toObject(), lead: { _id: lead._id, name: lead.name || "" } },
            req.user?._id || null
        );

        await logLeadActivity({
            leadId: lead._id,
            type: "PAYMENT",
            title: `Payment recorded — ${paidTo}`,
            message: fleet.driverName
                ? `₹${amount}${paidTo === "DRIVER" ? ` → ${fleet.driverName}` : ""}`
                : `₹${amount}`,
            meta: {
                paymentId: record._id,
                driverId: fleet.driver,
                driverName: fleet.driverName,
                vendorName: fleet.vendorName,
            },
            userId: req.user?._id,
        });

        await notifyAdmins("PAYMENTS", {
            title: `Payment ₹${amount} → ${paidTo}`,
            message: `${lead.uniqueId || lead.code} — ${lead.name || ""} · ${paymentMethod}${
                paidTo === "DRIVER" && fleet.driverName ? ` · ${fleet.driverName}` : ""
            }`,
            link: `/leads/${lead.code}?tab=booking`,
            meta: { paymentId: record._id, paidTo, amount },
            excludeUserId: req.user?._id,
        });

        const summary = await getPaymentSummaryData(lead);
        await syncBookingPayments(lead, summary);
        res.status(201).json({
            success: true,
            data: { record, summary },
            message: "Payment recorded",
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({
                success: false,
                message: error.message,
                data: error.data || undefined,
            });
        }
        next(error);
    }
};

const getPaymentSummaryData = async (lead) => {
    const plan = lead.paymentConfig || {};
    const sums = await sumPayments(lead._id);
    let total = round2(plan.totalAmount || 0);
    let companyShare = round2(plan.companyShare || 0);
    let driverShare = round2(plan.driverShare || 0);

    if (lead.booking) {
        const booking = await Booking.findById(lead.booking).lean();
        if (booking) {
            total = round2(booking.totalAmount || total);
            companyShare = round2(booking.companyShare || companyShare);
            driverShare = round2(booking.driverShare || driverShare);
        }
    }

    const companyPending = round2(companyShare - sums.companyReceived);
    const driverPending = round2(driverShare - sums.driverReceived);
    return {
        ...plan,
        totalAmount: total,
        companyShare,
        driverShare,
        companyReceived: sums.companyReceived,
        driverReceived: sums.driverReceived,
        totalReceived: sums.totalReceived,
        companyPending: Math.max(0, companyPending),
        driverPending: Math.max(0, driverPending),
        totalPending: Math.max(0, round2(total - sums.totalReceived)),
        paymentStatus: derivePaymentStatus(total, sums.totalReceived),
        fullyPaid: sums.totalReceived + 0.001 >= total,
        requiredAdvanceMet:
            plan.paymentMode === "BOTH"
                ? sums.companyReceived + 0.001 >= (plan.companyRequiredAdvance || 0)
                : sums.companyReceived + 0.001 >= (plan.companyRequiredAdvance || 0) &&
                  sums.driverReceived + 0.001 >= (plan.driverRequiredAdvance || 0) &&
                  sums.totalReceived + 0.001 >= (plan.requiredAdvance || 0),
        records: (sums.records || []).map(toPublicPaymentRecord),
    };
};

/** PATCH payment entry — staff: within 1h of create; admin anytime */
const updatePaymentRecord = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }
        const paymentId = req.params.paymentId;
        if (!odm.Types.ObjectId.isValid(paymentId)) {
            return res.status(400).json({ success: false, message: "Invalid payment id" });
        }
        const record = await PaymentRecord.findOne({
            _id: paymentId,
            lead: lead._id,
        }).populate("recordedBy", "name email");
        if (!record) {
            return res.status(404).json({ success: false, message: "Payment entry not found" });
        }
        if (record.isVoid) {
            return res.status(400).json({
                success: false,
                message: "Voided payment cannot be edited",
            });
        }
        if (!canEditPaymentRecord(req.user, record)) {
            const createdAt = record.createdAt ? new Date(record.createdAt).getTime() : 0;
            const withinHour =
                createdAt && Date.now() - createdAt <= PAYMENT_EDIT_WINDOW_MS;
            return res.status(403).json({
                success: false,
                message: withinHour
                    ? "Only the person who created this entry can edit it within 1 hour"
                    : "Edit window (1 hour) expired — only admin can edit now",
            });
        }

        const body = req.body || {};
        let nextAmount = record.amount;
        if (body.amount != null && body.amount !== "") {
            const amount = round2(body.amount);
            if (!(amount > 0)) {
                return res.status(400).json({
                    success: false,
                    message: "Valid payment amount required",
                });
            }
            nextAmount = amount;
        }
        await assertPaymentWithinFare(lead, nextAmount, record._id);
        record.amount = nextAmount;

        if (body.paidTo != null && body.paidTo !== "") {
            const paidTo = String(body.paidTo).toUpperCase();
            if (!PAID_TO.includes(paidTo)) {
                return res.status(400).json({
                    success: false,
                    message: `paidTo must be ${PAID_TO.join(" or ")}`,
                });
            }
            record.paidTo = paidTo;
        }
        if (body.paymentMethod != null && body.paymentMethod !== "") {
            const paymentMethod = String(body.paymentMethod).toUpperCase();
            if (!PAYMENT_METHODS.includes(paymentMethod)) {
                return res.status(400).json({
                    success: false,
                    message: `paymentMethod must be one of: ${PAYMENT_METHODS.join(", ")}`,
                });
            }
            record.paymentMethod = paymentMethod;
        }
        if (body.transactionReference != null) {
            record.transactionReference = String(body.transactionReference || "").trim();
        }
        if (body.paymentDate != null && body.paymentDate !== "") {
            const d = new Date(body.paymentDate);
            if (Number.isNaN(d.getTime())) {
                return res.status(400).json({ success: false, message: "Invalid payment date" });
            }
            record.paymentDate = d;
        }

        const paymentType = String(body.paymentType || "")
            .trim()
            .toUpperCase();
        const baseNotes =
            body.notes != null
                ? String(body.notes || "").trim()
                : String(record.notes || "")
                      .replace(/^\[(FULL|HALF|PARTIAL|ADVANCE)\]\s*/i, "")
                      .trim();
        if (body.notes != null || body.paymentType != null) {
            record.notes =
                paymentType && ["FULL", "HALF", "PARTIAL", "ADVANCE"].includes(paymentType)
                    ? `[${paymentType}]${baseNotes ? ` ${baseNotes}` : ""}`
                    : baseNotes;
        }

        await record.save();

        await logLeadActivity({
            leadId: lead._id,
            type: "PAYMENT",
            title: "Payment entry updated",
            message: `₹${record.amount} · ${record.paidTo} · ${record.paymentMethod}`,
            meta: { paymentId: record._id },
            userId: req.user?._id,
        });

        const summary = await getPaymentSummaryData(lead);
        await syncBookingPayments(lead, summary);

        res.status(200).json({
            success: true,
            data: {
                payment: toPublicPaymentRecord(record),
                summary,
            },
            message: "Payment entry updated",
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({
                success: false,
                message: error.message,
                data: error.data || undefined,
            });
        }
        next(error);
    }
};

const syncBookingPayments = async (lead, summary) => {
    if (!lead?.booking) return null;
    return Booking.findByIdAndUpdate(
        lead.booking,
        {
            $set: {
                companyReceived: summary.companyReceived,
                driverReceived: summary.driverReceived,
                totalReceived: summary.totalReceived,
                paymentStatus: summary.paymentStatus,
            },
        },
        { returnDocument: "after" }
    );
};

const getPaymentSummary = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        const summary = await getPaymentSummaryData(lead);
        const records = (summary.records || []).map((r) => {
            const createdAt = r.createdAt ? new Date(r.createdAt).getTime() : 0;
            const withinHour =
                createdAt > 0 && Date.now() - createdAt <= PAYMENT_EDIT_WINDOW_MS;
            return {
                ...r,
                canEdit: canEditPaymentRecord(req.user, {
                    ...r,
                    recordedBy: r.recordedBy?.id || r.recordedBy,
                    isVoid: r.isVoid,
                    createdAt: r.createdAt,
                }),
                editWindowOpen: withinHour,
            };
        });
        res.status(200).json({
            success: true,
            data: { ...summary, records },
        });
    } catch (error) {
        next(error);
    }
};

const buildBookingPayload = ({
    lead,
    quotation,
    plan,
    summary,
    uniqueId,
    userId,
}) => {
    const ft = lead.finalTrip;
    return {
        uniqueId,
        lead: lead._id,
        quotation: quotation._id,
        status: "CONFIRMED",
        customerName: quotation.customerName,
        customerPhone: quotation.customerPhone,
        customerEmail: quotation.customerEmail || lead.email || "",
        travelDate: ft.travelDate,
        travelEndDate: ft.travelEndDate || null,
        pickupTime: ft.pickupTime,
        pickupAddress: ft.pickupAddress,
        dropAddress: ft.dropAddress,
        locationsSameAsLead: ft.locationsSameAsLead,
        travelType: ft.travelType || quotation.travelType,
        vehicleType: ft.vehicleType || quotation.vehicleType,
        totalDays: calcTotalDays(ft.travelDate, ft.travelEndDate, ft.totalDays || 1),
        specialNotes: ft.specialNotes || "",
        totalAmount: plan.totalAmount,
        paymentMode: plan.paymentMode,
        collectionType: plan.collectionType || "FULL",
        advancePercent: plan.advancePercent || 50,
        requiredAdvance: plan.requiredAdvance || 0,
        companyPercent: plan.companyPercent || 0,
        driverPercent: plan.driverPercent || 0,
        companyShare: plan.companyShare || 0,
        driverShare: plan.driverShare || 0,
        companyCollectionType: plan.companyCollectionType || "",
        driverCollectionType: plan.driverCollectionType || "",
        companyAdvancePercent: plan.companyAdvancePercent || 50,
        driverAdvancePercent: plan.driverAdvancePercent || 50,
        companyRequiredAdvance: plan.companyRequiredAdvance || 0,
        driverRequiredAdvance: plan.driverRequiredAdvance || 0,
        companyReceived: summary.companyReceived,
        driverReceived: summary.driverReceived,
        totalReceived: summary.totalReceived,
        paymentStatus: summary.paymentStatus,
        documents: (lead.documents || []).map((d) => ({
            key: "document",
            name: d.name,
            url: d.url,
            publicId: d.publicId,
            resourceType: d.resourceType,
            originalName: d.originalName,
            mimeType: d.mimeType,
            size: d.size,
            uploadedAt: d.uploadedAt,
            uploadedBy: d.uploadedBy,
        })),
        assignmentStatus: "UNASSIGNED",
        vendor: null,
        driver: null,
        vehicle: null,
        confirmedAt: new Date(),
        confirmedBy: userId || null,
        createdBy: userId || null,
    };
};

const getCompanyDoc = async () => {
    try {
        return await Company.findOne({ key: "default" }).lean();
    } catch {
        return null;
    }
};

const sendBookingConfirmEmail = async ({ booking, payments = [] }) => {
    const to = String(booking.customerEmail || "").trim().toLowerCase();
    if (!to) {
        return { sent: false, reason: "Customer email missing" };
    }
    const smtp = await getSmtpConfig();
    if (!smtp.configured) {
        return { sent: false, reason: "Email not configured" };
    }
    const company = await getCompanyDoc();
    const msgs = buildBookingConfirmMessages({
        companyName: company?.name || "",
        companyPhone: company?.phone || "",
        companyEmail: company?.email || "",
        customerName: booking.customerName,
        bookingNo: booking.uniqueId || booking.code,
        travelDate: booking.travelDate,
        travelEndDate: booking.travelEndDate,
        pickupAddress: booking.pickupAddress,
        dropAddress: booking.dropAddress,
        vehicleType: booking.vehicleType,
        totalAmount: booking.totalAmount,
        totalReceived: booking.totalReceived,
        totalPending: round2(booking.totalAmount - booking.totalReceived),
        paymentStatus: booking.paymentStatus,
        payments: payments.map((p) => ({
            amount: p.amount,
            paymentMethod: p.paymentMethod,
            transactionReference: p.transactionReference,
            paidTo: p.paidTo,
        })),
    });
    const info = await sendMailWithAttachment({
        to,
        subject: msgs.emailSubject,
        text: msgs.email,
    });
    return { sent: true, messageId: info.messageId || "", to };
};

const confirmBooking = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }

        if (lead.booking) {
            return res.status(409).json({
                success: false,
                message: "Booking already confirmed for this lead",
            });
        }
        if (!PRE_BOOKING_STATUSES.includes(lead.status)) {
            return res.status(400).json({
                success: false,
                message:
                    "Lead must be NEW / FOLLOW_UP / QUOTATION_SENT / QUOTATION_ACCEPTED before confirmation",
            });
        }
        if (!lead.customerApproved || !lead.acceptedQuotation) {
            return res.status(400).json({
                success: false,
                message: "Customer approval and accepted quotation are required",
            });
        }
        if (!lead.finalTrip?.verifiedAt) {
            return res.status(400).json({
                success: false,
                message: "Final trip details must be verified",
            });
        }
        if (!lead.paymentConfig) {
            return res.status(400).json({
                success: false,
                message: "Payment configuration is required",
            });
        }

        const summary = await getPaymentSummaryData(lead);
        const requireAdvance = process.env.REQUIRE_ADVANCE_ON_CONFIRM === "true";
        if (requireAdvance && !summary.requiredAdvanceMet) {
            return res.status(400).json({
                success: false,
                message: "Required advance has not been received",
                data: summary,
            });
        }

        const quotation = await Quotation.findById(lead.acceptedQuotation);
        if (!quotation || !quotation.isActiveAccepted) {
            return res.status(400).json({
                success: false,
                message: "Active accepted quotation is required",
            });
        }

        // Atomic claim — prevents duplicate booking on concurrent confirms
        const claimed = await Lead.findOneAndUpdate(
            { _id: lead._id, booking: null, status: lead.status },
            { $set: { status: "UNASSIGNED" } },
            { returnDocument: "after" }
        );
        if (!claimed) {
            return res.status(409).json({
                success: false,
                message: "Booking already confirmed or lead status changed",
            });
        }

        const uniqueId = await allocateUniqueId("booking");
        const plan = lead.paymentConfig;
        const prevStatus = lead.status;
        let booking;

        try {
            booking = await Booking.create(
                buildBookingPayload({
                    lead,
                    quotation,
                    plan,
                    summary,
                    uniqueId,
                    userId: req.user?._id,
                })
            );
        } catch (createErr) {
            // Roll back status claim if booking insert fails
            await Lead.updateOne(
                { _id: lead._id, status: "UNASSIGNED", booking: null },
                { $set: { status: prevStatus } }
            );
            throw createErr;
        }

        await PaymentRecord.updateMany(
            { lead: lead._id, booking: null },
            { $set: { booking: booking._id } }
        );

        await Lead.updateOne(
            { _id: lead._id },
            { $set: { booking: booking._id, status: "UNASSIGNED" } }
        );

        const payments = await PaymentRecord.find({
            lead: lead._id,
            isVoid: false,
        }).sort({ paymentDate: -1 });

        await logLeadActivity({
            leadId: lead._id,
            type: "STATUS_CHANGE",
            title: `Status: ${prevStatus} → UNASSIGNED`,
            message: "Booking confirmed — awaiting fleet assignment",
            previousStatus: prevStatus,
            newStatus: "UNASSIGNED",
            reason: "Booking confirmed",
            meta: { bookingId: booking._id, uniqueId },
            userId: req.user?._id,
        });
        await logLeadActivity({
            leadId: lead._id,
            type: "BOOKING",
            title: "Booking confirmed",
            message: uniqueId,
            meta: {
                bookingId: booking._id,
                uniqueId,
                totalAmount: booking.totalAmount,
                totalReceived: booking.totalReceived,
                paymentStatus: booking.paymentStatus,
                paymentCount: payments.length,
            },
            userId: req.user?._id,
        });

        let confirmEmail = { sent: false };
        try {
            confirmEmail = await sendBookingConfirmEmail({ booking, payments });
            await logLeadActivity({
                leadId: lead._id,
                type: "BOOKING",
                title: confirmEmail.sent
                    ? "Booking confirmation email sent"
                    : "Booking confirmation email skipped",
                message: confirmEmail.sent
                    ? confirmEmail.to
                    : confirmEmail.reason || "Not sent",
                meta: confirmEmail,
                userId: req.user?._id,
            });
        } catch (mailErr) {
            confirmEmail = { sent: false, reason: mailErr.message || "Email failed" };
            await logLeadActivity({
                leadId: lead._id,
                type: "BOOKING",
                title: "Booking confirmation email failed",
                message: confirmEmail.reason,
                meta: confirmEmail,
                userId: req.user?._id,
            });
        }

        await notifyAdmins("BOOKINGS", {
            title: "Booking confirmed",
            message: `${booking.uniqueId || booking.code} — ${lead.name || lead.uniqueId || ""}`,
            link: `/leads/${lead.code}?tab=booking`,
            meta: { bookingId: booking._id, leadCode: lead.code },
            excludeUserId: req.user?._id,
        });
        await notifyAdmins("LEADS", {
            title: "Lead → UNASSIGNED",
            message: `${lead.uniqueId || lead.code} — booking confirmed`,
            link: `/leads/${lead.code}?tab=booking`,
            meta: { leadCode: lead.code, status: "UNASSIGNED" },
            excludeUserId: req.user?._id,
        });

        res.status(201).json({
            success: true,
            data: {
                booking,
                payments,
                confirmEmail,
                paymentSummary: {
                    totalAmount: booking.totalAmount,
                    totalReceived: booking.totalReceived,
                    totalPending: round2(booking.totalAmount - booking.totalReceived),
                    companyPending: round2(booking.companyShare - booking.companyReceived),
                    driverPending: round2(booking.driverShare - booking.driverReceived),
                    paymentStatus: booking.paymentStatus,
                },
            },
            message: "Booking confirmed — lead moved to Unassigned",
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Duplicate booking prevented",
            });
        }
        next(error);
    }
};

const resolveByCodeOrId = async (Model, ref, label) => {
    const value = String(ref || "").trim();
    if (!value) {
        const err = new Error(`${label} is required`);
        err.status = 400;
        throw err;
    }
    let doc = null;
    if (value.match(/^[a-f\d]{24}$/i)) {
        doc = await Model.findById(value);
    }
    if (!doc) {
        doc = await Model.findOne({ code: value });
    }
    if (!doc && Model.modelName === "Vehicle") {
        doc = await Model.findOne({ vehicleNumber: value.toUpperCase() });
    }
    if (!doc) {
        const err = new Error(`${label} not found`);
        err.status = 404;
        throw err;
    }
    return doc;
};

/** POST /admin/leads/:code/assign-fleet */
const assignFleet = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }
        if (!lead.booking) {
            return res.status(400).json({
                success: false,
                message: "Confirm booking before assigning vendor / driver / vehicle",
            });
        }

        const allowStatuses = ["UNASSIGNED", "ASSIGNED", "CONFIRMED", "TRIP_STARTED"];
        if (!allowStatuses.includes(lead.status)) {
            return res.status(400).json({
                success: false,
                message:
                    "Fleet can be changed only before trip complete (Unassigned / Assigned)",
            });
        }

        const bookingPreview = await Booking.findById(lead.booking).select(
            "driver assignmentStatus"
        );
        const isReassign =
            Boolean(bookingPreview?.driver) &&
            (bookingPreview?.assignmentStatus === "ASSIGNED" ||
                lead.status === "ASSIGNED" ||
                lead.status === "TRIP_STARTED");
        const changeReason = String(req.body?.changeReason || req.body?.reason || "").trim();
        if (isReassign && changeReason.length < 3) {
            return res.status(400).json({
                success: false,
                message: "Reason required to change vendor / driver / vehicle after assignment",
            });
        }

        const vendorRaw = String(req.body?.vendorCode || req.body?.vendor || "").trim();
        const isOtherVendor = ["", "other", "__other__", "none", "unassigned"].includes(
            vendorRaw.toLowerCase()
        );
        const vendor = isOtherVendor
            ? null
            : await resolveByCodeOrId(Vendor, vendorRaw, "Vendor");
        const driver = await resolveByCodeOrId(
            Driver,
            req.body?.driverCode || req.body?.driver,
            "Driver"
        );
        const vehicle = await resolveByCodeOrId(
            Vehicle,
            req.body?.vehicleCode || req.body?.vehicle || req.body?.vehicleNumber,
            "Vehicle"
        );
        await vehicle.populate("category", "name");
        const assignedVehicleType = String(
            vehicle.category?.name || vehicle.makerModel || ""
        ).trim();

        if (driver.status === "INACTIVE") {
            return res.status(400).json({ success: false, message: "Driver is inactive" });
        }
        if (vehicle.status && vehicle.status !== "ACTIVE") {
            return res.status(400).json({
                success: false,
                message: `Vehicle status is ${vehicle.status}`,
            });
        }

        const driverVendorId = driver.vendor ? String(driver.vendor._id || driver.vendor) : "";
        const vehicleVendorId = vehicle.vendor
            ? String(vehicle.vendor._id || vehicle.vendor)
            : "";
        if (isOtherVendor) {
            if (driverVendorId) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Selected driver belongs to a vendor — pick that vendor, or choose a single (unassigned) driver under Other",
                });
            }
            if (vehicleVendorId) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Selected vehicle belongs to a vendor — pick that vendor, or choose an unassigned vehicle under Other",
                });
            }
        } else {
            const selectedVendorId = String(vendor._id);
            if (!driverVendorId || driverVendorId !== selectedVendorId) {
                return res.status(400).json({
                    success: false,
                    message: "Driver must belong to the selected vendor",
                });
            }
            if (!vehicleVendorId || vehicleVendorId !== selectedVendorId) {
                return res.status(400).json({
                    success: false,
                    message: "Vehicle must belong to the selected vendor",
                });
            }
        }

        const booking = await Booking.findById(lead.booking);
        if (!booking) {
            return res.status(404).json({ success: false, message: "Booking not found" });
        }

        const previousFleet = {
            vendor: booking.vendor ? String(booking.vendor) : null,
            driver: booking.driver ? String(booking.driver) : null,
            vehicle: booking.vehicle ? String(booking.vehicle) : null,
            vehicleType: booking.vehicleType || "",
        };

        booking.vendor = vendor?._id || null;
        booking.driver = driver._id;
        booking.vehicle = vehicle._id;
        if (assignedVehicleType) booking.vehicleType = assignedVehicleType;
        booking.assignmentStatus = "ASSIGNED";
        booking.assignedAt = new Date();
        booking.assignedBy = req.user?._id || null;
        if (isReassign) {
            booking.fleetChangeReason = changeReason;
            booking.fleetChangedAt = new Date();
            booking.fleetChangedBy = req.user?._id || null;
        }
        const extrasChanged = applyLeadExtraCharges(lead, req.body || {});
        const extrasSum = sumExtraCharges(lead);
        const fareBaseExGst = await resolveFareBaseExGst(booking);
        applyDriverFareFields(booking, req.body || {}, fareBaseExGst, extrasSum);
        if (extrasChanged) await syncBookingCompleteFare(lead, booking);
        await booking.save();
        if (extrasChanged) await lead.save();

        await syncFleetAvailabilityOnAssign({
            bookingId: booking._id,
            previousDriverId: previousFleet.driver,
            previousVehicleId: previousFleet.vehicle,
            nextDriverId: driver._id,
            nextVehicleId: vehicle._id,
        });

        const prevStatus = lead.status;
        // Normalize legacy TRIP_STARTED → ASSIGNED on fleet change; first assign from Unassigned
        if (lead.status !== "ASSIGNED") {
            lead.status = "ASSIGNED";
            await lead.save();
        }

        if (prevStatus !== "ASSIGNED") {
            await logLeadActivity({
                leadId: lead._id,
                type: "STATUS_CHANGE",
                title: `Status: ${prevStatus} → ASSIGNED`,
                message: isReassign
                    ? "Fleet changed — status set to ASSIGNED"
                    : "Vendor, driver and vehicle assigned",
                previousStatus: prevStatus,
                newStatus: "ASSIGNED",
                reason: isReassign ? changeReason : "Fleet assigned",
                meta: {
                    vendorId: vendor?._id || null,
                    driverId: driver._id,
                    vehicleId: vehicle._id,
                },
                userId: req.user?._id,
            });
        }

        await logLeadActivity({
            leadId: lead._id,
            type: "BOOKING",
            title: isReassign ? "Fleet changed" : "Fleet assigned",
            message: isReassign
                ? `${driver.name} · ${vehicle.vehicleNumber} — Reason: ${changeReason}`
                : `${driver.name} · ${vehicle.vehicleNumber}`,
            reason: isReassign ? changeReason : undefined,
            meta: {
                reassign: isReassign,
                changeReason: isReassign ? changeReason : undefined,
                previousFleet,
                vendor: vendor
                    ? { id: vendor._id, name: vendor.name, code: vendor.code }
                    : { id: null, name: "Other", code: "other" },
                driver: {
                    id: driver._id,
                    name: driver.name,
                    phone: driver.phone,
                    code: driver.code,
                },
                vehicle: {
                    id: vehicle._id,
                    vehicleNumber: vehicle.vehicleNumber,
                    code: vehicle.code,
                    vehicleType: assignedVehicleType || booking.vehicleType || "",
                },
            },
            userId: req.user?._id,
        });

        const company = await getCompanyDoc();
        const msgs = buildAssignmentMessages({
            companyName: company?.name || "",
            companyPhone: company?.phone || "",
            companyEmail: company?.email || "",
            customerName: booking.customerName,
            bookingNo: booking.uniqueId || booking.code,
            travelDate: booking.travelDate,
            travelEndDate: booking.travelEndDate,
            pickupAddress: booking.pickupAddress,
            pickupTime: booking.pickupTime,
            dropAddress: booking.dropAddress,
            driverName: driver.name,
            driverPhone: driver.phone,
            vehicleNumber: vehicle.vehicleNumber,
            vehicleType:
                assignedVehicleType || booking.vehicleType || "",
            vendorName: vendor?.name || "",
        });

        // Auto-notify by default (opt-out only if client sends false)
        const flagOff = (v) =>
            v === false ||
            String(v).toLowerCase() === "false" ||
            String(v) === "0";
        const notifyEmail = !flagOff(req.body?.notifyEmail);
        const notifyWhatsApp = !flagOff(req.body?.notifyWhatsApp);
        const notifySms = !flagOff(req.body?.notifySms);

        const notifications = {
            email: { sent: false },
            whatsapp: { sent: false, shareUrl: "" },
            sms: { sent: false, shareUrl: "", message: "" },
        };

        const emailBody = isReassign
            ? `${msgs.email}\n\nNote: Assignment updated.\nReason: ${changeReason}\n`
            : msgs.email;
        const emailSubject = isReassign
            ? `Trip assignment updated — ${booking.uniqueId || booking.code || ""} | ${
                  company?.name || "Taxi CRM"
              }`.trim()
            : msgs.emailSubject;

        if (notifyEmail) {
            const emailTo = String(booking.customerEmail || lead.email || "")
                .trim()
                .toLowerCase();
            if (!emailTo) {
                notifications.email = { sent: false, reason: "Customer email missing" };
            } else {
                try {
                    const smtp = await getSmtpConfig();
                    if (!smtp.configured) {
                        notifications.email = { sent: false, reason: "Email not configured" };
                    } else {
                        const info = await sendMailWithAttachment({
                            to: emailTo,
                            subject: emailSubject,
                            text: emailBody,
                        });
                        notifications.email = {
                            sent: true,
                            to: emailTo,
                            messageId: info.messageId || "",
                        };
                    }
                } catch (e) {
                    notifications.email = { sent: false, reason: e.message || "Email failed" };
                }
            }
        } else {
            notifications.email = { sent: false, reason: "Email skipped by request" };
        }

        const phone = String(booking.customerPhone || lead.phone || "")
            .replace(/\D/g, "")
            .slice(-10);
        const waText = isReassign
            ? `${msgs.whatsapp}\n\nAssignment updated. Reason: ${changeReason}`
            : msgs.whatsapp;
        const smsText = isReassign
            ? `Booking ${booking.uniqueId || ""} updated: Driver ${driver.name} ${driver.phone}, Vehicle ${
                  vehicle.vehicleNumber
              }. Reason: ${changeReason}`.slice(0, 160)
            : msgs.sms;

        if (notifyWhatsApp) {
            if (phone.length === 10) {
                const shareUrl = `https://wa.me/91${phone}?text=${encodeURIComponent(waText)}`;
                notifications.whatsapp = {
                    sent: true,
                    shareUrl,
                    recipient: phone,
                    mode: "manual_link",
                    auto: true,
                };
            } else {
                notifications.whatsapp = {
                    sent: false,
                    reason: "Valid 10-digit mobile required",
                };
            }
        }

        if (notifySms) {
            if (phone.length === 10) {
                const shareUrl = `sms:+91${phone}?body=${encodeURIComponent(smsText)}`;
                notifications.sms = {
                    sent: true,
                    shareUrl,
                    message: smsText,
                    recipient: phone,
                    mode: "manual_link",
                    auto: true,
                    note:
                        process.env.SMS_API_KEY || process.env.SMS_PROVIDER_URL
                            ? "Open SMS link or use provider"
                            : "SMS gateway not configured — use share link",
                };
            } else {
                notifications.sms = {
                    sent: false,
                    reason: "Valid 10-digit mobile required",
                };
            }
        }

        await logLeadActivity({
            leadId: lead._id,
            type: "BOOKING",
            title: "Assignment notifications",
            message: [
                notifyEmail
                    ? notifications.email.sent
                        ? "Email sent"
                        : `Email: ${notifications.email.reason || "failed"}`
                    : "Email off",
                notifyWhatsApp
                    ? notifications.whatsapp.sent
                        ? "WhatsApp link ready"
                        : notifications.whatsapp.reason
                    : "WhatsApp off",
                notifySms
                    ? notifications.sms.sent
                        ? "SMS link ready"
                        : notifications.sms.reason
                    : "SMS off",
            ].join(" · "),
            meta: notifications,
            userId: req.user?._id,
        });

        await booking.populate([
            { path: "vendor", select: "code uniqueId name phone" },
            { path: "driver", select: "code uniqueId name phone" },
            { path: "vehicle", select: "code uniqueId vehicleNumber category" },
        ]);

        // Admin in-app only — customer email/WA/SMS above untouched
        await notifyAdmins("BOOKINGS", {
            title: "Fleet assigned",
            message: `${booking.uniqueId || booking.code} — ${
                booking.driver?.name || "Driver"
            } / ${booking.vehicle?.vehicleNumber || "Vehicle"}`,
            link: `/leads/${lead.code}?tab=booking`,
            meta: { bookingId: booking._id },
            excludeUserId: req.user?._id,
        });

        res.status(200).json({
            success: true,
            data: {
                booking,
                leadStatus: lead.status,
                notifications,
            },
            message: "Fleet assigned",
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

const getBookingForLead = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        if (!lead.booking) {
            return res.status(404).json({ success: false, message: "No booking for this lead" });
        }
        const booking = await Booking.findById(lead.booking)
            .populate("quotation")
            .populate("vendor", "code uniqueId name phone")
            .populate("driver", "code uniqueId name phone")
            .populate("vehicle", "code uniqueId vehicleNumber manufacturer makerModel");
        const payments = await PaymentRecord.find({ booking: booking._id, isVoid: false }).sort({
            paymentDate: -1,
        });
        res.status(200).json({
            success: true,
            data: {
                booking,
                payments,
                tollCharges: lead.tollCharges ?? null,
                parkingCharges: lead.parkingCharges ?? null,
                otherCharges: lead.otherCharges ?? null,
                otherChargeItems: pickOtherChargeItems(lead),
                extrasSum: sumExtraCharges(lead),
                paymentSummary: {
                    totalAmount: booking.totalAmount,
                    totalReceived: booking.totalReceived,
                    totalPending: round2(booking.totalAmount - booking.totalReceived),
                    companyReceived: booking.companyReceived,
                    driverReceived: booking.driverReceived,
                    companyPending: round2(booking.companyShare - booking.companyReceived),
                    driverPending: round2(booking.driverShare - booking.driverReceived),
                    paymentStatus: booking.paymentStatus,
                },
            },
        });
    } catch (error) {
        next(error);
    }
};

/** GET /admin/leads/:code/razorpay/status */
const getRazorpayStatus = async (req, res, next) => {
    try {
        const cfg = await getRazorpayConfig();
        res.status(200).json({
            success: true,
            data: {
                configured: cfg.configured,
                keyId: cfg.configured ? cfg.keyId : "",
            },
        });
    } catch (error) {
        next(error);
    }
};


const publicPaymentRequest = (reqDoc) => {
    if (!reqDoc) return null;
    return {
        status: reqDoc.status || "PENDING",
        amount: reqDoc.amount || 0,
        paidTo: reqDoc.paidTo || "COMPANY",
        shortUrl: reqDoc.shortUrl || "",
        qrDataUrl: reqDoc.qrDataUrl || "",
        paymentLinkId: reqDoc.paymentLinkId || "",
        paymentId: reqDoc.paymentId || "",
        sentAt: reqDoc.sentAt || null,
        paidAt: reqDoc.paidAt || null,
        channels: reqDoc.channels || {},
    };
};

const recordCapturedRazorpayPayment = async ({
    lead,
    amountInr,
    paidTo,
    paymentId,
    orderOrLinkId,
    userId,
}) => {
    const existing = await PaymentRecord.findOne({
        lead: lead._id,
        transactionReference: paymentId,
        isVoid: false,
    });
    if (existing) {
        const summary = await getPaymentSummaryData(lead);
        return { record: existing, summary, duplicate: true };
    }

    const fleet = await resolvePaymentFleet(lead);
    const record = await PaymentRecord.create({
        lead: lead._id,
        booking: lead.booking || null,
        amount: amountInr,
        paidTo,
        driver: fleet.driver,
        vendor: fleet.vendor,
        driverName: fleet.driverName,
        driverPhone: fleet.driverPhone,
        vendorName: fleet.vendorName,
        paymentMethod: "RAZORPAY",
        transactionReference: paymentId,
        paymentDate: new Date(),
        notes: `Razorpay ${orderOrLinkId}`,
        recordedBy: userId || null,
    });

    await postFromPayment(
        { ...record.toObject(), lead: { _id: lead._id, name: lead.name || "" } },
        userId || null
    );

    await logLeadActivity({
        leadId: lead._id,
        type: "PAYMENT",
        title: "Razorpay payment captured",
        message: `₹${amountInr} · ${paymentId}`,
        meta: { paymentId, amount: amountInr, linkOrOrder: orderOrLinkId },
        userId: userId || null,
    });

    await notifyAdmins("PAYMENTS", {
        title: `Razorpay ₹${amountInr} → ${paidTo}`,
        message: `${lead.uniqueId || lead.code} — ${lead.name || ""}`,
        link: `/leads/${lead.code}?tab=booking`,
        meta: { paymentId: record._id, paidTo, amount: amountInr },
        excludeUserId: userId || undefined,
    });

    const summary = await getPaymentSummaryData(lead);
    await syncBookingPayments(lead, summary);
    return { record, summary, duplicate: false };
};

const syncPaymentRequestFromRazorpay = async (lead, userId = null) => {
    const reqDoc = lead.paymentRequest;
    if (!reqDoc?.paymentLinkId) {
        return { paymentRequest: publicPaymentRequest(reqDoc), summary: await getPaymentSummaryData(lead) };
    }
    if (String(reqDoc.status || "").toUpperCase() === "PAID" && reqDoc.paymentId) {
        return { paymentRequest: publicPaymentRequest(reqDoc), summary: await getPaymentSummaryData(lead) };
    }

    const { instance } = await getRazorpayInstance();
    const link = await instance.paymentLink.fetch(reqDoc.paymentLinkId);
    const linkStatus = String(link?.status || "").toLowerCase();
    let paymentId = reqDoc.paymentId || "";
    const payments = Array.isArray(link?.payments) ? link.payments : [];
    const paidRow =
        payments.find((p) => String(p.status || "").toLowerCase() === "captured") ||
        payments.find((p) => String(p.status || "").toLowerCase() === "authorized") ||
        payments[0];
    if (paidRow?.payment_id) paymentId = String(paidRow.payment_id);
    if (!paymentId && linkStatus === "paid") {
        try {
            const pays = await instance.payments.all({
                payment_link_id: reqDoc.paymentLinkId,
                count: 5,
            });
            const items = pays?.items || [];
            const hit =
                items.find((p) => p.status === "captured" || p.status === "authorized") || items[0];
            if (hit?.id) paymentId = String(hit.id);
        } catch {
            /* payment list optional */
        }
    }

    if (linkStatus === "paid" && paymentId) {
        const amountInr = round2(
            (Number(link.amount_paid) || Number(link.amount) || 0) / 100 || reqDoc.amount
        );
        const paidTo = String(reqDoc.paidTo || "COMPANY").toUpperCase();
        await recordCapturedRazorpayPayment({
            lead,
            amountInr: amountInr > 0 ? amountInr : Number(reqDoc.amount) || 0,
            paidTo: PAID_TO.includes(paidTo) ? paidTo : "COMPANY",
            paymentId,
            orderOrLinkId: reqDoc.paymentLinkId,
            userId,
        });
        lead.paymentRequest = {
            ...reqDoc,
            status: "PAID",
            paymentId,
            paidAt: new Date(),
        };
        await lead.save();
    } else if (["cancelled", "expired"].includes(linkStatus)) {
        lead.paymentRequest = {
            ...reqDoc,
            status: linkStatus.toUpperCase(),
        };
        await lead.save();
    } else if (String(reqDoc.status || "").toUpperCase() !== "PENDING") {
        lead.paymentRequest = { ...reqDoc, status: "PENDING" };
        await lead.save();
    }

    return {
        paymentRequest: publicPaymentRequest(lead.paymentRequest),
        summary: await getPaymentSummaryData(lead),
    };
};

/** POST /admin/leads/:code/payment-qr/send */
const sendPaymentQr = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        if (!lead.paymentConfig) {
            return res.status(400).json({
                success: false,
                message: "Configure payment mode before sending payment QR",
            });
        }

        const amountInr = round2(
            req.body?.amount != null
                ? req.body.amount
                : lead.paymentConfig.requiredAdvance || lead.paymentConfig.totalAmount
        );
        if (!(amountInr >= 1)) {
            return res.status(400).json({
                success: false,
                message: "Amount must be at least ₹1 to send payment QR",
            });
        }

        const paidTo = String(
            req.body?.paidTo || (lead.paymentConfig.paymentMode === "DRIVER" ? "DRIVER" : "COMPANY")
        ).toUpperCase();
        if (!PAID_TO.includes(paidTo)) {
            return res.status(400).json({ success: false, message: "Invalid paidTo" });
        }

        if (lead.paymentRequest?.paymentLinkId && lead.paymentRequest.status !== "PAID") {
            const synced = await syncPaymentRequestFromRazorpay(lead, req.user?._id);
            if (synced.paymentRequest?.status === "PAID") {
                return res.status(200).json({
                    success: true,
                    data: synced,
                    message: "Payment already received",
                });
            }
        }

        const { instance } = await getRazorpayInstance();
        const expireBy = Math.floor(Date.now() / 1000) + 2 * 24 * 60 * 60;
        const phone = String(lead.phone || "").replace(/\D/g, "").slice(-10);
        const link = await instance.paymentLink.create({
            amount: Math.round(amountInr * 100),
            currency: "INR",
            accept_partial: false,
            description: `Payment for ${lead.uniqueId || lead.name || "booking"}`,
            customer: {
                name: lead.name || "Customer",
                email: lead.email || undefined,
                contact: phone.length === 10 ? `+91${phone}` : undefined,
            },
            notify: { sms: false, email: false },
            reminder_enable: false,
            expire_by: expireBy,
            notes: {
                leadCode: lead.code,
                leadUniqueId: lead.uniqueId || "",
                paidTo,
            },
        });

        const shortUrl = String(link.short_url || link.shortUrl || "").trim();
        if (!shortUrl) {
            return res.status(502).json({
                success: false,
                message: "Razorpay did not return a payment link",
            });
        }

        const qrDataUrl = await QRCode.toDataURL(shortUrl, {
            width: 280,
            margin: 1,
            errorCorrectionLevel: "M",
        });
        const qrPng = await QRCode.toBuffer(shortUrl, {
            width: 280,
            margin: 1,
            errorCorrectionLevel: "M",
        });

        const company = await Company.findOne({ key: "default" }).lean();
        const companyName = company?.name || "Trueway Taxis";
        const amountLabel = `₹${amountInr}`;
        const textMsg = `${companyName}: Please pay ${amountLabel} for ${
            lead.uniqueId || "your trip"
        }.\nPay here: ${shortUrl}`;

        const channels = {
            email: { sent: false, reason: "" },
            whatsapp: { sent: false, shareUrl: "", reason: "" },
            sms: { sent: false, shareUrl: "", reason: "" },
        };

        const emailTo = String(lead.email || "").trim().toLowerCase();
        if (!emailTo) {
            channels.email.reason = "Customer email missing";
        } else {
            try {
                const smtp = await getSmtpConfig();
                if (!smtp.configured) {
                    channels.email.reason = "Email not configured";
                } else {
                    await sendMailWithAttachment({
                        to: emailTo,
                        subject: `${companyName} payment QR — ${amountLabel}`,
                        text: `${textMsg}\n\nScan the attached QR to pay.`,
                        html: `<p>Hello ${lead.name || "Customer"},</p><p>Please pay <strong>${amountLabel}</strong> for ${
                            lead.uniqueId || "your trip"
                        }.</p><p><img src="cid:payqr" alt="Payment QR" width="220" height="220" /></p><p><a href="${shortUrl}">${shortUrl}</a></p>`,
                        attachments: [
                            {
                                filename: "payment-qr.png",
                                content: qrPng,
                                cid: "payqr",
                                contentType: "image/png",
                            },
                        ],
                    });
                    channels.email.sent = true;
                }
            } catch (mailErr) {
                channels.email.reason = mailErr.message || "Email send failed";
            }
        }

        if (phone.length === 10) {
            channels.whatsapp.shareUrl = `https://wa.me/91${phone}?text=${encodeURIComponent(textMsg)}`;
            channels.whatsapp.sent = true;
            channels.sms.shareUrl = `sms:+91${phone}?body=${encodeURIComponent(textMsg)}`;
            channels.sms.sent = true;
        } else {
            channels.whatsapp.reason = "Valid 10-digit mobile required";
            channels.sms.reason = "Valid 10-digit mobile required";
        }

        lead.paymentRequest = {
            status: "PENDING",
            amount: amountInr,
            paidTo,
            paymentLinkId: link.id,
            shortUrl,
            qrDataUrl,
            paymentId: "",
            sentAt: new Date(),
            paidAt: null,
            channels,
        };
        await lead.save();

        await logLeadActivity({
            leadId: lead._id,
            type: "PAYMENT",
            title: "Payment QR sent",
            message: `${amountLabel} · ${link.id}`,
            meta: { paymentLinkId: link.id, amount: amountInr, shortUrl },
            userId: req.user?._id,
        });

        res.status(201).json({
            success: true,
            data: {
                paymentRequest: publicPaymentRequest(lead.paymentRequest),
                summary: await getPaymentSummaryData(lead),
            },
            message: "Payment QR created",
        });
    } catch (error) {
        if (error.status || error.code === "RAZORPAY_NOT_CONFIGURED") {
            return res.status(error.status || 400).json({
                success: false,
                message: error.message,
                code: error.code,
            });
        }
        next(error);
    }
};

/** GET /admin/leads/:code/payment-qr/status */
const getPaymentQrStatus = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });
        const synced = await syncPaymentRequestFromRazorpay(lead, req.user?._id);
        res.status(200).json({
            success: true,
            data: synced,
            message:
                synced.paymentRequest?.status === "PAID"
                    ? "Payment received"
                    : synced.paymentRequest
                      ? "Payment pending"
                      : "Payment QR not sent",
        });
    } catch (error) {
        if (error.status || error.code === "RAZORPAY_NOT_CONFIGURED") {
            return res.status(error.status || 400).json({
                success: false,
                message: error.message,
                code: error.code,
            });
        }
        next(error);
    }
};

/** POST /admin/leads/:code/razorpay/order — create order for advance / amount */
const createRazorpayOrder = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        if (!lead.paymentConfig) {
            let total = 0;
            if (lead.acceptedQuotation) {
                const quotation = await Quotation.findById(lead.acceptedQuotation);
                if (quotation) total = Number(quotation.grandTotal) || 0;
            }
            if (!(total > 0) && req.body?.paymentTotalAmount != null) {
                total = round2(req.body.paymentTotalAmount);
            }
            if (!(total > 0) && req.body?.amount != null) {
                total = round2(req.body.amount);
            }
            if (!(total > 0)) {
                const tripBase = Number(lead.tripPrice) || 0;
                const gstP = Number(lead.gstPercent) || 0;
                const extras =
                    (Number(lead.tollCharges) || 0) +
                    (Number(lead.parkingCharges) || 0) +
                    (Number(lead.otherCharges) || 0);
                total = round2(tripBase + round2((tripBase * gstP) / 100) + extras);
            }
            if (!(total > 0)) {
                return res.status(400).json({
                    success: false,
                    message: "Set trip fare or accept a quotation before Razorpay payment",
                });
            }
            const plan = computePaymentPlan(
                total,
                req.body?.paymentConfig || {
                    paymentMode: "COMPANY",
                    collectionType: "FULL",
                }
            );
            lead.paymentConfig = plan;
            await lead.save();
        }

        const amountInr = round2(
            req.body?.amount != null
                ? req.body.amount
                : lead.paymentConfig.requiredAdvance || lead.paymentConfig.totalAmount
        );
        if (!(amountInr >= 1)) {
            return res.status(400).json({
                success: false,
                message: "Amount must be at least ₹1 for Razorpay",
            });
        }

        const { instance, keyId } = await getRazorpayInstance();
        const amountPaise = Math.round(amountInr * 100);
        const receipt = `led_${String(lead._id).slice(-8)}_${Date.now()}`.slice(0, 40);

        const order = await instance.orders.create({
            amount: amountPaise,
            currency: "INR",
            receipt,
            notes: {
                leadCode: lead.code,
                leadUniqueId: lead.uniqueId || "",
                paidTo: String(req.body?.paidTo || "COMPANY").toUpperCase(),
            },
        });

        let companyName = "Taxi CRM";
        try {
            const company = await Company.findOne({ key: "default" }).lean();
            if (company?.name) companyName = company.name;
        } catch {
            /* ignore */
        }

        await logLeadActivity({
            leadId: lead._id,
            type: "PAYMENT",
            title: "Razorpay order created",
            message: `₹${amountInr} · ${order.id}`,
            meta: { orderId: order.id, amount: amountInr },
            userId: req.user?._id,
        });

        res.status(201).json({
            success: true,
            data: {
                keyId,
                orderId: order.id,
                amount: amountInr,
                amountPaise,
                currency: "INR",
                name: companyName,
                description: `Quotation payment — ${lead.uniqueId || lead.name}`,
                prefill: {
                    name: lead.name || "",
                    email: lead.email || "",
                    contact: lead.phone || "",
                },
                paidTo: String(req.body?.paidTo || "COMPANY").toUpperCase(),
            },
            message: "Razorpay order created",
        });
    } catch (error) {
        if (error.status || error.code === "RAZORPAY_NOT_CONFIGURED") {
            return res.status(error.status || 400).json({
                success: false,
                message: error.message,
                code: error.code,
            });
        }
        next(error);
    }
};

/** POST /admin/leads/:code/razorpay/verify — verify signature and record payment */
const verifyRazorpayPayment = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) return res.status(404).json({ success: false, message: "Lead not found" });

        const orderId = String(req.body?.razorpay_order_id || "").trim();
        const paymentId = String(req.body?.razorpay_payment_id || "").trim();
        const signature = String(req.body?.razorpay_signature || "").trim();
        if (!orderId || !paymentId || !signature) {
            return res.status(400).json({
                success: false,
                message: "Missing Razorpay payment confirmation fields",
            });
        }

        const ok = await verifyPaymentSignature({ orderId, paymentId, signature });
        if (!ok) {
            return res.status(400).json({
                success: false,
                message: "Invalid Razorpay payment signature",
            });
        }

        // Fetch payment + order — bind to this lead (prevent cross-lead replay)
        const { instance } = await getRazorpayInstance();
        const payment = await instance.payments.fetch(paymentId);
        const amountInr = round2((Number(payment.amount) || 0) / 100);
        if (payment.status !== "captured" && payment.status !== "authorized") {
            return res.status(400).json({
                success: false,
                message: `Razorpay payment status is ${payment.status}`,
            });
        }
        if (payment.order_id && String(payment.order_id) !== orderId) {
            return res.status(400).json({
                success: false,
                message: "Razorpay payment does not match order",
            });
        }
        let orderNotes = payment.notes || {};
        try {
            const order = await instance.orders.fetch(orderId);
            orderNotes = { ...orderNotes, ...(order?.notes || {}) };
        } catch {
            /* payment notes may still be enough */
        }
        const notesLead = String(orderNotes.leadCode || "").trim();
        if (notesLead && notesLead !== String(lead.code)) {
            return res.status(400).json({
                success: false,
                message: "Razorpay payment does not belong to this lead",
            });
        }

        if (!lead.paymentConfig) {
            return res.status(400).json({
                success: false,
                message: "Configure payment mode before recording Razorpay payment",
            });
        }

        const paidTo = String(
            req.body?.paidTo || payment.notes?.paidTo || "COMPANY"
        ).toUpperCase();
        if (!PAID_TO.includes(paidTo)) {
            return res.status(400).json({ success: false, message: "Invalid paidTo" });
        }

        // Prevent duplicate record for same Razorpay payment id
        const existing = await PaymentRecord.findOne({
            lead: lead._id,
            transactionReference: paymentId,
            isVoid: false,
        });
        if (existing) {
            const summary = await getPaymentSummaryData(lead);
            return res.status(200).json({
                success: true,
                data: { record: existing, summary, duplicate: true },
                message: "Payment already recorded",
            });
        }

        const fleet = await resolvePaymentFleet(lead);
        const record = await PaymentRecord.create({
            lead: lead._id,
            booking: lead.booking || null,
            amount: amountInr,
            paidTo,
            driver: fleet.driver,
            vendor: fleet.vendor,
            driverName: fleet.driverName,
            driverPhone: fleet.driverPhone,
            vendorName: fleet.vendorName,
            paymentMethod: "RAZORPAY",
            transactionReference: paymentId,
            paymentDate: new Date(),
            notes: `Razorpay order ${orderId}`,
            recordedBy: req.user?._id || null,
        });

        await postFromPayment(
            { ...record.toObject(), lead: { _id: lead._id, name: lead.name || "" } },
            req.user?._id || null
        );

        await logLeadActivity({
            leadId: lead._id,
            type: "PAYMENT",
            title: "Razorpay payment captured",
            message: fleet.driverName
                ? `₹${amountInr} · ${paymentId}${paidTo === "DRIVER" ? ` → ${fleet.driverName}` : ""}`
                : `₹${amountInr} · ${paymentId}`,
            meta: {
                orderId,
                paymentId,
                amount: amountInr,
                driverId: fleet.driver,
                driverName: fleet.driverName,
            },
            userId: req.user?._id,
        });

        await notifyAdmins("PAYMENTS", {
            title: `Razorpay ₹${amountInr} → ${paidTo}`,
            message: `${lead.uniqueId || lead.code} — ${lead.name || ""}`,
            link: `/leads/${lead.code}?tab=booking`,
            meta: { paymentId: record._id, orderId, paidTo, amount: amountInr },
            excludeUserId: req.user?._id,
        });

        const summary = await getPaymentSummaryData(lead);
        await syncBookingPayments(lead, summary);
        res.status(201).json({
            success: true,
            data: { record, summary, orderId, paymentId },
            message: "Razorpay payment verified and recorded",
        });
    } catch (error) {
        if (error.status || error.code === "RAZORPAY_NOT_CONFIGURED") {
            return res.status(error.status || 400).json({
                success: false,
                message: error.message,
                code: error.code,
            });
        }
        next(error);
    }
};

/**
 * POST /admin/leads/:code/start-trip — removed.
 * Trip-start step dropped: assign fleet then complete from Assigned.
 */
const startTrip = async (req, res) => {
    return res.status(410).json({
        success: false,
        message:
            "Trip start step removed — assign fleet, collect payment if needed, then Complete trip from Assigned",
        code: "TRIP_START_REMOVED",
    });
};

/**
 * POST /admin/leads/:code/complete-trip — admin only.
 * Requires remaining payment fully collected.
 */
const completeTrip = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }
        if (!["ASSIGNED", "TRIP_STARTED"].includes(lead.status)) {
            return res.status(400).json({
                success: false,
                message: "Lead must be ASSIGNED (fleet assigned) to complete the trip",
            });
        }
        if (!lead.booking) {
            return res.status(400).json({ success: false, message: "Booking missing" });
        }

        const summary = await getPaymentSummaryData(lead);
        await syncBookingPayments(lead, summary);

        const requireFullPayment = process.env.REQUIRE_FULL_PAYMENT_ON_COMPLETE === "true";
        if (requireFullPayment && !summary.fullyPaid) {
            return res.status(400).json({
                success: false,
                message: `Collect remaining payment (${summary.totalPending}) before completing the trip`,
                data: summary,
            });
        }

        const booking = await Booking.findById(lead.booking);
        if (!booking) {
            return res.status(404).json({ success: false, message: "Booking not found" });
        }
        if (booking.assignmentStatus !== "ASSIGNED" || !booking.driver || !booking.vehicle) {
            return res.status(400).json({
                success: false,
                message: "Assign vendor, driver and vehicle before completing trip",
            });
        }
        if (booking.tripStatus === "COMPLETED") {
            return res.status(409).json({
                success: false,
                message: "Trip already completed",
            });
        }

        // Trip-start step removed: stamp start fields if still NOT_STARTED
        if (booking.tripStatus !== "STARTED") {
            booking.tripStatus = "STARTED";
            booking.status = "IN_TRIP";
            if (!booking.tripStartedAt) booking.tripStartedAt = new Date();
            if (!booking.tripStartedBy) booking.tripStartedBy = req.user?._id || null;
        }

        booking.tripStatus = "COMPLETED";
        booking.status = "COMPLETED";
        booking.tripCompletedAt = new Date();
        booking.tripCompletedBy = req.user?._id || null;
        booking.paymentStatus = summary.fullyPaid ? "PAID" : summary.paymentStatus;
        booking.totalReceived = summary.totalReceived;
        booking.companyReceived = summary.companyReceived;
        booking.driverReceived = summary.driverReceived;
        await booking.save();

        await releaseFleetIfIdle(booking.driver, booking.vehicle, booking._id);

        const prev = lead.status;
        lead.status = "COMPLETED";
        await lead.save();

        await logLeadActivity({
            leadId: lead._id,
            type: "STATUS_CHANGE",
            title: `Status: ${prev} → COMPLETED`,
            message: "Trip completed by admin after full payment",
            previousStatus: prev,
            newStatus: "COMPLETED",
            reason: "Trip completed",
            meta: { bookingId: booking._id, totalReceived: summary.totalReceived },
            userId: req.user?._id,
        });
        await logLeadActivity({
            leadId: lead._id,
            type: "BOOKING",
            title: "Trip completed",
            message: booking.uniqueId || booking.code,
            meta: { bookingId: booking._id },
            userId: req.user?._id,
        });

        await notifyAdmins("BOOKINGS", {
            title: "Trip completed",
            message: `${booking.uniqueId || booking.code} — ₹${summary.totalReceived || 0}`,
            link: `/leads/${lead.code}?tab=booking`,
            meta: { bookingId: booking._id },
            excludeUserId: req.user?._id,
        });
        await notifyAdmins("LEADS", {
            title: "Lead → COMPLETED",
            message: `${lead.uniqueId || lead.code}`,
            link: `/leads/${lead.code}`,
            excludeUserId: req.user?._id,
        });

        res.status(200).json({
            success: true,
            data: {
                booking,
                leadStatus: lead.status,
                paymentSummary: summary,
            },
            message: "Trip completed — you can create an invoice now",
        });
    } catch (error) {
        next(error);
    }
};

/** PATCH /admin/leads/:code/fleet-fare — edit driver fare / advance / extras / pending (incl. completed) */
const updateFleetDriverFare = async (req, res, next) => {
    try {
        const lead = await findLeadByCode(req.params.code);
        if (!lead) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }
        if (!lead.booking) {
            return res.status(400).json({
                success: false,
                message: "No booking on this lead",
            });
        }
        const booking = await Booking.findById(lead.booking);
        if (!booking) {
            return res.status(404).json({ success: false, message: "Booking not found" });
        }

        const body = req.body || {};
        const hasFarePatch =
            body.driverFare !== undefined ||
            body.driverAdvancePaid !== undefined ||
            body.driverAdvance !== undefined;
        const hasExtrasPatch =
            body.tollCharges !== undefined ||
            body.parkingCharges !== undefined ||
            body.otherCharges !== undefined ||
            body.otherChargeItems !== undefined;

        if (!hasFarePatch && !hasExtrasPatch) {
            return res.status(400).json({
                success: false,
                message:
                    "Provide driverFare, driverAdvancePaid, and/or tollCharges / parkingCharges / otherCharges",
            });
        }

        if (
            hasFarePatch &&
            booking.assignmentStatus !== "ASSIGNED" &&
            !booking.driver &&
            lead.status === "UNASSIGNED"
        ) {
            return res.status(400).json({
                success: false,
                message: "Assign fleet before setting driver fare",
            });
        }

        if (hasFarePatch && booking.driverPayoutLocked) {
            return res.status(423).json({
                success: false,
                message:
                    "Driver payout is locked — unlock in Accounts (admin only) before editing fare",
                code: "PAYOUT_LOCKED",
            });
        }

        const extrasChanged = applyLeadExtraCharges(lead, body);
        if (extrasChanged) await lead.save();

        const extrasSum = sumExtraCharges(lead);
        const fareBaseExGst = await resolveFareBaseExGst(booking);
        applyDriverFareFields(booking, body, fareBaseExGst, extrasSum);
        const completeTotals = extrasChanged
            ? await syncBookingCompleteFare(lead, booking)
            : null;
        await booking.save();
        if (extrasChanged && lead.paymentConfig) await lead.save();

        await logLeadActivity({
            leadId: lead._id,
            type: "BOOKING",
            title: "Driver settlement updated",
            message: `Fare ₹${booking.driverFare ?? "—"} · Extras ₹${extrasSum} · Advance ₹${
                booking.driverAdvancePaid ?? "—"
            } · Pending ₹${booking.driverPending ?? "—"}`,
            meta: {
                driverFare: booking.driverFare,
                driverAdvancePaid: booking.driverAdvancePaid,
                driverPending: booking.driverPending,
                companyShare: booking.companyShare,
                driverShare: booking.driverShare,
                tollCharges: lead.tollCharges,
                parkingCharges: lead.parkingCharges,
                otherCharges: lead.otherCharges,
                otherChargeItems: pickOtherChargeItems(lead),
                extrasSum,
                fareBaseExGst,
            },
            userId: req.user?._id,
        });

        res.status(200).json({
            success: true,
            data: {
                booking: {
                    id: String(booking._id),
                    uniqueId: booking.uniqueId,
                    code: booking.code,
                    driverFare: booking.driverFare,
                    driverAdvancePaid: booking.driverAdvancePaid,
                    driverPending: booking.driverPending,
                    companyShare: booking.companyShare,
                    driverShare: booking.driverShare,
                    totalAmount: booking.totalAmount,
                    paymentStatus: booking.paymentStatus,
                },
                tollCharges: lead.tollCharges,
                parkingCharges: lead.parkingCharges,
                otherCharges: lead.otherCharges,
                otherChargeItems: pickOtherChargeItems(lead),
                extrasSum,
                completeFare: completeTotals
                    ? completeTotals.grandTotal
                    : booking.totalAmount,
            },
            message: "Driver settlement saved",
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

module.exports = {
    approveCustomer,
    saveFinalTripDetails,
    uploadLeadDocument,
    configurePayment,
    recordPayment,
    updatePaymentRecord,
    getPaymentSummary,
    confirmBooking,
    assignFleet,
    updateFleetDriverFare,
    startTrip,
    completeTrip,
    getBookingForLead,
    getRazorpayStatus,
    createRazorpayOrder,
    verifyRazorpayPayment,
    sendPaymentQr,
    getPaymentQrStatus,
    getPaymentSummaryData,
    syncBookingPayments,
};
