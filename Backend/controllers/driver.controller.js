const crypto = require("crypto");
const odm = require("../db/odm");
const Driver = require("../models/Driver");
const Vendor = require("../models/Vendor");
const { removeLocalFile } = require("../config/upload");
const { uploadFile, destroyByUrl, isCloudinaryConfigured } = require("../config/cloudinary");
const { allocateUniqueId } = require("../utils/idSeries");
const { notifyAdmins } = require("../services/notification.service");
const {
    MAX_EXPORT_ROWS,
    sendExcel,
    sendPdfTable,
    stampFilename,
} = require("../utils/listExport");

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const digitsOnly = (v, max) => String(v || "").replace(/\D/g, "").slice(0, max);

const parsePagination = (page, limit) => {
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const skip = (pageNum - 1) * limitNum;
    return { pageNum, limitNum, skip };
};

const parseJsonField = (value, fallback) => {
    if (value == null || value === "") return fallback;
    if (typeof value === "object") return value;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
};

const toPublic = (doc) => {
    if (!doc) return null;
    const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
    obj.id = String(obj._id || obj.id || "");
    delete obj.__v;
    delete obj._id;
    if (obj.vendor && typeof obj.vendor === "object") {
        obj.vendor = {
            code: obj.vendor.code || "",
            uniqueId: obj.vendor.uniqueId || "",
            name: obj.vendor.name || "",
        };
    } else if (obj.vendor) {
        obj.vendor = { code: "", uniqueId: "", name: "" };
    } else {
        obj.vendor = null;
    }
    if (obj.convertedVendor && typeof obj.convertedVendor === "object") {
        obj.convertedVendor = {
            code: obj.convertedVendor.code || "",
            uniqueId: obj.convertedVendor.uniqueId || "",
            name: obj.convertedVendor.name || "",
        };
    } else if (obj.convertedVendor) {
        obj.convertedVendor = { code: "", uniqueId: "", name: "" };
    } else {
        obj.convertedVendor = null;
    }
    obj.becameVendor = Boolean(obj.convertedVendor?.code || obj.convertedVendor);
    obj.availability = obj.availability === "BUSY" ? "BUSY" : "FREE";
    if (obj.convertedAt) {
        obj.convertedAt = new Date(obj.convertedAt).toISOString();
    } else {
        obj.convertedAt = null;
    }
    if (Array.isArray(obj.documents)) {
        obj.documents = obj.documents.map((d) => {
            const item = { ...d };
            if (item._id) {
                item.id = String(item._id);
                delete item._id;
            }
            return item;
        });
    }
    return obj;
};

const findDriverByCode = async (code) => {
    const ref = String(code || "").trim();
    if (!ref || !ref.startsWith("drv_")) return null;
    return Driver.findOne({ code: ref });
};

/** Resolve vendor by public code; empty → unassign */
const resolveVendorRef = async (raw) => {
    const ref = String(raw || "").trim();
    if (!ref || ref === "All" || ref === "none") return null;
    if (!ref.startsWith("vnd_")) {
        const err = new Error("Invalid vendor reference");
        err.status = 400;
        throw err;
    }
    const vendor = await Vendor.findOne({ code: ref }).select("_id code name uniqueId status");
    if (!vendor) {
        const err = new Error("Vendor not found");
        err.status = 404;
        throw err;
    }
    return vendor;
};

const removeStoredDocument = async (doc) => {
    if (!doc) return;
    if (doc.publicId || (doc.url && String(doc.url).includes("cloudinary.com"))) {
        await destroyByUrl(doc.url, doc.publicId || undefined);
        return;
    }
    removeLocalFile(doc);
};

