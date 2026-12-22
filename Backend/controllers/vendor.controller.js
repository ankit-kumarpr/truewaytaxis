const crypto = require("crypto");
const odm = require("../db/odm");
const XLSX = require("xlsx");
const Vendor = require("../models/Vendor");
const VendorType = require("../models/VendorType");
const Driver = require("../models/Driver");
const { removeLocalFile } = require("../config/upload");
const { uploadFile, destroyByUrl, isCloudinaryConfigured } = require("../config/cloudinary");
const { allocateUniqueId } = require("../utils/idSeries");
const { notifyAdmins } = require("../services/notification.service");
const {
    getGlobalVendorSharePercent,
    resolveShare,
} = require("../utils/vendorShare");

const makeVendorCode = () => `vnd_${crypto.randomBytes(10).toString("hex")}`;

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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

const digitsOnly = (v, max) => String(v || "").replace(/\D/g, "").slice(0, max);

const SINGLE_DOC_KEYS = [
    "cancelledCheque",
    "aadhaar",
    "pan",
    "companyRegistration",
    "gstCertificate",
];

/** Never expose record id in API payloads used by the SPA */
const toPublic = (doc, globalShare = 80) => {
    if (!doc) return null;
    const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
    delete obj.password;
    delete obj.__v;
    delete obj._id;
    if (obj.vendorType && typeof obj.vendorType === "object") {
        const typeId = obj.vendorType._id || obj.vendorType.id;
        obj.vendorType = {
            id: typeId ? String(typeId) : "",
            name: obj.vendorType.name || "",
            status: obj.vendorType.status || "",
        };
    } else if (obj.vendorType) {
        obj.vendorType = { id: String(obj.vendorType), name: "", status: "" };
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
    Object.assign(obj, resolveShare(obj.sharePercent, globalShare));
    return obj;
};

const ensureVendorCode = async (doc) => {
    if (!doc) return null;
    if (doc.code) return doc;
    doc.code = makeVendorCode();
    await doc.save();
    return doc;
};

/** Resolve by opaque public code only (not record id) */
const findVendorByCode = async (code, { withPassword = false } = {}) => {
    const ref = String(code || "").trim();
    if (!ref || !ref.startsWith("vnd_")) return null;
    let q = Vendor.findOne({ code: ref });
    if (withPassword) q = q.select("+password");
    const doc = await q;
    return ensureVendorCode(doc);
};

const buildFilter = (query) => {
    const { search, status, vendorType, city, state } = query;
    const filter = {};

    if (status) {
        if (!["ACTIVE", "INACTIVE"].includes(status)) {
            const err = new Error("Invalid status. Use ACTIVE or INACTIVE");
            err.status = 400;
            throw err;
        }
        filter.status = status;
    }

    if (vendorType) {
        if (!odm.Types.ObjectId.isValid(vendorType)) {
            const err = new Error("Invalid vendor type ID format");
            err.status = 400;
            throw err;
        }
        filter.vendorType = vendorType;
    }

    if (city) {
        filter["address.city"] = { $regex: escapeRegex(String(city)), $options: "i" };
    }
    if (state) {
        filter["address.state"] = { $regex: escapeRegex(String(state)), $options: "i" };
    }

    if (search) {
        const rx = { $regex: escapeRegex(String(search)), $options: "i" };
        filter.$or = [
            { name: rx },
            { contactPerson: rx },
            { ownerName: rx },
            { phone: rx },
            { alternatePhone: rx },
            { email: rx },
            { username: rx },
            { gstNumber: rx },
            { panNumber: rx },
            { "address.city": rx },
            { "address.state": rx },
        ];
    }

    return filter;
};

const validateCore = ({ name, vendorType, phone, email, username, password, isCreate, address }) => {
    if (!name || !String(name).trim()) {
        const err = new Error("Company / vendor name is required");
        err.status = 400;
        throw err;
    }
    if (!odm.Types.ObjectId.isValid(vendorType)) {
        const err = new Error("Vendor type is required");
        err.status = 400;
        throw err;
    }

    const phoneDigits = digitsOnly(phone, 10);
    if (phoneDigits.length !== 10) {
        const err = new Error("Mobile number must be exactly 10 digits");
        err.status = 400;
        throw err;
    }

    // Login email / username / password are optional; validate only when provided
    const loginEmail = email != null ? String(email).trim().toLowerCase() : "";
    const loginUsername = username != null ? String(username).trim().toLowerCase() : "";
    const loginPass = password != null ? String(password) : "";
    if (loginEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginEmail)) {
        const err = new Error("Enter a valid login email");
        err.status = 400;
        throw err;
    }
    if (loginUsername && !/^[a-z0-9._-]{3,40}$/.test(loginUsername)) {
        const err = new Error(
            "Username must be 3–40 chars (letters, numbers, . _ -)"
        );
        err.status = 400;
        throw err;
    }
    if (loginPass && loginPass.length < 6) {
        const err = new Error("Password must be at least 6 characters");
        err.status = 400;
        throw err;
    }
    if (loginPass && !loginEmail && !loginUsername) {
        const err = new Error("Email or username is required when setting a password");
        err.status = 400;
        throw err;
    }

    const line1 = address?.line1 != null ? String(address.line1).trim() : "";
    const city = address?.city != null ? String(address.city).trim() : "";
    const state = address?.state != null ? String(address.state).trim() : "";
    const pincode = digitsOnly(address?.pincode, 6);

    if (!line1 || !city || !state) {
        const err = new Error("Address line 1, city and state are required");
        err.status = 400;
        throw err;
    }
    if (pincode.length !== 6) {
        const err = new Error("PIN code must be exactly 6 digits");
        err.status = 400;
        throw err;
    }

    return { phoneDigits, pincode };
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
            folder: "taxi/vendors",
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

const collectUploadedDocs = async (req) => {
    const files = req.files || {};
    const out = [];

    for (const key of SINGLE_DOC_KEYS) {
        const file = files[key]?.[0];
        if (!file) continue;
        const doc = await uploadOne(file, key, key);
        if (doc) out.push(doc);
    }

    const others = files.others || [];
    for (let i = 0; i < others.length; i++) {
        const doc = await uploadOne(others[i], "other", others[i].originalname || `Other ${i + 1}`);
        if (doc) out.push(doc);
    }

    return out;
};

const applyPayload = (doc, body, { phoneDigits, pincode }, isCreate) => {
    const addressIn = parseJsonField(body.address, body.address || {});
    const emergencyIn = parseJsonField(body.emergencyContact, body.emergencyContact || {});
    const bankIn = parseJsonField(body.bank, body.bank || {});

    doc.name = String(body.name).trim();
    doc.vendorType = body.vendorType;
    // TODO: re-enable when Contact Person / Owner Name are collected again on vendor form
    // doc.contactPerson = body.contactPerson != null ? String(body.contactPerson).trim() : "";
    // doc.ownerName = body.ownerName != null ? String(body.ownerName).trim() : "";
    if (doc.contactPerson == null) doc.contactPerson = "";
    if (doc.ownerName == null) doc.ownerName = "";
    doc.phone = phoneDigits;
    doc.alternatePhone = digitsOnly(body.alternatePhone, 10);
    doc.gstNumber = body.gstNumber != null ? String(body.gstNumber).trim().toUpperCase() : "";
    doc.companyRegistrationNo =
        body.companyRegistrationNo != null ? String(body.companyRegistrationNo).trim() : "";
    doc.panNumber = body.panNumber != null ? String(body.panNumber).trim().toUpperCase() : "";
    doc.aadhaarNumber = digitsOnly(body.aadhaarNumber, 12);

    doc.address = {
        line1: String(addressIn.line1 || "").trim(),
        line2: String(addressIn.line2 || "").trim(),
        city: String(addressIn.city || "").trim(),
        state: String(addressIn.state || "").trim(),
        pincode,
        country: String(addressIn.country || "India").trim() || "India",
    };

    doc.emergencyContact = {
        name: String(emergencyIn.name || "").trim(),
        relationship: String(emergencyIn.relationship || "").trim(),
        phone: digitsOnly(emergencyIn.phone, 10),
    };

    doc.bank = {
        accountHolderName: String(bankIn.accountHolderName || "").trim(),
        bankName: String(bankIn.bankName || "").trim(),
        accountNumber: String(bankIn.accountNumber || "").trim(),
        ifscCode: String(bankIn.ifscCode || "").trim().toUpperCase(),
    };

    if (body.email != null) {
        const nextEmail = String(body.email).trim().toLowerCase();
        doc.email = nextEmail || null;
    }
    if (body.username != null) {
        const nextUsername = String(body.username).trim().toLowerCase();
        doc.username = nextUsername || null;
    }

    if (body.password != null && String(body.password).trim() !== "") {
        doc.password = String(body.password);
    }

    if (body.status && ["ACTIVE", "INACTIVE"].includes(body.status)) {
        doc.status = body.status;
    }

    // Share %: useGlobalShare → null (company default). Else 0–100 override.
    const isTruthy = (v) => v === true || v === "true" || v === "1" || v === 1;
    const isFalsy = (v) => v === false || v === "false" || v === "0" || v === 0;
    if (body.useGlobalShare != null || body.sharePercent !== undefined) {
        if (isTruthy(body.useGlobalShare)) {
            doc.sharePercent = null;
        } else if (body.sharePercent === "" || body.sharePercent === null) {
            if (isFalsy(body.useGlobalShare)) {
                const err = new Error("sharePercent is required when not using company default");
                err.status = 400;
                throw err;
            }
            doc.sharePercent = null;
        } else {
            const pct = Number(body.sharePercent);
            if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
                const err = new Error("sharePercent must be between 0 and 100");
                err.status = 400;
                throw err;
            }
            doc.sharePercent = Math.round(pct * 100) / 100;
        }
    } else if (isCreate) {
        doc.sharePercent = null;
    }
};

