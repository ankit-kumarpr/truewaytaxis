const odm = require("../db/odm");
const Vehicle = require("../models/Vehicle");
const CarCategory = require("../models/CarCategory");
const Vendor = require("../models/Vendor");
const Driver = require("../models/Driver");
const { removeLocalFile } = require("../config/upload");
const { uploadFile, destroyByUrl, isCloudinaryConfigured } = require("../config/cloudinary");
const { allocateUniqueId } = require("../utils/idSeries");
const { notifyAdmins } = require("../services/notification.service");
const {
    lookupVehicleRc,
    normalizeRcNumber,
    summarizeRc,
    toDisplayRows,
} = require("../services/rcLookup.service");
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

const parseJsonField = (value, fallback) => {
    if (value == null || value === "") return fallback;
    if (typeof value === "object") return value;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
};

const applyRcToDoc = (doc, lookup) => {
    if (!lookup) return;
    const summary = lookup.summary || summarizeRc(lookup.fields || {}, lookup.vehicleNumber);
    doc.rcData = lookup.fields || {};
    doc.rcDisplayRows = lookup.displayRows || toDisplayRows(lookup.fields || {});
    doc.rcFetchedAt = lookup.fetchedAt ? new Date(lookup.fetchedAt) : new Date();
    doc.ownerName = summary.ownerName || "";
    doc.manufacturer = summary.manufacturer || "";
    doc.makerModel = summary.makerModel || "";
    doc.fuelType = summary.fuelType || "";
    doc.vehicleClass = summary.vehicleClass || "";
    doc.color = summary.color || "";
    doc.registrationDate = summary.registrationDate || "";
    doc.chassisNumber = summary.chassisNumber || "";
    doc.engineNumber = summary.engineNumber || "";
    doc.insuranceValidity = summary.insuranceValidity || "";
    doc.fitnessUpto = summary.fitnessUpto || "";
    doc.puccUpto = summary.puccUpto || "";
    doc.rtoName = summary.rtoName || "";
    doc.emissionNorms = summary.emissionNorms || "";
    doc.rcStatus = summary.rcStatus || "";
    if (summary.vehicleNumber) doc.vehicleNumber = summary.vehicleNumber;
};

