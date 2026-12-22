const path = require("path");
const fs = require("fs");
const multer = require("multer");

const employeeUploadRoot = path.join(__dirname, "..", "uploads", "employees");
const companyUploadRoot = path.join(__dirname, "..", "uploads", "company");
const vendorUploadRoot = path.join(__dirname, "..", "uploads", "vendors");
const driverUploadRoot = path.join(__dirname, "..", "uploads", "drivers");
const vehicleUploadRoot = path.join(__dirname, "..", "uploads", "vehicles");
const customerUploadRoot = path.join(__dirname, "..", "uploads", "customers");
const leadUploadRoot = path.join(__dirname, "..", "uploads", "leads");
const quotationUploadRoot = path.join(__dirname, "..", "uploads", "quotations");

for (const dir of [
    employeeUploadRoot,
    companyUploadRoot,
    vendorUploadRoot,
    driverUploadRoot,
    vehicleUploadRoot,
    customerUploadRoot,
    leadUploadRoot,
    quotationUploadRoot,
]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

const allowedMime = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/avif",
    "application/pdf",
]);

const imageOnlyMime = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/avif",
]);

const diskStorage = (root) =>
    multer.diskStorage({
        destination: (req, file, cb) => cb(null, root),
        filename: (req, file, cb) => {
            const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
            cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}-${safe}`);
        },
    });

const employeeUpload = multer({
    storage: diskStorage(employeeUploadRoot),
    limits: { fileSize: 2 * 1024 * 1024, files: 15 },
    fileFilter: (req, file, cb) => {
        if (!allowedMime.has(file.mimetype)) {
            const error = new Error("Only jpg, png, webp, avif, or pdf files are allowed");
            error.status = 400;
            return cb(error);
        }
        cb(null, true);
    },
});

const companyUpload = multer({
    storage: diskStorage(companyUploadRoot),
    limits: { fileSize: 2 * 1024 * 1024, files: 4 },
    fileFilter: (req, file, cb) => {
        if (!imageOnlyMime.has(file.mimetype)) {
            const error = new Error("Only jpg, png, webp, or avif images are allowed");
            error.status = 400;
            return cb(error);
        }
        cb(null, true);
    },
});

const vendorUpload = multer({
    storage: diskStorage(vendorUploadRoot),
    limits: { fileSize: 8 * 1024 * 1024, files: 20 },
    fileFilter: (req, file, cb) => {
        if (!allowedMime.has(file.mimetype)) {
            const error = new Error("Only jpg, png, webp, avif, or pdf files are allowed");
            error.status = 400;
            return cb(error);
        }
        cb(null, true);
    },
});

const wrapUpload = (uploader, fields, sizeLabel = "2 MB") => (req, res, next) => {
    uploader.fields(fields)(req, res, (error) => {
        if (!error) return next();
        const message =
            error.code === "LIMIT_FILE_SIZE"
                ? `Each file must be ${sizeLabel} or smaller`
                : error.message || "Could not upload documents";
        return res.status(error.status || 400).json({ success: false, message });
    });
};

/** Any number of named docs: documents[0], documents[1], ... + documentNames[] */
const receiveEmployeeDocuments = wrapUpload(employeeUpload, [{ name: "documents", maxCount: 15 }]);

/** Company logo + payment QR */
const receiveCompanyMedia = wrapUpload(companyUpload, [
    { name: "logo", maxCount: 1 },
    { name: "qrCode", maxCount: 1 },
]);

/** Vendor docs — single keys + others[] */
const receiveVendorDocuments = wrapUpload(
    vendorUpload,
    [
        { name: "cancelledCheque", maxCount: 1 },
        { name: "aadhaar", maxCount: 1 },
        { name: "pan", maxCount: 1 },
        { name: "companyRegistration", maxCount: 1 },
        { name: "gstCertificate", maxCount: 1 },
        { name: "others", maxCount: 10 },
    ],
    "8 MB"
);

const driverUpload = multer({
    storage: diskStorage(driverUploadRoot),
    limits: { fileSize: 5 * 1024 * 1024, files: 20 },
    fileFilter: (req, file, cb) => {
        if (!allowedMime.has(file.mimetype)) {
            const error = new Error("Only jpg, png, webp, avif, or pdf files are allowed");
            error.status = 400;
            return cb(error);
        }
        cb(null, true);
    },
});

/** Driver — Aadhaar + DL + named other docs */
const receiveDriverDocuments = wrapUpload(
    driverUpload,
    [
        { name: "aadhaar", maxCount: 1 },
        { name: "drivingLicence", maxCount: 1 },
        { name: "others", maxCount: 10 },
    ],
    "5 MB"
);

const vehicleUpload = multer({
    storage: diskStorage(vehicleUploadRoot),
    limits: { fileSize: 5 * 1024 * 1024, files: 5 },
    fileFilter: (req, file, cb) => {
        if (!imageOnlyMime.has(file.mimetype)) {
            const error = new Error("Only jpg, png, webp, or avif images are allowed");
            error.status = 400;
            return cb(error);
        }
        cb(null, true);
    },
});

/** Vehicle gallery — max 5 images */
const receiveVehicleImages = wrapUpload(vehicleUpload, [{ name: "images", maxCount: 5 }], "5 MB");

const customerUpload = multer({
    storage: diskStorage(customerUploadRoot),
    limits: { fileSize: 5 * 1024 * 1024, files: 15 },
    fileFilter: (req, file, cb) => {
        if (!allowedMime.has(file.mimetype)) {
            const error = new Error("Only jpg, png, webp, avif, or pdf files are allowed");
            error.status = 400;
            return cb(error);
        }
        cb(null, true);
    },
});

/** Customer named documents — documents[] + documentNames */
const receiveCustomerDocuments = wrapUpload(
    customerUpload,
    [{ name: "documents", maxCount: 15 }],
    "5 MB"
);

const leadUpload = multer({
    storage: diskStorage(leadUploadRoot),
    limits: { fileSize: 5 * 1024 * 1024, files: 5 },
    fileFilter: (req, file, cb) => {
        const ok = new Set([
            "image/jpeg",
            "image/png",
            "application/pdf",
        ]);
        if (!ok.has(file.mimetype) && !["image/jpg"].includes(file.mimetype)) {
            const error = new Error("Only PDF, JPG, JPEG, or PNG files are allowed");
            error.status = 400;
            return cb(error);
        }
        cb(null, true);
    },
});

/** Lead booking docs / payment proof — single file fields */
const receiveLeadDocument = wrapUpload(
    leadUpload,
    [
        { name: "document", maxCount: 1 },
        { name: "file", maxCount: 1 },
        { name: "proof", maxCount: 1 },
    ],
    "5 MB"
);

const toDocumentMeta = (file, folder = "employees") => {
    if (!file) return null;
    return {
        url: `/uploads/${folder}/${file.filename}`,
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        uploadedAt: new Date(),
    };
};

const removeLocalFile = (fileOrDoc) => {
    if (!fileOrDoc) return;
    if (fileOrDoc.path) {
        fs.promises.unlink(fileOrDoc.path).catch(() => {});
        return;
    }
    if (!fileOrDoc.url || String(fileOrDoc.url).includes("cloudinary.com")) return;
    const filename = path.basename(fileOrDoc.url);
    fs.promises.unlink(path.join(employeeUploadRoot, filename)).catch(() => {});
};

module.exports = {
    receiveEmployeeDocuments,
    receiveCompanyMedia,
    receiveVendorDocuments,
    receiveDriverDocuments,
    receiveVehicleImages,
    receiveCustomerDocuments,
    receiveLeadDocument,
    toDocumentMeta,
    removeLocalFile,
    employeeUploadRoot,
    companyUploadRoot,
    vendorUploadRoot,
    driverUploadRoot,
    vehicleUploadRoot,
    customerUploadRoot,
    leadUploadRoot,
    quotationUploadRoot,
};