const mergeDocuments = async (existing, uploaded, removeIds) => {
    let docs = Array.isArray(existing) ? [...existing] : [];

    const removeSet = new Set(
        (Array.isArray(removeIds) ? removeIds : []).map((id) => String(id))
    );

    if (removeSet.size) {
        const keep = [];
        for (const d of docs) {
            const did = String(d._id || d.id || "");
            if (removeSet.has(did)) {
                await removeStoredDocument(d);
            } else {
                keep.push(d);
            }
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

// POST /admin/vendors/create
const createVendor = async (req, res, next) => {
    try {
        const body = req.body || {};
        const address = parseJsonField(body.address, {});
        const { phoneDigits, pincode } = validateCore({
            name: body.name,
            vendorType: body.vendorType,
            phone: body.phone,
            email: body.email,
            username: body.username,
            password: body.password,
            isCreate: true,
            address,
        });

        const loginEmail = String(body.email || "").trim().toLowerCase();
        const loginUsername = String(body.username || "").trim().toLowerCase();
        if (loginEmail) {
            const emailClash = await Vendor.findOne({ email: loginEmail });
            if (emailClash) {
                return res.status(409).json({
                    success: false,
                    message: "A vendor with this email already exists",
                });
            }
        }
        if (loginUsername) {
            const usernameClash = await Vendor.findOne({ username: loginUsername });
            if (usernameClash) {
                return res.status(409).json({
                    success: false,
                    message: "A vendor with this username already exists",
                });
            }
        }

        const typeDoc = await VendorType.findById(body.vendorType);
        if (!typeDoc) {
            return res.status(404).json({ success: false, message: "Vendor type not found" });
        }
        if (typeDoc.status !== "ACTIVE") {
            return res.status(400).json({
                success: false,
                message: "Cannot create vendor under an INACTIVE vendor type",
            });
        }

        const uploaded = await collectUploadedDocs(req);
        const uniqueId = await allocateUniqueId("vendor");

        const doc = new Vendor();
        applyPayload(doc, body, { phoneDigits, pincode }, true);
        doc.uniqueId = uniqueId;
        doc.documents = uploaded;
        doc.createdBy = req.user?._id || null;
        await doc.save();

        const populated = await Vendor.findOne({ code: doc.code })
            .populate("vendorType", "name status")
            .lean();

        await notifyAdmins("VENDORS", {
            title: "New vendor",
            message: `${doc.uniqueId || doc.code || ""} — ${doc.name || ""}`,
            link: `/vendors/${doc.code}`,
            meta: { vendorCode: doc.code },
            excludeUserId: req.user?._id,
        });

        const globalShare = await getGlobalVendorSharePercent();
        res.status(201).json({ success: true, data: toPublic(populated, globalShare) });
    } catch (error) {
        next(error);
    }
};

/**
 * Convert a driver into a vendor.
 * POST /admin/drivers/:code/convert
 * Body: vendor fields (name, vendorType, email, password, address, …)
 * On success: driver.status = INACTIVE, convertedVendor set (status enum unchanged beyond INACTIVE).
 */
const convertDriverToVendor = async (req, res, next) => {
    try {
        const driverCode = String(req.params.code || "").trim();
        if (!driverCode.startsWith("drv_")) {
            return res.status(400).json({ success: false, message: "Invalid driver reference" });
        }

        const driver = await Driver.findOne({ code: driverCode });
        if (!driver) {
            return res.status(404).json({ success: false, message: "Driver not found" });
        }

        if (driver.convertedVendor) {
            const existing = await Vendor.findById(driver.convertedVendor)
                .populate("vendorType", "name status")
                .lean();
            if (existing) {
                const globalShare = await getGlobalVendorSharePercent();
                return res.status(409).json({
                    success: false,
                    message: "Driver already became a vendor",
                    data: toPublic(existing, globalShare),
                });
            }
        }

        const body = req.body || {};
        const addressIn = parseJsonField(body.address, {});
        const driverAddr = driver.address || {};

        const address = {
            line1:
                addressIn.line1 != null && String(addressIn.line1).trim() !== ""
                    ? String(addressIn.line1).trim()
                    : String(driverAddr.street || "").trim(),
            line2:
                addressIn.line2 != null && String(addressIn.line2).trim() !== ""
                    ? String(addressIn.line2).trim()
                    : String(driverAddr.locality || "").trim(),
            city:
                addressIn.city != null && String(addressIn.city).trim() !== ""
                    ? String(addressIn.city).trim()
                    : String(driverAddr.city || "").trim(),
            state:
                addressIn.state != null && String(addressIn.state).trim() !== ""
                    ? String(addressIn.state).trim()
                    : String(driverAddr.state || "").trim(),
            pincode:
                addressIn.pincode != null && String(addressIn.pincode).trim() !== ""
                    ? String(addressIn.pincode).trim()
                    : String(driverAddr.pincode || "").trim(),
            country: String(addressIn.country || "India").trim() || "India",
        };

        const name =
            body.name != null && String(body.name).trim() !== ""
                ? String(body.name).trim()
                : String(driver.name || "").trim();
        const phone =
            body.phone != null && String(body.phone).trim() !== ""
                ? body.phone
                : driver.phone;
        const email =
            body.email != null && String(body.email).trim() !== ""
                ? String(body.email).trim().toLowerCase()
                : String(driver.email || "").trim().toLowerCase();

        const payload = {
            ...body,
            name,
            phone,
            email,
            aadhaarNumber:
                body.aadhaarNumber != null && String(body.aadhaarNumber).trim() !== ""
                    ? body.aadhaarNumber
                    : driver.aadhaarNumber,
            contactPerson:
                body.contactPerson != null
                    ? body.contactPerson
                    : driver.name,
            ownerName: body.ownerName != null ? body.ownerName : driver.name,
            address,
        };

        const { phoneDigits, pincode } = validateCore({
            name: payload.name,
            vendorType: payload.vendorType,
            phone: payload.phone,
            email: payload.email,
            username: payload.username,
            password: payload.password,
            isCreate: true,
            address,
        });

        const typeDoc = await VendorType.findById(payload.vendorType);
        if (!typeDoc) {
            return res.status(404).json({ success: false, message: "Vendor type not found" });
        }
        if (typeDoc.status !== "ACTIVE") {
            return res.status(400).json({
                success: false,
                message: "Cannot create vendor under an INACTIVE vendor type",
            });
        }

        const loginEmail = String(payload.email || "").trim().toLowerCase();
        const loginUsername = String(payload.username || "").trim().toLowerCase();
        if (loginEmail) {
            const emailClash = await Vendor.findOne({ email: loginEmail });
            if (emailClash) {
                return res.status(409).json({
                    success: false,
                    message: "A vendor with this email already exists",
                });
            }
        }
        if (loginUsername) {
            const usernameClash = await Vendor.findOne({ username: loginUsername });
            if (usernameClash) {
                return res.status(409).json({
                    success: false,
                    message: "A vendor with this username already exists",
                });
            }
        }

        const uploaded = await collectUploadedDocs(req);
        const uploadedKeys = new Set(uploaded.map((d) => d.key));
        // Carry over driver docs that weren't replaced by a new upload
        for (const d of driver.documents || []) {
            if (!d?.url) continue;
            let key = d.key || "other";
            if (key === "drivingLicence") key = "other";
            if (key !== "other" && uploadedKeys.has(key)) continue;
            uploaded.push({
                key,
                name:
                    d.name ||
                    (key === "aadhaar"
                        ? "Aadhaar Card"
                        : key === "drivingLicence"
                          ? "Driving Licence"
                          : "Document"),
                url: d.url,
                publicId: d.publicId || "",
                resourceType: d.resourceType || "image",
                originalName: d.originalName || "",
                mimeType: d.mimeType || "",
                size: d.size || 0,
                uploadedAt: new Date(),
            });
            if (key !== "other") uploadedKeys.add(key);
        }

        const uniqueId = await allocateUniqueId("vendor");
        const vendorDoc = new Vendor();
        applyPayload(vendorDoc, payload, { phoneDigits, pincode }, true);
        vendorDoc.uniqueId = uniqueId;
        vendorDoc.documents = uploaded;
        vendorDoc.convertedFromDriver = driver._id;
        vendorDoc.createdBy = req.user?._id || null;
        vendorDoc.status = "ACTIVE";
        await vendorDoc.save();

        driver.convertedVendor = vendorDoc._id;
        driver.convertedAt = new Date();
        driver.status = "INACTIVE";
        // Clear employer assignment — they are now a vendor themselves
        driver.vendor = null;
        await driver.save();

        const populated = await Vendor.findOne({ code: vendorDoc.code })
            .populate("vendorType", "name status")
            .lean();

        const globalShare = await getGlobalVendorSharePercent();
        res.status(201).json({
            success: true,
            data: toPublic(populated, globalShare),
            message: "Driver converted to vendor",
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        if (error?.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Vendor email or ID already exists",
            });
        }
        next(error);
    }
};

const backfillMissingCodes = async () => {
    const missing = await Vendor.find({
        $or: [{ code: { $exists: false } }, { code: null }, { code: "" }],
    }).select("_id code");
    for (const row of missing) {
        let attempts = 0;
        while (attempts < 5) {
            attempts += 1;
            try {
                await Vendor.collection.updateOne(
                    { _id: row._id },
                    { $set: { code: makeVendorCode() } }
                );
                break;
            } catch (err) {
                if (err?.code !== 11000 || attempts >= 5) throw err;
            }
        }
    }
};

// GET /admin/vendors/list
const getVendors = async (req, res, next) => {
    try {
        await backfillMissingCodes();
        const { page = 1, limit = 10 } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);
        const filter = buildFilter(req.query);

        const [total, rows, globalShare] = await Promise.all([
            Vendor.countDocuments(filter),
            Vendor.find(filter)
                .populate("vendorType", "name status")
                .skip(skip)
                .limit(limitNum)
                .sort({ createdAt: -1 })
                .lean(),
            getGlobalVendorSharePercent(),
        ]);

        res.status(200).json({
            success: true,
            data: rows.map((row) => toPublic(row, globalShare)),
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

// GET /admin/vendors/details/:code
const getVendorById = async (req, res, next) => {
    try {
        const doc = await findVendorByCode(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Vendor not found" });
        }

        await doc.populate("vendorType", "name status");
        const globalShare = await getGlobalVendorSharePercent();
        res.status(200).json({ success: true, data: toPublic(doc, globalShare) });
    } catch (error) {
        next(error);
    }
};

// PATCH /admin/vendors/update/:code
const updateVendor = async (req, res, next) => {
    try {
        const doc = await findVendorByCode(req.params.id, { withPassword: true });
        if (!doc) {
            return res.status(404).json({ success: false, message: "Vendor not found" });
        }

        const body = req.body || {};
        const address = parseJsonField(body.address, doc.address || {});
        const { phoneDigits, pincode } = validateCore({
            name: body.name != null ? body.name : doc.name,
            vendorType: body.vendorType != null ? body.vendorType : doc.vendorType,
            phone: body.phone != null ? body.phone : doc.phone,
            email: body.email != null ? body.email : doc.email,
            username: body.username != null ? body.username : doc.username,
            password: body.password,
            isCreate: false,
            address: {
                line1: address.line1 != null ? address.line1 : doc.address?.line1,
                city: address.city != null ? address.city : doc.address?.city,
                state: address.state != null ? address.state : doc.address?.state,
                pincode: address.pincode != null ? address.pincode : doc.address?.pincode,
                line2: address.line2,
                country: address.country,
            },
        });

        if (body.vendorType) {
            const typeDoc = await VendorType.findById(body.vendorType);
            if (!typeDoc) {
                return res.status(404).json({ success: false, message: "Vendor type not found" });
            }
        }

        const nextEmail =
            body.email != null ? String(body.email).trim().toLowerCase() : doc.email;
        const nextUsername =
            body.username != null
                ? String(body.username).trim().toLowerCase()
                : doc.username;
        if (nextEmail) {
            const emailClash = await Vendor.findOne({
                email: nextEmail,
                _id: { $ne: doc._id },
            });
            if (emailClash) {
                return res.status(409).json({
                    success: false,
                    message: "A vendor with this email already exists",
                });
            }
        }
        if (nextUsername) {
            const usernameClash = await Vendor.findOne({
                username: nextUsername,
                _id: { $ne: doc._id },
            });
            if (usernameClash) {
                return res.status(409).json({
                    success: false,
                    message: "A vendor with this username already exists",
                });
            }
        }

        const uploaded = await collectUploadedDocs(req);
        const removeIds = parseJsonField(body.removeDocumentIds, []);

        applyPayload(
            doc,
            {
                ...body,
                name: body.name != null ? body.name : doc.name,
                vendorType: body.vendorType != null ? body.vendorType : String(doc.vendorType),
                email: body.email != null ? body.email : doc.email,
                username: body.username != null ? body.username : doc.username,
                address,
                emergencyContact: parseJsonField(body.emergencyContact, doc.emergencyContact || {}),
                bank: parseJsonField(body.bank, doc.bank || {}),
            },
            { phoneDigits, pincode },
            false
        );

        doc.documents = await mergeDocuments(doc.documents, uploaded, removeIds);

        // Backfill unique ID for older vendors on edit
        if (!doc.uniqueId) {
            doc.uniqueId = await allocateUniqueId("vendor");
        }

        await doc.save();

        const populated = await Vendor.findOne({ code: doc.code })
            .populate("vendorType", "name status")
            .lean();
        const globalShare = await getGlobalVendorSharePercent();
        res.status(200).json({ success: true, data: toPublic(populated, globalShare) });
    } catch (error) {
        next(error);
    }
};

// PATCH /admin/vendors/status/:code
const changeVendorStatus = async (req, res, next) => {
    try {
        const { status } = req.body;
        if (!["ACTIVE", "INACTIVE"].includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid status value. Use ACTIVE or INACTIVE",
            });
        }

        const doc = await findVendorByCode(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Vendor not found" });
        }

        doc.status = status;
        await doc.save();

        const globalShare = await getGlobalVendorSharePercent();
        res.status(200).json({
            success: true,
            data: toPublic(doc, globalShare),
            message: `Vendor marked as ${status}`,
        });
    } catch (error) {
        next(error);
    }
};

// DELETE /admin/vendors/:code
const deleteVendor = async (req, res, next) => {
    try {
        const doc = await findVendorByCode(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Vendor not found" });
        }

        for (const d of doc.documents || []) {
            await removeStoredDocument(d);
        }

        await doc.deleteOne();
        res.status(200).json({ success: true, message: "Vendor deleted successfully" });
    } catch (error) {
        next(error);
    }
};

// GET /admin/vendors/export
const exportVendors = async (req, res, next) => {
    try {
        const filter = buildFilter(req.query);
        const rows = await Vendor.find(filter)
            .populate("vendorType", "name")
            .sort({ createdAt: -1 })
            .limit(5000)
            .lean();

        const sheetRows = rows.map((v, idx) => ({
            "Sr. No.": idx + 1,
            "Unique ID": v.uniqueId || "",
            "Vendor Name": v.name || "",
            "Vendor Type": v.vendorType?.name || "",
            "Contact Person": v.contactPerson || "",
            "Owner Name": v.ownerName || "",
            Phone: v.phone || "",
            "Alternate Phone": v.alternatePhone || "",
            Email: v.email || "",
            Username: v.username || "",
            GST: v.gstNumber || "",
            PAN: v.panNumber || "",
            Aadhaar: v.aadhaarNumber || "",
            "Company Reg No": v.companyRegistrationNo || "",
            "Address Line 1": v.address?.line1 || "",
            "Address Line 2": v.address?.line2 || "",
            City: v.address?.city || "",
            State: v.address?.state || "",
            Pincode: v.address?.pincode || "",
            Country: v.address?.country || "",
            "Bank Holder": v.bank?.accountHolderName || "",
            "Bank Name": v.bank?.bankName || "",
            "Account No": v.bank?.accountNumber || "",
            IFSC: v.bank?.ifscCode || "",
            Status: v.status || "",
            "Created At": v.createdAt ? new Date(v.createdAt).toISOString() : "",
        }));

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(sheetRows.length ? sheetRows : [{ Message: "No vendors" }]);
        XLSX.utils.book_append_sheet(wb, ws, "Vendors");
        const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

        const filename = `vendors-${new Date().toISOString().slice(0, 10)}.xlsx`;
        res.setHeader(
            "Content-Type",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        res.send(buffer);
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

module.exports = {
    createVendor,
    getVendors,
    getVendorById,
    updateVendor,
    changeVendorStatus,
    deleteVendor,
    exportVendors,
    convertDriverToVendor,
};
