const Company = require("../models/Company");
const { uploadFile, destroyByUrl, isCloudinaryConfigured } = require("../config/cloudinary");
const { removeLocalFile } = require("../config/upload");
const parseJsonField = (value, fallback) => {
    if (value == null || value === "") return fallback;
    if (typeof value === "object") return value;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
};

const emptyMedia = () => ({
    url: "",
    publicId: "",
    resourceType: "image",
    originalName: "",
    mimeType: "",
    size: 0,
    uploadedAt: undefined,
});

const uploadMedia = async (file, folder) => {
    if (!file) return null;
    if (!isCloudinaryConfigured()) {
        const err = new Error("Cloudinary is not configured");
        err.status = 500;
        throw err;
    }
    try {
        const uploaded = await uploadFile(file.path, {
            folder,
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

const destroyMedia = async (media) => {
    if (!media?.url && !media?.publicId) return;
    await destroyByUrl(media.url, media.publicId || undefined);
};

const getOrCreateCompany = async () => {
    let company = await Company.findOne({ key: "default" });
    if (!company) {
        company = await Company.create({ key: "default" });
    }
    return company;
};

const publicCompany = (doc) => {
    const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
    return obj;
};

/** GET /admin/company — view profile (singleton) */
const getCompany = async (req, res, next) => {
    try {
        const company = await getOrCreateCompany();
        res.status(200).json({ success: true, data: publicCompany(company) });
    } catch (error) {
        next(error);
    }
};

/** GET /admin/company/brand — name + logo for sidebar/favicon (any logged-in admin) */
const getCompanyBrand = async (req, res, next) => {
    try {
        const company = await getOrCreateCompany();
        res.status(200).json({
            success: true,
            data: {
                name: company.name || "Trueway Taxis",
                logoUrl: company.logo?.url || "",
            },
        });
    } catch (error) {
        next(error);
    }
};

/** GET /admin/company/ops — lead scheduling rules (any logged-in admin) */
const getCompanyOps = async (req, res, next) => {
    try {
        const company = await getOrCreateCompany();
        res.status(200).json({
            success: true,
            data: {
                blockPastTravelTime: company.blockPastTravelTime !== false,
                leadTimeBufferMinutes:
                    company.leadTimeBufferMinutes != null
                        ? Number(company.leadTimeBufferMinutes)
                        : 5,
                timezone: company.timezone || "Asia/Kolkata",
            },
        });
    } catch (error) {
        next(error);
    }
};

/** PUT /admin/company — create / update profile + optional logo/qr uploads */
const upsertCompany = async (req, res, next) => {
    try {
        const body = req.body || {};
        const company = await getOrCreateCompany();

        if (body.name != null) company.name = String(body.name).trim();
        if (body.phone != null) company.phone = String(body.phone).trim();
        if (body.email != null) company.email = String(body.email).trim().toLowerCase();
        if (body.website != null) company.website = String(body.website).trim();
        if (body.gstNumber != null) company.gstNumber = String(body.gstNumber).trim().toUpperCase();
        if (body.blockPastTravelTime != null && body.blockPastTravelTime !== "") {
            const v = body.blockPastTravelTime;
            company.blockPastTravelTime =
                v === true || v === "true" || v === "1" || v === 1;
        }
        if (body.leadTimeBufferMinutes != null && body.leadTimeBufferMinutes !== "") {
            const mins = Number(body.leadTimeBufferMinutes);
            if (!Number.isFinite(mins) || mins < 0 || mins > 24 * 60) {
                return res.status(400).json({
                    success: false,
                    message: "leadTimeBufferMinutes must be between 0 and 1440",
                });
            }
            company.leadTimeBufferMinutes = Math.round(mins);
        }
        if (body.timezone != null) {
            const tz = String(body.timezone).trim() || "Asia/Kolkata";
            try {
                Intl.DateTimeFormat(undefined, { timeZone: tz });
            } catch {
                return res.status(400).json({
                    success: false,
                    message: "Invalid timezone",
                });
            }
            company.timezone = tz;
        }
        if (body.termsAndConditions != null) {
            // Strip script tags — keep safe HTML from rich text editor
            company.termsAndConditions = String(body.termsAndConditions)
                .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
                .replace(/\son\w+\s*=\s*(['"]).*?\1/gi, "")
                .replace(/\son\w+\s*=\s*[^\s>]+/gi, "");
        }

        const address = parseJsonField(body.registeredAddress, body.registeredAddress);
        if (address && typeof address === "object") {
            company.registeredAddress = {
                street: String(address.street ?? company.registeredAddress?.street ?? "").trim(),
                locality: String(address.locality ?? company.registeredAddress?.locality ?? "").trim(),
                city: String(address.city ?? company.registeredAddress?.city ?? "").trim(),
                state: String(address.state ?? company.registeredAddress?.state ?? "").trim(),
                pincode: String(address.pincode ?? company.registeredAddress?.pincode ?? "").trim(),
            };
        }

        const bank = parseJsonField(body.bankDetails, body.bankDetails);
        if (bank && typeof bank === "object") {
            company.bankDetails = {
                bankName: String(bank.bankName ?? company.bankDetails?.bankName ?? "").trim(),
                ifscCode: String(bank.ifscCode ?? company.bankDetails?.ifscCode ?? "").trim().toUpperCase(),
                accountNumber: String(bank.accountNumber ?? company.bankDetails?.accountNumber ?? "").trim(),
                accountHolder: String(bank.accountHolder ?? company.bankDetails?.accountHolder ?? "").trim(),
                upiId: String(bank.upiId ?? company.bankDetails?.upiId ?? "").trim().toLowerCase(),
            };
        }

        const logoFile = req.files?.logo?.[0];
        if (logoFile) {
            const media = await uploadMedia(logoFile, "taxi/company/logo");
            if (company.logo?.publicId || company.logo?.url) {
                await destroyMedia(company.logo);
            }
            company.logo = media;
        }

        const qrFile = req.files?.qrCode?.[0];
        if (qrFile) {
            const media = await uploadMedia(qrFile, "taxi/company/qr");
            if (company.qrCode?.publicId || company.qrCode?.url) {
                await destroyMedia(company.qrCode);
            }
            company.qrCode = media;
        }

        // Flags to clear media without replace: removeLogo=1 / removeQrCode=1
        if (String(body.removeLogo || "") === "1" || body.removeLogo === true) {
            await destroyMedia(company.logo);
            company.logo = emptyMedia();
        }
        if (String(body.removeQrCode || "") === "1" || body.removeQrCode === true) {
            await destroyMedia(company.qrCode);
            company.qrCode = emptyMedia();
        }

        company.updatedBy = req.user?._id || null;
        await company.save();

        res.status(200).json({
            success: true,
            message: "Company profile saved",
            data: publicCompany(company),
        });
    } catch (error) {
        next(error);
    }
};

/** DELETE /admin/company/logo */
const deleteCompanyLogo = async (req, res, next) => {
    try {
        const company = await getOrCreateCompany();
        await destroyMedia(company.logo);
        company.logo = emptyMedia();
        company.updatedBy = req.user?._id || null;
        await company.save();
        res.status(200).json({
            success: true,
            message: "Logo removed",
            data: publicCompany(company),
        });
    } catch (error) {
        next(error);
    }
};

/** DELETE /admin/company/qr-code */
const deleteCompanyQrCode = async (req, res, next) => {
    try {
        const company = await getOrCreateCompany();
        await destroyMedia(company.qrCode);
        company.qrCode = emptyMedia();
        company.updatedBy = req.user?._id || null;
        await company.save();
        res.status(200).json({
            success: true,
            message: "QR code removed",
            data: publicCompany(company),
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getCompany,
    getCompanyBrand,
    getCompanyOps,
    upsertCompany,
    deleteCompanyLogo,
    deleteCompanyQrCode,
};