const toPublic = (doc) => {
    if (!doc) return null;
    const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
    delete obj.__v;
    delete obj._id;
    if (obj.category && typeof obj.category === "object") {
        obj.category = {
            id: String(obj.category._id || obj.category.id || ""),
            name: obj.category.name || "",
            description: obj.category.description || "",
        };
    } else if (obj.category) {
        obj.category = { id: String(obj.category), name: "", description: "" };
    } else {
        obj.category = null;
    }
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
    if (obj.driver && typeof obj.driver === "object") {
        obj.driver = {
            code: obj.driver.code || "",
            uniqueId: obj.driver.uniqueId || "",
            name: obj.driver.name || "",
            phone: obj.driver.phone || "",
            vendorCode:
                obj.driver.vendor && typeof obj.driver.vendor === "object"
                    ? obj.driver.vendor.code || ""
                    : "",
        };
    } else if (obj.driver) {
        obj.driver = { code: "", uniqueId: "", name: "", phone: "", vendorCode: "" };
    } else {
        obj.driver = null;
    }
    obj.availability = obj.availability === "BUSY" ? "BUSY" : "FREE";
    if (Array.isArray(obj.images)) {
        obj.images = obj.images.map((d) => {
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

const VEHICLE_POPULATE = [
    { path: "category", select: "name description status" },
    { path: "vendor", select: "code name uniqueId" },
    {
        path: "driver",
        select: "code name uniqueId phone vendor",
        populate: { path: "vendor", select: "code name" },
    },
];

/** Attach populates to a query (chainable). */
const withVehiclePopulate = (query) => query.populate(VEHICLE_POPULATE);

/** Populate a loaded document (returns Promise — do not chain). */
const populateVehicleDoc = async (doc) => {
    if (!doc) return doc;
    await doc.populate(VEHICLE_POPULATE);
    return doc;
};

/** Empty / none → unassign; otherwise resolve by public vendor code */
const resolveVendorRef = async (raw) => {
    const ref = String(raw || "").trim();
    if (!ref || ref === "none" || ref === "All") return null;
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

/** Empty / none → unassign; otherwise resolve by public driver code */
const resolveDriverRef = async (raw) => {
    const ref = String(raw || "").trim();
    if (!ref || ref === "none" || ref === "All") return null;
    if (!ref.startsWith("drv_")) {
        const err = new Error("Invalid driver reference");
        err.status = 400;
        throw err;
    }
    const driver = await Driver.findOne({ code: ref }).select("_id code name uniqueId phone vendor status");
    if (!driver) {
        const err = new Error("Driver not found");
        err.status = 404;
        throw err;
    }
    return driver;
};

const findVehicleByCode = async (code) => {
    const ref = String(code || "").trim();
    if (!ref || !ref.startsWith("veh_")) return null;
    return Vehicle.findOne({ code: ref });
};

const removeStoredImage = async (doc) => {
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
        const err = new Error("Cloudinary is not configured — cannot store images");
        err.status = 500;
        throw err;
    }
    try {
        const uploaded = await uploadFile(file.path, {
            folder: "taxi/vehicles",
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

const resolveCategory = async (raw) => {
    const ref = String(raw || "").trim();
    if (!ref || !odm.Types.ObjectId.isValid(ref)) {
        const err = new Error("Car category is required");
        err.status = 400;
        throw err;
    }
    const cat = await CarCategory.findById(ref);
    if (!cat) {
        const err = new Error("Car category not found");
        err.status = 404;
        throw err;
    }
    if (cat.status === "INACTIVE") {
        const err = new Error("Selected car category is inactive");
        err.status = 400;
        throw err;
    }
    return cat;
};

const parseRcPayloadFromBody = (body) => {
    const rcData = parseJsonField(body.rcData, null);
    const rcDisplayRows = parseJsonField(body.rcDisplayRows, null);
    if (!rcData || typeof rcData !== "object") return null;
    const vehicleNumber = normalizeRcNumber(body.vehicleNumber || rcData.registration_number || "");
    return {
        vehicleNumber,
        fields: rcData,
        displayRows: Array.isArray(rcDisplayRows) ? rcDisplayRows : toDisplayRows(rcData),
        summary: summarizeRc(rcData, vehicleNumber),
        fetchedAt: body.rcFetchedAt || new Date().toISOString(),
    };
};

// POST /admin/vehicles/lookup-rc  { vehicleNumber }
const lookupRc = async (req, res, next) => {
    try {
        const number = req.body?.vehicleNumber || req.body?.rc_number || req.query?.vehicleNumber;
        const data = await lookupVehicleRc(number);
        res.status(200).json({ success: true, data });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

// POST /admin/vehicles/create
const createVehicle = async (req, res, next) => {
    const uploadedFiles = [];
    try {
        const body = req.body || {};
        const vehicleNumber = normalizeRcNumber(body.vehicleNumber);
        if (!vehicleNumber) {
            return res.status(400).json({ success: false, message: "Vehicle number is required" });
        }

        const existing = await Vehicle.findOne({ vehicleNumber });
        if (existing) {
            return res.status(409).json({ success: false, message: "Vehicle number already registered" });
        }

        const category = await resolveCategory(body.category);
        const setVendor = Object.prototype.hasOwnProperty.call(body, "vendor");
        const setDriver = Object.prototype.hasOwnProperty.call(body, "driver");
        const vendorDoc = setVendor ? await resolveVendorRef(body.vendor) : null;
        const driverDoc = setDriver ? await resolveDriverRef(body.driver) : null;

        let lookup = parseRcPayloadFromBody(body);
        if (!lookup || !Object.keys(lookup.fields || {}).length) {
            // Auto-fetch if client didn't send RC blob
            try {
                lookup = await lookupVehicleRc(vehicleNumber);
            } catch (err) {
                // Allow create without RC if lookup fails — but warn via message only when forced
                if (body.requireRc === "1" || body.requireRc === true) {
                    return res.status(err.status || 422).json({
                        success: false,
                        message: err.message || "Could not fetch RC details",
                    });
                }
                lookup = null;
            }
        }

        const files = req.files?.images || [];
        if (files.length > 5) {
            return res.status(400).json({ success: false, message: "Maximum 5 vehicle images allowed" });
        }

        for (const file of files) {
            const img = await uploadOne(file, "image", file.originalname);
            if (img) uploadedFiles.push(img);
        }

        const uniqueId = await allocateUniqueId("vehicle");
        const doc = new Vehicle({
            uniqueId,
            vehicleNumber,
            category: category._id,
            vendor: setVendor ? (vendorDoc ? vendorDoc._id : null) : null,
            driver: setDriver ? (driverDoc ? driverDoc._id : null) : null,
            images: uploadedFiles,
            status: ["ACTIVE", "INACTIVE"].includes(body.status) ? body.status : "ACTIVE",
            createdBy: req.user?._id || null,
        });

        if (lookup) applyRcToDoc(doc, lookup);

        await doc.save();
        await populateVehicleDoc(doc);

        await notifyAdmins("VEHICLES", {
            title: "New vehicle",
            message: `${doc.uniqueId || doc.vehicleNumber || doc.code || ""} — ${
                doc.vehicleNumber || ""
            }`,
            link: `/vehicles/${doc.code}`,
            meta: { vehicleCode: doc.code },
            excludeUserId: req.user?._id,
        });

        res.status(201).json({ success: true, data: toPublic(doc), message: "Vehicle created" });
    } catch (error) {
        for (const img of uploadedFiles) {
            await removeStoredImage(img).catch(() => {});
        }
        if (error?.code === 11000) {
            return res.status(409).json({ success: false, message: "Vehicle number already exists" });
        }
        next(error);
    }
};

// GET /admin/vehicles/list
const buildVehicleFilter = async (query) => {
    const { search, status, category, vendor, driver, availability } = query;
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
        if (av === "BUSY") {
            filter.availability = "BUSY";
        } else {
            filter.availability = { $ne: "BUSY" };
        }
    }
    if (category && odm.Types.ObjectId.isValid(category)) {
        filter.category = category;
    }
    if (vendor) {
        if (vendor === "none" || vendor === "unassigned") {
            filter.vendor = null;
        } else {
            const v = await resolveVendorRef(vendor);
            filter.vendor = v._id;
        }
    }
    if (driver) {
        if (driver === "none" || driver === "unassigned") {
            filter.driver = null;
        } else {
            const d = await resolveDriverRef(driver);
            filter.driver = d._id;
        }
    }
    if (search) {
        const rx = { $regex: escapeRegex(String(search)), $options: "i" };
        filter.$or = [
            { vehicleNumber: rx },
            { uniqueId: rx },
            { ownerName: rx },
            { makerModel: rx },
            { manufacturer: rx },
            { fuelType: rx },
        ];
    }
    return filter;
};

const getVehicles = async (req, res, next) => {
    try {
        const { page = 1, limit = 10 } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);
        const filter = await buildVehicleFilter(req.query);

        const [total, rows] = await Promise.all([
            Vehicle.countDocuments(filter),
            withVehiclePopulate(
                Vehicle.find(filter).skip(skip).limit(limitNum).sort({ createdAt: -1 })
            ),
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

// GET /admin/vehicles/details/:code
const getVehicleById = async (req, res, next) => {
    try {
        const doc = await findVehicleByCode(req.params.code);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Vehicle not found" });
        }
        await populateVehicleDoc(doc);
        res.status(200).json({ success: true, data: toPublic(doc) });
    } catch (error) {
        next(error);
    }
};

// PATCH /admin/vehicles/update/:code
const updateVehicle = async (req, res, next) => {
    const newUploads = [];
    try {
        const doc = await findVehicleByCode(req.params.code);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Vehicle not found" });
        }

        const body = req.body || {};

        if (body.vehicleNumber != null) {
            const vehicleNumber = normalizeRcNumber(body.vehicleNumber);
            if (!vehicleNumber) {
                return res.status(400).json({ success: false, message: "Vehicle number is required" });
            }
            if (vehicleNumber !== doc.vehicleNumber) {
                const clash = await Vehicle.findOne({ vehicleNumber, _id: { $ne: doc._id } });
                if (clash) {
                    return res.status(409).json({ success: false, message: "Vehicle number already registered" });
                }
                doc.vehicleNumber = vehicleNumber;
            }
        }

        if (body.category != null) {
            const category = await resolveCategory(body.category);
            doc.category = category._id;
        }

        if (Object.prototype.hasOwnProperty.call(body, "vendor")) {
            const vendorDoc = await resolveVendorRef(body.vendor);
            doc.vendor = vendorDoc ? vendorDoc._id : null;
        }

        if (Object.prototype.hasOwnProperty.call(body, "driver")) {
            const driverDoc = await resolveDriverRef(body.driver);
            doc.driver = driverDoc ? driverDoc._id : null;
        }

        if (body.status && ["ACTIVE", "INACTIVE"].includes(body.status)) {
            doc.status = body.status;
        }

        const lookup = parseRcPayloadFromBody(body);
        if (lookup && Object.keys(lookup.fields || {}).length) {
            applyRcToDoc(doc, lookup);
        } else if (body.refetchRc === "1" || body.refetchRc === true) {
            const fresh = await lookupVehicleRc(doc.vehicleNumber);
            applyRcToDoc(doc, fresh);
        }

        const removeIds = parseJsonField(body.removeImageIds, []);
        if (Array.isArray(removeIds) && removeIds.length) {
            const keep = [];
            for (const img of doc.images || []) {
                if (removeIds.includes(String(img._id))) {
                    await removeStoredImage(img);
                } else {
                    keep.push(img);
                }
            }
            doc.images = keep;
        }

        const files = req.files?.images || [];
        const room = Math.max(0, 5 - (doc.images?.length || 0));
        if (files.length > room) {
            return res.status(400).json({
                success: false,
                message: `Only ${room} more image(s) allowed (max 5)`,
            });
        }
        for (const file of files) {
            const img = await uploadOne(file, "image", file.originalname);
            if (img) {
                newUploads.push(img);
                doc.images.push(img);
            }
        }

        await doc.save();
        await populateVehicleDoc(doc);
        res.status(200).json({ success: true, data: toPublic(doc), message: "Vehicle updated" });
    } catch (error) {
        for (const img of newUploads) {
            await removeStoredImage(img).catch(() => {});
        }
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        if (error?.code === 11000) {
            return res.status(409).json({ success: false, message: "Vehicle number already exists" });
        }
        next(error);
    }
};

// PATCH /admin/vehicles/status/:code
const changeVehicleStatus = async (req, res, next) => {
    try {
        const { status } = req.body || {};
        if (!["ACTIVE", "INACTIVE"].includes(status)) {
            return res.status(400).json({ success: false, message: "Invalid status. Use ACTIVE or INACTIVE" });
        }
        const doc = await findVehicleByCode(req.params.code);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Vehicle not found" });
        }
        doc.status = status;
        await doc.save();
        await populateVehicleDoc(doc);
        res.status(200).json({
            success: true,
            data: toPublic(doc),
            message: `Vehicle marked as ${status}`,
        });
    } catch (error) {
        next(error);
    }
};

// DELETE /admin/vehicles/:code
const deleteVehicle = async (req, res, next) => {
    try {
        const doc = await findVehicleByCode(req.params.code);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Vehicle not found" });
        }
        for (const img of doc.images || []) {
            await removeStoredImage(img).catch(() => {});
        }
        await doc.deleteOne();
        res.status(200).json({ success: true, message: "Vehicle deleted successfully" });
    } catch (error) {
        next(error);
    }
};

const loadVehiclesForExport = async (query) => {
    const filter = await buildVehicleFilter(query);
    return withVehiclePopulate(
        Vehicle.find(filter).sort({ createdAt: -1 }).limit(MAX_EXPORT_ROWS)
    );
};

const vehicleExportRows = (rows) =>
    rows.map((v, idx) => {
        const obj = typeof v.toObject === "function" ? v.toObject() : v;
        return {
            "Sr. No.": idx + 1,
            "Unique ID": obj.uniqueId || "",
            Code: obj.code || "",
            "Vehicle No": obj.vehicleNumber || "",
            Category: obj.category?.name || "",
            "Maker / Model": obj.makerModel || "",
            Manufacturer: obj.manufacturer || "",
            "Fuel Type": obj.fuelType || "",
            "Owner Name": obj.ownerName || "",
            Status: obj.status || "",
            Availability: obj.availability || "FREE",
            Vendor: obj.vendor?.name || obj.vendor?.uniqueId || "",
            Driver: obj.driver?.name || obj.driver?.uniqueId || "",
            "Created At": obj.createdAt ? new Date(obj.createdAt).toISOString() : "",
        };
    });

// GET /admin/vehicles/export.xlsx
const exportVehiclesExcel = async (req, res, next) => {
    try {
        const rows = await loadVehiclesForExport(req.query);
        sendExcel(res, {
            rows: vehicleExportRows(rows),
            sheetName: "Vehicles",
            filename: stampFilename("vehicles", "xlsx"),
        });
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        next(error);
    }
};

// GET /admin/vehicles/export.pdf
const exportVehiclesPdf = async (req, res, next) => {
    try {
        const rows = await loadVehiclesForExport(req.query);
        const mapped = vehicleExportRows(rows);
        await sendPdfTable(res, {
            title: "Vehicles",
            filename: stampFilename("vehicles", "pdf"),
            columns: [
                { header: "#", width: 28 },
                { header: "Vehicle No", width: 85 },
                { header: "Category", width: 80 },
                { header: "Model", width: 90 },
                { header: "Status", width: 55 },
                { header: "Avail.", width: 45 },
                { header: "Vendor", width: 90 },
                { header: "Driver", width: 90 },
            ],
            rows: mapped.map((r) => [
                r["Sr. No."],
                r["Vehicle No"],
                r.Category,
                r["Maker / Model"],
                r.Status,
                r.Availability,
                r.Vendor,
                r.Driver,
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
    lookupRc,
    createVehicle,
    getVehicles,
    getVehicleById,
    updateVehicle,
    changeVehicleStatus,
    deleteVehicle,
    exportVehiclesExcel,
    exportVehiclesPdf,
};
