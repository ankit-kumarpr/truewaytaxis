const ApiSettings = require("../models/ApiSettings");

const DEFAULT_BASE_URL = "https://www.regcheck.org.uk/api/reg.asmx";

const normalizeRcNumber = (raw) =>
    String(raw || "")
        .replace(/\s+/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");

const isPlainObject = (v) => v && typeof v === "object" && !Array.isArray(v);

const textVal = (v) => {
    if (v == null) return "";
    if (typeof v === "string" || typeof v === "number") return String(v).trim();
    if (isPlainObject(v)) {
        const t = v.CurrentTextValue ?? v.CurrentValue ?? v.value ?? "";
        return t == null || t === true ? "" : String(t).trim();
    }
    return "";
};

const humanizeKey = (key) =>
    String(key || "")
        .replace(/_/g, " ")
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/\b\w/g, (c) => c.toUpperCase());

const flattenRegCheck = (json) => {
    if (!isPlainObject(json)) return {};
    const out = {};
    for (const [key, value] of Object.entries(json)) {
        if (value == null) continue;
        if (typeof value === "object" && !Array.isArray(value)) {
            const t = textVal(value);
            if (t) out[key] = t;
            else out[key] = JSON.stringify(value);
        } else if (typeof value !== "object") {
            const t = String(value).trim();
            if (t && t !== "null") out[key] = t;
        }
    }
    return out;
};

const summarizeRc = (fields, rcNumber) => {
    const get = (...keys) => {
        for (const k of keys) {
            const v = fields?.[k];
            if (v != null && String(v).trim() !== "" && String(v) !== "null") return String(v).trim();
        }
        return "";
    };

    return {
        vehicleNumber: get("RegistrationNumber", "registration_number", "rc_number") || rcNumber,
        ownerName: get("Owner", "owner_name", "owner"),
        manufacturer: get("CarMake", "MakeDescription", "manufacturer", "maker"),
        makerModel: get(
            "Description",
            "CarModel",
            "ModelDescription",
            "maker_model",
            "model"
        ),
        fuelType: get("FuelType", "fuel_type", "fuel"),
        vehicleClass: get("VehicleType", "vehicle_class", "BodyStyle"),
        color: get("Colour", "Color", "color"),
        registrationDate: get("RegistrationDate", "registration_date"),
        chassisNumber: get(
            "VechileIdentificationNumber",
            "VehicleIdentificationNumber",
            "VIN",
            "chassis_number"
        ),
        engineNumber: get("EngineNumber", "engine_number"),
        insuranceValidity: get("Insurance", "insurance_validity", "insurance_upto"),
        fitnessUpto: get("Fitness", "fitness_upto", "fitness"),
        puccUpto: get("PUCC", "pucc_upto", "puc_upto"),
        rtoName: get("Location", "rto_name", "registered_at"),
        emissionNorms: get("emission_norms"),
        rcStatus: get("status", "rcStatus", "vehicle_status"),
    };
};

const toDisplayRows = (fields) => {
    if (!isPlainObject(fields)) return [];
    return Object.entries(fields)
        .filter(([, v]) => v != null && String(v).trim() !== "" && String(v) !== "null")
        .map(([key, value]) => ({
            key,
            label: humanizeKey(key),
            value: typeof value === "object" ? JSON.stringify(value) : String(value),
        }));
};

const extractVehicleJson = (xmlText) => {
    if (!xmlText) return null;

    // Prefer vehicleJson CDATA / element content
    const jsonMatch =
        xmlText.match(/<vehicleJson[^>]*>([\s\S]*?)<\/vehicleJson>/i) ||
        xmlText.match(/<vehicleJson[^>]*><!\[CDATA\[([\s\S]*?)\]\]><\/vehicleJson>/i);

    if (jsonMatch?.[1]) {
        const raw = jsonMatch[1]
            .replace(/&quot;/g, '"')
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&#39;/g, "'")
            .trim();
        try {
            return JSON.parse(raw);
        } catch {
            /* fall through */
        }
    }

    // Sometimes the whole body is already JSON
    try {
        const parsed = JSON.parse(xmlText);
        if (isPlainObject(parsed)) return parsed;
    } catch {
        /* ignore */
    }

    return null;
};

