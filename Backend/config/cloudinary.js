const { v2: cloudinary } = require("cloudinary");

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
});

const isCloudinaryConfigured = () =>
    Boolean(
        process.env.CLOUDINARY_CLOUD_NAME &&
            process.env.CLOUDINARY_API_KEY &&
            process.env.CLOUDINARY_API_SECRET
    );

/** Extract public_id (with folder) from a Cloudinary delivery URL */
const publicIdFromUrl = (url) => {
    if (!url || !String(url).includes("cloudinary.com")) return null;
    const m = String(url).match(/\/(?:raw|image|video|auto)\/upload\/(?:v\d+\/)?(.+)$/i);
    if (!m) return null;
    return decodeURIComponent(m[1]).replace(/\.[^./]+$/, "");
};

const resourceTypeFromUrl = (url) => {
    if (!url) return "image";
    if (String(url).includes("/raw/upload/")) return "raw";
    if (String(url).includes("/video/upload/")) return "video";
    return "image";
};

/**
 * Upload a local file to Cloudinary (employee docs, images, PDFs).
 * @returns {{ url: string, publicId: string, resourceType: string }}
 */
const uploadFile = async (
    absolutePath,
    { folder = "taxi/employees", publicId, mimeType } = {}
) => {
    if (!isCloudinaryConfigured()) {
        const err = new Error("Cloudinary is not configured");
        err.status = 500;
        throw err;
    }

    const lowerPath = String(absolutePath).toLowerCase();
    const mime = String(mimeType || "").toLowerCase();
    const isPdf = mime === "application/pdf" || lowerPath.endsWith(".pdf");
    const resourceType = isPdf ? "raw" : "image";
    const id =
        publicId ||
        `${folder}/${Date.now()}-${Math.round(Math.random() * 1e9)}`;

    const result = await cloudinary.uploader.upload(absolutePath, {
        resource_type: resourceType,
        public_id: id,
        overwrite: true,
        invalidate: true,
        type: "upload",
    });

    return {
        url: result.secure_url || result.url,
        publicId: result.public_id,
        resourceType,
    };
};

const destroyByUrl = async (url, preferredPublicId) => {
    const publicId = preferredPublicId || publicIdFromUrl(url);
    if (!publicId) return false;
    const resourceType = resourceTypeFromUrl(url);
    try {
        await cloudinary.uploader.destroy(publicId, {
            resource_type: resourceType,
            invalidate: true,
        });
        return true;
    } catch (e) {
        try {
            await cloudinary.uploader.destroy(publicId, {
                resource_type: resourceType === "raw" ? "image" : "raw",
                invalidate: true,
            });
            return true;
        } catch (e2) {
            console.warn("Cloudinary destroy failed:", e2.message);
            return false;
        }
    }
};

module.exports = {
    cloudinary,
    isCloudinaryConfigured,
    publicIdFromUrl,
    resourceTypeFromUrl,
    uploadFile,
    destroyByUrl,
};