const uploadOne = async (file, key, displayName) => {
    if (!file) return null;
    if (!isCloudinaryConfigured()) {
        const err = new Error("Cloudinary is not configured — cannot store documents");
        err.status = 500;
        throw err;
    }
    try {
        const uploaded = await uploadFile(file.path, {
            folder: "taxi/drivers",
            mimeType: file.mimetype,
        });
        return {
            key,
            name: displayName || file.originalname || key,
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

const parseOtherNames = (body) => {
    let names = body.otherDocumentNames;
    if (typeof names === "string") {
        try {
            const parsed = JSON.parse(names);
            names = Array.isArray(parsed) ? parsed : [names];
        } catch {
            names = [names];
        }
    }
    if (!Array.isArray(names)) names = names != null ? [names] : [];
    return names.map((n) => String(n || "").trim());
};

const collectUploadedDocs = async (req) => {
    const files = req.files || {};
    const out = [];

    if (files.aadhaar?.[0]) {
        out.push(await uploadOne(files.aadhaar[0], "aadhaar", "Aadhaar Card"));
    }
    if (files.drivingLicence?.[0]) {
        out.push(await uploadOne(files.drivingLicence[0], "drivingLicence", "Driving Licence"));
    }

    const others = files.others || [];
    const names = parseOtherNames(req.body || {});
    for (let i = 0; i < others.length; i++) {
        out.push(
            await uploadOne(
                others[i],
                "other",
                names[i] || others[i].originalname || `Document ${i + 1}`
            )
        );
    }
    return out.filter(Boolean);
};

const mergeDocuments = async (existing, uploaded, removeIds) => {
    let docs = Array.isArray(existing) ? [...existing] : [];
    const removeSet = new Set((Array.isArray(removeIds) ? removeIds : []).map((id) => String(id)));

    if (removeSet.size) {
        const keep = [];
        for (const d of docs) {
            const did = String(d._id || d.id || "");
            if (removeSet.has(did)) await removeStoredDocument(d);
            else keep.push(d);
        }
        docs = keep;
    }

    for (const up of uploaded) {
        if (up.key !== "other") {
            const prev = docs.filter((d) => d.key === up.key);
            for (const p of prev) await removeStoredDocument(p);
            docs = docs.filter((d) => d.key !== up.key);
        }
        docs.push(up);
    }
    return docs;
};

const validateCore = ({ name, email, phone, licenseNumber, aadhaarNumber, address, isCreate }) => {
    if (!name || !String(name).trim()) {
        const err = new Error("Driver name is required");
        err.status = 400;
        throw err;
    }
    const emailTrimmed = email != null ? String(email).trim().toLowerCase() : "";
    if (emailTrimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
        const err = new Error("Invalid email");
        err.status = 400;
        throw err;
    }
    const phoneDigits = digitsOnly(phone, 10);
    if (phoneDigits.length !== 10) {
        const err = new Error("Phone must be exactly 10 digits");
        err.status = 400;
        throw err;
    }
    if (!licenseNumber || !String(licenseNumber).trim()) {
        const err = new Error("Driving licence number is required");
        err.status = 400;
        throw err;
    }
    const aadhaar = digitsOnly(aadhaarNumber, 12);
    if (aadhaar.length !== 12) {
        const err = new Error("Aadhaar number must be exactly 12 digits");
        err.status = 400;
        throw err;
    }

    const street = String(address?.street || "").trim();
    const locality = String(address?.locality || "").trim();
    const city = String(address?.city || "").trim();
    const state = String(address?.state || "").trim();
    const pincode = digitsOnly(address?.pincode, 6);
    if (!street || !locality || !city || !state) {
        const err = new Error("Address street, locality, city and state are required");
        err.status = 400;
        throw err;
    }
    if (pincode.length !== 6) {
        const err = new Error("PIN code must be exactly 6 digits");
        err.status = 400;
        throw err;
    }

    return { phoneDigits, aadhaar, pincode, street, locality, city, state, emailTrimmed, isCreate };
};

const applyPayload = (doc, body, core, { vendorDoc = null, setVendor = false } = {}) => {
    doc.name = String(body.name).trim();
    if (body.email != null) doc.email = core.emailTrimmed || null;
    doc.phone = core.phoneDigits;
    doc.licenseNumber = String(body.licenseNumber).trim().toUpperCase();
    doc.aadhaarNumber = core.aadhaar;
    doc.address = {
        street: core.street,
        locality: core.locality,
        city: core.city,
        state: core.state,
        pincode: core.pincode,
    };
    if (body.status && ["ACTIVE", "INACTIVE"].includes(body.status)) {
        doc.status = body.status;
    }
    // Only touch vendor when explicitly sent ("" clears assignment)
    if (setVendor) {
        doc.vendor = vendorDoc ? vendorDoc._id : null;
    }
};

const buildFilter = async (query) => {
    const { search, status, verificationStatus, city, vendor, becameVendor, availability } = query;
    const filter = {};

    if (status) {
        if (!["ACTIVE", "INACTIVE"].includes(status)) {
            const err = new Error("Invalid status");
            err.status = 400;
            throw err;
        }
        filter.status = status;
    }
    if (availability) {
        const av = String(availability).toUpperCase();
        if (!["FREE", "BUSY"].includes(av)) {
            const err = new Error("Invalid availability. Use FREE or BUSY");
            err.status = 400;
            throw err;
        }
        // Older docs may not have the field — treat missing as FREE
        if (av === "BUSY") {
            filter.availability = "BUSY";
        } else {
            filter.availability = { $ne: "BUSY" };
        }
    }
    if (verificationStatus) {
        if (!["UNVERIFIED", "VERIFIED", "REJECTED"].includes(verificationStatus)) {
            const err = new Error("Invalid verification status");
            err.status = 400;
            throw err;
        }
        filter.verificationStatus = verificationStatus;
    }
    if (city) {
        filter["address.city"] = { $regex: escapeRegex(String(city)), $options: "i" };
    }
    if (vendor) {
        if (vendor === "none" || vendor === "unassigned") {
            filter.vendor = null;
        } else {
            const v = await resolveVendorRef(vendor);
            filter.vendor = v._id;
        }
    }
    if (becameVendor != null && String(becameVendor).trim() !== "" && String(becameVendor) !== "All") {
        const flag = String(becameVendor).toLowerCase();
        if (flag === "1" || flag === "true" || flag === "yes") {
            filter.convertedVendor = { $ne: null };
        } else if (flag === "0" || flag === "false" || flag === "no") {
            filter.convertedVendor = null;
        }
    }
    if (search) {
        const rx = { $regex: escapeRegex(String(search)), $options: "i" };
        filter.$or = [
            { name: rx },
            { email: rx },
            { phone: rx },
            { uniqueId: rx },
            { licenseNumber: rx },
            { aadhaarNumber: rx },
        ];
    }
    return filter;
};

// POST /admin/drivers/create
const createDriver = async (req, res, next) => {
    try {
        const body = req.body || {};
        const address = parseJsonField(body.address, {});
        const core = validateCore({
            name: body.name,
            email: body.email,
            phone: body.phone,
            licenseNumber: body.licenseNumber,
            aadhaarNumber: body.aadhaarNumber,
            address,
            isCreate: true,
        });

        const clashOr = [{ phone: core.phoneDigits }];
        if (core.emailTrimmed) clashOr.push({ email: core.emailTrimmed });
        const exists = await Driver.findOne({ $or: clashOr });
        if (exists) {
            return res.status(409).json({
                success: false,
                message: core.emailTrimmed && exists.email === core.emailTrimmed
                    ? "Email already exists"
                    : "Phone already exists",
            });
        }

        const uploaded = await collectUploadedDocs(req);
        const uniqueId = await allocateUniqueId("driver");
        const setVendor = Object.prototype.hasOwnProperty.call(body, "vendor");
        const vendorDoc = setVendor ? await resolveVendorRef(body.vendor) : null;

        const doc = new Driver();
        applyPayload(doc, body, core, { vendorDoc, setVendor: true });
        doc.uniqueId = uniqueId;
        doc.verificationStatus = "UNVERIFIED";
        doc.documents = uploaded;
        doc.createdBy = req.user?._id || null;
        await doc.save();
        await doc.populate("vendor", "code name uniqueId");

        await notifyAdmins("DRIVERS", {
            title: "New driver",
            message: `${doc.uniqueId || doc.code || ""} — ${doc.name || ""}`,
            link: `/drivers/${doc.code}`,
            meta: { driverCode: doc.code },
            excludeUserId: req.user?._id,
        });

        res.status(201).json({ success: true, data: toPublic(doc) });
    } catch (error) {
        next(error);
    }
};

// GET /admin/drivers/list
const getDrivers = async (req, res, next) => {
    try {
        const { page = 1, limit = 10 } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);
        const filter = await buildFilter(req.query);

        const [total, rows] = await Promise.all([
            Driver.countDocuments(filter),
            Driver.find(filter)
                .populate("vendor", "code name uniqueId")
                .populate("convertedVendor", "code name uniqueId")
                .skip(skip)
                .limit(limitNum)
                .sort({ createdAt: -1 })
                .lean(),
        ]);

        res.status(200).json({
            success: true,
            data: rows.map(toPublic),
            pagination: {
                total,
                page: pageNum,
                pages: Math.ceil(total / limitNum) || 1,
                limit: limitNum,
            },
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

// GET /admin/drivers/details/:code
const getDriverById = async (req, res, next) => {
    try {
        const doc = await findDriverByCode(req.params.code);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Driver not found" });
        }
        await doc.populate([
            { path: "vendor", select: "code name uniqueId" },
            { path: "convertedVendor", select: "code name uniqueId" },
        ]);
        res.status(200).json({ success: true, data: toPublic(doc) });
    } catch (error) {
        next(error);
    }
};

// PATCH /admin/drivers/update/:code
const updateDriver = async (req, res, next) => {
    try {
        const doc = await findDriverByCode(req.params.code);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Driver not found" });
        }

        const body = req.body || {};
        const address = parseJsonField(body.address, doc.address || {});
        const core = validateCore({
            name: body.name != null ? body.name : doc.name,
            email: body.email != null ? body.email : doc.email,
            phone: body.phone != null ? body.phone : doc.phone,
            licenseNumber: body.licenseNumber != null ? body.licenseNumber : doc.licenseNumber,
            aadhaarNumber: body.aadhaarNumber != null ? body.aadhaarNumber : doc.aadhaarNumber,
            address: {
                street: address.street != null ? address.street : doc.address?.street,
                locality: address.locality != null ? address.locality : doc.address?.locality,
                city: address.city != null ? address.city : doc.address?.city,
                state: address.state != null ? address.state : doc.address?.state,
                pincode: address.pincode != null ? address.pincode : doc.address?.pincode,
            },
            isCreate: false,
        });

        {
            const clashOr = [{ phone: core.phoneDigits }];
            if (core.emailTrimmed) clashOr.push({ email: core.emailTrimmed });
            const clash = await Driver.findOne({ _id: { $ne: doc._id }, $or: clashOr });
            if (clash) {
                return res.status(409).json({
                    success: false,
                    message:
                        core.emailTrimmed && clash.email === core.emailTrimmed
                            ? "Email already exists"
                            : "Phone already exists",
                });
            }
        }

        const uploaded = await collectUploadedDocs(req);
        const removeIds = parseJsonField(body.removeDocumentIds, []);
        const setVendor = Object.prototype.hasOwnProperty.call(body, "vendor");
        const vendorDoc = setVendor ? await resolveVendorRef(body.vendor) : null;

        applyPayload(
            doc,
            {
                ...body,
                name: body.name != null ? body.name : doc.name,
                email: body.email != null ? body.email : doc.email,
                licenseNumber: body.licenseNumber != null ? body.licenseNumber : doc.licenseNumber,
            },
            core,
            { vendorDoc, setVendor }
        );

        doc.documents = await mergeDocuments(doc.documents, uploaded, removeIds);
        if (!doc.uniqueId) doc.uniqueId = await allocateUniqueId("driver");
        if (!doc.code) doc.code = `drv_${crypto.randomBytes(10).toString("hex")}`;

        await doc.save();
        await doc.populate("vendor", "code name uniqueId");
        res.status(200).json({ success: true, data: toPublic(doc) });
    } catch (error) {
        next(error);
    }
};

// PATCH /admin/drivers/status/:code
const changeDriverStatus = async (req, res, next) => {
    try {
        const { status } = req.body || {};
        if (!["ACTIVE", "INACTIVE"].includes(status)) {
            return res.status(400).json({ success: false, message: "Invalid status" });
        }
        const doc = await findDriverByCode(req.params.code);
        if (!doc) return res.status(404).json({ success: false, message: "Driver not found" });
        doc.status = status;
        await doc.save();
        res.status(200).json({ success: true, data: toPublic(doc), message: `Driver marked as ${status}` });
    } catch (error) {
        next(error);
    }
};

// PATCH /admin/drivers/verification/:code
const changeDriverVerification = async (req, res, next) => {
    try {
        const { verificationStatus } = req.body || {};
        if (!["UNVERIFIED", "VERIFIED", "REJECTED"].includes(verificationStatus)) {
            return res.status(400).json({
                success: false,
                message: "Invalid verification status. Use UNVERIFIED, VERIFIED or REJECTED",
            });
        }
        const doc = await findDriverByCode(req.params.code);
        if (!doc) return res.status(404).json({ success: false, message: "Driver not found" });
        doc.verificationStatus = verificationStatus;
        await doc.save();
        res.status(200).json({
            success: true,
            data: toPublic(doc),
            message: `Driver marked as ${verificationStatus}`,
        });
    } catch (error) {
        next(error);
    }
};

// DELETE /admin/drivers/:code
const deleteDriver = async (req, res, next) => {
    try {
        const doc = await findDriverByCode(req.params.code);
        if (!doc) return res.status(404).json({ success: false, message: "Driver not found" });
        for (const d of doc.documents || []) await removeStoredDocument(d);
        await doc.deleteOne();
        res.status(200).json({ success: true, message: "Driver deleted successfully" });
    } catch (error) {
        next(error);
    }
};

const loadDriversForExport = async (query) => {
    const filter = await buildFilter(query);
    return Driver.find(filter)
        .populate("vendor", "code name uniqueId")
        .populate("convertedVendor", "code name uniqueId")
        .sort({ createdAt: -1 })
        .limit(MAX_EXPORT_ROWS)
        .lean();
};

const driverExportRows = (rows) =>
    rows.map((d, idx) => ({
        "Sr. No.": idx + 1,
        "Unique ID": d.uniqueId || "",
        Code: d.code || "",
        Name: d.name || "",
        Phone: d.phone || "",
        Email: d.email || "",
        "License No": d.licenseNumber || "",
        Aadhaar: d.aadhaarNumber || "",
        City: d.address?.city || "",
        State: d.address?.state || "",
        Status: d.status || "",
        Availability: d.availability || "FREE",
        Verification: d.verificationStatus || "",
        Vendor: d.vendor?.name || d.vendor?.uniqueId || "",
        "Became Vendor": d.convertedVendor ? "Yes" : "No",
        "Created At": d.createdAt ? new Date(d.createdAt).toISOString() : "",
    }));

// GET /admin/drivers/export.xlsx
const exportDriversExcel = async (req, res, next) => {
    try {
        const rows = await loadDriversForExport(req.query);
        sendExcel(res, {
            rows: driverExportRows(rows),
            sheetName: "Drivers",
            filename: stampFilename("drivers", "xlsx"),
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

// GET /admin/drivers/export.pdf
const exportDriversPdf = async (req, res, next) => {
    try {
        const rows = await loadDriversForExport(req.query);
        const mapped = driverExportRows(rows);
        await sendPdfTable(res, {
            title: "Drivers",
            filename: stampFilename("drivers", "pdf"),
            columns: [
                { header: "#", width: 28 },
                { header: "ID", width: 70 },
                { header: "Name", width: 100 },
                { header: "Phone", width: 70 },
                { header: "Status", width: 55 },
                { header: "Avail.", width: 45 },
                { header: "Verify", width: 60 },
                { header: "Vendor", width: 90 },
                { header: "City", width: 70 },
            ],
            rows: mapped.map((r) => [
                r["Sr. No."],
                r["Unique ID"],
                r.Name,
                r.Phone,
                r.Status,
                r.Availability,
                r.Verification,
                r.Vendor,
                r.City,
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
    createDriver,
    getDrivers,
    getDriverById,
    updateDriver,
    changeDriverStatus,
    changeDriverVerification,
    deleteDriver,
    exportDriversExcel,
    exportDriversPdf,
};
