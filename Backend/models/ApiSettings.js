const odm = require("../db/odm");

/** Singleton — email SMTP + Razorpay credentials (secrets encrypted at rest) */
const apiSettingsSchema = new odm.Schema(
    {
        key: {
            type: String,
            default: "default",
            unique: true,
            immutable: true,
        },
        email: {
            senderEmail: { type: String, default: "", trim: true, lowercase: true },
            /** AES encrypted app password / SMTP password */
            senderPasswordEnc: { type: String, default: "" },
        },
        razorpay: {
            keyId: { type: String, default: "", trim: true },
            /** AES encrypted secret */
            keySecretEnc: { type: String, default: "" },
        },
        /** RegCheck India — username for CheckIndia vehicle lookup */
        regCheck: {
            username: { type: String, default: "", trim: true },
            baseUrl: {
                type: String,
                default: "https://www.regcheck.org.uk/api/reg.asmx",
                trim: true,
            },
        },
        /**
         * Maps / geocoding for Zones.
         * Map tiles: OpenStreetMap (free). Search order: Google → Geoapify → Nominatim.
         */
        maps: {
            /** AES encrypted Google Maps Platform key (Geocoding + Places) */
            googleMapsApiKeyEnc: { type: String, default: "" },
            /** AES encrypted Geoapify API key (optional free alternative) */
            geoapifyApiKeyEnc: { type: String, default: "" },
        },
        /**
         * Unique ID series — format: TW + middle + 0001
         * Prefix is always TW; middle is configurable per entity.
         */
        idSeries: {
            employee: {
                prefix: { type: String, default: "TW" },
                middle: { type: String, default: "EMP", trim: true, uppercase: true },
                nextNumber: { type: Number, default: 1, min: 1 },
                padLength: { type: Number, default: 4, min: 3, max: 8 },
            },
            vendor: {
                prefix: { type: String, default: "TW" },
                middle: { type: String, default: "VEN", trim: true, uppercase: true },
                nextNumber: { type: Number, default: 1, min: 1 },
                padLength: { type: Number, default: 4, min: 3, max: 8 },
            },
            driver: {
                prefix: { type: String, default: "TW" },
                middle: { type: String, default: "DRV", trim: true, uppercase: true },
                nextNumber: { type: Number, default: 1, min: 1 },
                padLength: { type: Number, default: 4, min: 3, max: 8 },
            },
            vehicle: {
                prefix: { type: String, default: "TW" },
                middle: { type: String, default: "VEH", trim: true, uppercase: true },
                nextNumber: { type: Number, default: 1, min: 1 },
                padLength: { type: Number, default: 4, min: 3, max: 8 },
            },
            lead: {
                prefix: { type: String, default: "TW" },
                middle: { type: String, default: "LED", trim: true, uppercase: true },
                nextNumber: { type: Number, default: 1, min: 1 },
                padLength: { type: Number, default: 4, min: 3, max: 8 },
            },
            customer: {
                prefix: { type: String, default: "TW" },
                middle: { type: String, default: "CUS", trim: true, uppercase: true },
                nextNumber: { type: Number, default: 1, min: 1 },
                padLength: { type: Number, default: 4, min: 3, max: 8 },
            },
            quotation: {
                prefix: { type: String, default: "TW" },
                middle: { type: String, default: "Q", trim: true, uppercase: true },
                nextNumber: { type: Number, default: 1, min: 1 },
                padLength: { type: Number, default: 3, min: 3, max: 8 },
            },
            booking: {
                prefix: { type: String, default: "TW" },
                middle: { type: String, default: "BKG", trim: true, uppercase: true },
                nextNumber: { type: Number, default: 1, min: 1 },
                padLength: { type: Number, default: 4, min: 3, max: 8 },
            },
            invoice: {
                prefix: { type: String, default: "TW" },
                middle: { type: String, default: "INV", trim: true, uppercase: true },
                nextNumber: { type: Number, default: 1, min: 1 },
                padLength: { type: Number, default: 4, min: 3, max: 8 },
            },
        },
        updatedBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

module.exports = odm.model("ApiSettings", apiSettingsSchema);
