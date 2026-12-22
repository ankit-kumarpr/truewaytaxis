const odm = require("../db/odm");
const ApiSettings = require("../models/ApiSettings");
const { getPool } = require("../db/pg");
const { assertTable } = require("../db/sqlFilter");

const SERIES_KINDS = [
    "employee",
    "vendor",
    "driver",
    "vehicle",
    "lead",
    "customer",
    "quotation",
    "booking",
    "invoice",
];

const DEFAULTS = {
    employee: { prefix: "TW", middle: "EMP", nextNumber: 1, padLength: 4 },
    vendor: { prefix: "TW", middle: "VEN", nextNumber: 1, padLength: 4 },
    driver: { prefix: "TW", middle: "DRV", nextNumber: 1, padLength: 4 },
    vehicle: { prefix: "TW", middle: "VEH", nextNumber: 1, padLength: 4 },
    lead: { prefix: "TW", middle: "LED", nextNumber: 1, padLength: 4 },
    customer: { prefix: "TW", middle: "CUS", nextNumber: 1, padLength: 4 },
    quotation: { prefix: "TW", middle: "Q", nextNumber: 1, padLength: 3 },
    booking: { prefix: "TW", middle: "BKG", nextNumber: 1, padLength: 4 },
    invoice: { prefix: "TW", middle: "INV", nextNumber: 1, padLength: 4 },
};

/** Map series kind → model name that stores uniqueId */
const MODEL_BY_KIND = {
    employee: "User",
    vendor: "Vendor",
    driver: "Driver",
    vehicle: "Vehicle",
    lead: "Lead",
    customer: "Customer",
    quotation: "Quotation",
    booking: "Booking",
    invoice: "Invoice",
};