const loadRegCheckCredentials = async () => {
    const doc = await ApiSettings.findOne({ key: "default" }).lean();
    const username =
        (doc?.regCheck?.username || process.env.REGCHECK_USERNAME || "").trim();
    const baseUrl = (
        doc?.regCheck?.baseUrl ||
        process.env.REGCHECK_BASE_URL ||
        DEFAULT_BASE_URL
    )
        .trim()
        .replace(/\/$/, "");

    return { username, baseUrl };
};

/**
 * Lookup vehicle RC via RegCheck CheckIndia.
 * GET {baseUrl}/CheckIndia?RegistrationNumber=...&username=...
 */
const lookupVehicleRc = async (rawNumber) => {
    const vehicleNumber = normalizeRcNumber(rawNumber);
    if (!vehicleNumber || vehicleNumber.length < 5 || vehicleNumber.length > 15) {
        const err = new Error("Enter a valid vehicle registration number");
        err.status = 400;
        throw err;
    }

    const { username, baseUrl } = await loadRegCheckCredentials();
    if (!username) {
        const err = new Error(
            "RegCheck username not set. Add it under Settings → API Keys (or REGCHECK_USERNAME in .env)."
        );
        err.status = 400;
        throw err;
    }

    const url = new URL(`${baseUrl}/CheckIndia`);
    url.searchParams.set("RegistrationNumber", vehicleNumber);
    url.searchParams.set("username", username);

    let res;
    try {
        res = await fetch(url.toString(), {
            method: "GET",
            headers: { Accept: "text/xml, application/xml, application/json, */*" },
        });
    } catch (e) {
        const err = new Error(e.message || "Could not reach RegCheck API");
        err.status = 502;
        throw err;
    }

    const text = await res.text();
    const lower = text.toLowerCase();

    // Credit / auth errors (sometimes HTTP 500 with plain "Out of credit")
    if (
        lower.includes("invalid username") ||
        lower.includes("insufficient") ||
        lower.includes("no credits") ||
        lower.includes("out of credit")
    ) {
        const err = new Error(
            "RegCheck out of credit — top up at regcheck.org.uk, then try again."
        );
        err.status = 402;
        throw err;
    }

    if (!res.ok) {
        const err = new Error(
            text.trim().slice(0, 180) ||
                `RegCheck error (${res.status}). Check username/credits and try again.`
        );
        err.status = res.status >= 400 && res.status < 600 ? res.status : 502;
        throw err;
    }

    if (lower.includes("soap:fault") || lower.includes("<faultstring")) {
        const fault =
            text.match(/<faultstring[^>]*>([\s\S]*?)<\/faultstring>/i)?.[1]?.trim() ||
            "RegCheck lookup failed";
        const err = new Error(fault);
        err.status = 422;
        throw err;
    }

    const rawJson = extractVehicleJson(text);
    if (!rawJson || !Object.keys(rawJson).length) {
        const err = new Error(
            "No RC details found for this number. Try another plate or check RegCheck credits."
        );
        err.status = 404;
        throw err;
    }

    const fields = flattenRegCheck(rawJson);
    if (!fields.RegistrationNumber) fields.RegistrationNumber = vehicleNumber;

    const summary = summarizeRc(fields, vehicleNumber);
    return {
        vehicleNumber: summary.vehicleNumber || vehicleNumber,
        summary,
        fields,
        displayRows: toDisplayRows(fields),
        raw: rawJson,
        fetchedAt: new Date().toISOString(),
    };
};

module.exports = {
    lookupVehicleRc,
    normalizeRcNumber,
    summarizeRc,
    toDisplayRows,
    flattenRegCheck,
};