const sanitizeMiddle = (raw, fallback) => {
    const cleaned = String(raw ?? "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, 12);
    return cleaned || fallback;
};

const formatId = ({ prefix, middle, number, padLength }) => {
    const pad = Math.min(Math.max(Number(padLength) || 4, 3), 8);
    const n = Math.max(1, Number(number) || 1);
    return `${prefix || "TW"}${middle || ""}${String(n).padStart(pad, "0")}`;
};

const ensureIdSeriesDefaults = (doc) => {
    if (!doc.idSeries) doc.idSeries = {};
    for (const key of SERIES_KINDS) {
        const cur = doc.idSeries[key] || {};
        const def = DEFAULTS[key];
        doc.idSeries[key] = {
            prefix: "TW",
            middle: sanitizeMiddle(cur.middle, def.middle),
            nextNumber: Math.max(1, Number(cur.nextNumber) || def.nextNumber),
            padLength: Math.min(Math.max(Number(cur.padLength) || def.padLength, 3), 8),
        };
    }
    return doc;
};

const getOrCreateSettingsDoc = async () => {
    let doc = await ApiSettings.findOne({ key: "default" });
    if (!doc) {
        doc = await ApiSettings.create({
            key: "default",
            idSeries: {
                employee: { ...DEFAULTS.employee },
                vendor: { ...DEFAULTS.vendor },
                driver: { ...DEFAULTS.driver },
                vehicle: { ...DEFAULTS.vehicle },
                lead: { ...DEFAULTS.lead },
                customer: { ...DEFAULTS.customer },
                quotation: { ...DEFAULTS.quotation },
                booking: { ...DEFAULTS.booking },
                invoice: { ...DEFAULTS.invoice },
            },
        });
    }
    ensureIdSeriesDefaults(doc);
    if (
        !doc.idSeries?.employee?.middle ||
        !doc.idSeries?.driver?.middle ||
        !doc.idSeries?.lead?.middle ||
        !doc.idSeries?.customer?.middle ||
        !doc.idSeries?.quotation?.middle ||
        !doc.idSeries?.booking?.middle ||
        !doc.idSeries?.invoice?.middle
    ) {
        ensureIdSeriesDefaults(doc);
        await doc.save();
    }
    return doc;
};

const getModelForKind = (kind) => {
    const name = MODEL_BY_KIND[kind];
    if (!name) return null;
    try {
        return odm.model(name);
    } catch {
        return null;
    }
};

/** Highest numeric suffix already used for this series prefix in the collection */
const findMaxUsedNumber = async (kind, middle, padLength) => {
    const Model = getModelForKind(kind);
    if (!Model) return 0;

    const prefix = `TW${middle}`;
    const table = assertTable(Model.collectionName);
    const { rows } = await getPool().query(
        `SELECT COALESCE(MAX(CAST(substring(data->>'uniqueId' from '([0-9]+)$') AS integer)), 0) AS max
         FROM ${table}
         WHERE data->>'uniqueId' ~* $1`,
        [`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[0-9]+$`]
    );
    void padLength;
    return Number(rows[0]?.max) || 0;
};

const uniqueIdExists = async (kind, uniqueId) => {
    const Model = getModelForKind(kind);
    if (!Model) return false;
    const hit = await Model.exists({ uniqueId: String(uniqueId).toUpperCase() });
    return Boolean(hit);
};

/**
 * Make sure nested series object exists in PostgreSQL before $inc,
 * and bump nextNumber past any IDs already in the collection.
 */
const prepareSeriesCounter = async (kind) => {
    const def = DEFAULTS[kind];
    const doc = await getOrCreateSettingsDoc();
    ensureIdSeriesDefaults(doc);
    const series = doc.idSeries[kind];

    // Persist missing nested series (e.g. newly added invoice key)
    await ApiSettings.updateOne(
        { key: "default" },
        {
            $set: {
                [`idSeries.${kind}.prefix`]: "TW",
                [`idSeries.${kind}.middle`]: series.middle || def.middle,
                [`idSeries.${kind}.padLength`]: series.padLength || def.padLength,
            },
            $max: {
                // never lower an existing counter; set at least 1 if missing
                [`idSeries.${kind}.nextNumber`]: Math.max(1, Number(series.nextNumber) || 1),
            },
        },
        { upsert: true }
    );

    const maxUsed = await findMaxUsedNumber(kind, series.middle || def.middle, series.padLength);
    if (maxUsed > 0) {
        await ApiSettings.updateOne(
            { key: "default" },
            {
                $max: {
                    [`idSeries.${kind}.nextNumber`]: maxUsed + 1,
                },
            }
        );
    }
};

/**
 * Atomically allocate next unique display ID.
 * Syncs with existing DB IDs so counters that reset to 1 don't collide.
 */
const allocateUniqueId = async (kind) => {
    if (!SERIES_KINDS.includes(kind)) {
        throw new Error("Invalid ID series kind");
    }

    await prepareSeriesCounter(kind);

    const pathNext = `idSeries.${kind}.nextNumber`;
    const maxAttempts = 40;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const updated = await ApiSettings.findOneAndUpdate(
            { key: "default" },
            { $inc: { [pathNext]: 1 } },
            { returnDocument: "after" }
        );

        if (!updated) {
            throw new Error("API settings missing — cannot allocate unique ID");
        }

        ensureIdSeriesDefaults(updated);
        const series = updated.idSeries[kind];
        const allocatedNum = Math.max(1, Number(series.nextNumber) - 1);
        const uniqueId = formatId({
            prefix: "TW",
            middle: series.middle,
            number: allocatedNum,
            padLength: series.padLength,
        });

        // Skip IDs that somehow still exist (race / old counter)
        if (await uniqueIdExists(kind, uniqueId)) {
            continue;
        }
        return uniqueId;
    }

    const err = new Error(
        `Could not allocate a free ${kind} ID after ${maxAttempts} attempts — check ID series settings`
    );
    err.status = 409;
    throw err;
};

const seriesPublic = (doc) => {
    ensureIdSeriesDefaults(doc);
    const out = {};
    for (const key of SERIES_KINDS) {
        const s = doc.idSeries[key];
        out[key] = {
            prefix: "TW",
            middle: s.middle,
            nextNumber: s.nextNumber,
            padLength: s.padLength,
            preview: formatId({
                prefix: "TW",
                middle: s.middle,
                number: s.nextNumber,
                padLength: s.padLength,
            }),
        };
    }
    return out;
};

module.exports = {
    DEFAULTS,
    SERIES_KINDS,
    MODEL_BY_KIND,
    sanitizeMiddle,
    formatId,
    ensureIdSeriesDefaults,
    allocateUniqueId,
    seriesPublic,
    getOrCreateSettingsDoc,
    prepareSeriesCounter,
};
