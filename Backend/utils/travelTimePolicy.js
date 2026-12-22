const Company = require("../models/Company");

const TIME_12H = /^(0?[1-9]|1[0-2]):([0-5]\d)\s?(AM|PM)$/i;

const toDateStr = (raw) => {
    if (!raw) return "";
    if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}/.test(raw.trim())) {
        return raw.trim().slice(0, 10);
    }
    const d = raw instanceof Date ? raw : new Date(raw);
    if (Number.isNaN(d.getTime())) return "";
    return d.toISOString().slice(0, 10);
};

const parse12hToParts = (raw) => {
    const m = String(raw || "")
        .trim()
        .replace(/\s+/g, " ")
        .match(TIME_12H);
    if (!m) return null;
    let hour = parseInt(m[1], 10);
    const minute = parseInt(m[2], 10);
    const period = m[3].toUpperCase();
    if (period === "AM") {
        if (hour === 12) hour = 0;
    } else if (hour !== 12) {
        hour += 12;
    }
    return { hour, minute };
};

/** Offset (ms) of timeZone at a given UTC instant: local = utc + offset */
const getTimeZoneOffsetMs = (timeZone, utcDate) => {
    const dtf = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
    });
    const parts = {};
    for (const p of dtf.formatToParts(utcDate)) {
        if (p.type !== "literal") parts[p.type] = p.value;
    }
    let hour = parseInt(parts.hour, 10);
    if (hour === 24) hour = 0;
    const asUTC = Date.UTC(
        parseInt(parts.year, 10),
        parseInt(parts.month, 10) - 1,
        parseInt(parts.day, 10),
        hour,
        parseInt(parts.minute, 10),
        parseInt(parts.second, 10)
    );
    return asUTC - utcDate.getTime();
};

/** Interpret YYYY-MM-DD + 12h time as local wall time in timeZone → UTC Date */
const zonedTravelToUtc = (dateStr, time12h, timeZone) => {
    const parts = parse12hToParts(time12h);
    if (!dateStr || !parts) return null;
    const [y, mo, d] = dateStr.split("-").map((n) => parseInt(n, 10));
    if (!y || !mo || !d) return null;
    const tz = timeZone || "Asia/Kolkata";
    // Guess UTC, refine offset twice (handles DST boundaries where applicable)
    let utcMs = Date.UTC(y, mo - 1, d, parts.hour, parts.minute, 0);
    for (let i = 0; i < 2; i += 1) {
        const offset = getTimeZoneOffsetMs(tz, new Date(utcMs));
        utcMs = Date.UTC(y, mo - 1, d, parts.hour, parts.minute, 0) - offset;
    }
    return new Date(utcMs);
};

const getOrCreateCompany = async () => {
    let company = await Company.findOne({ key: "default" });
    if (!company) {
        company = await Company.create({ key: "default" });
    }
    return company;
};

const getTravelPolicy = async () => {
    const company = await getOrCreateCompany();
    const rawBuffer = company.leadTimeBufferMinutes;
    const buffer =
        rawBuffer == null || rawBuffer === ""
            ? 5
            : Number(rawBuffer);
    return {
        blockPastTravelTime: company.blockPastTravelTime !== false,
        leadTimeBufferMinutes: Math.max(
            0,
            Math.min(24 * 60, Number.isFinite(buffer) ? buffer : 5)
        ),
        timezone: company.timezone || "Asia/Kolkata",
    };
};

/**
 * Throws err with .status=400 when travel is too soon / in the past.
 * On update, skips if travel date+time is unchanged (allows editing other fields on legacy past leads).
 */
const assertTravelNotTooSoon = async ({ travelDate, travelTime, existing = null } = {}) => {
    const policy = await getTravelPolicy();
    if (!policy.blockPastTravelTime) return policy;

    const dateStr = toDateStr(travelDate);
    const timeStr = String(travelTime || "").trim();
    if (!dateStr || !timeStr) return policy;

    const next = zonedTravelToUtc(dateStr, timeStr, policy.timezone);
    if (!next) return policy;

    if (existing) {
        const prevDate = toDateStr(existing.travelDate);
        const prevTime = String(existing.travelTime || "").trim();
        if (prevDate && prevTime) {
            const prev = zonedTravelToUtc(prevDate, prevTime, policy.timezone);
            if (prev && Math.abs(prev.getTime() - next.getTime()) < 60_000) {
                return policy;
            }
        }
    }

    const minAllowed = Date.now() + policy.leadTimeBufferMinutes * 60_000;
    if (next.getTime() < minAllowed) {
        const mins = policy.leadTimeBufferMinutes;
        const err = new Error(
            mins > 0
                ? `Travel date & travel time must be at least ${mins} minute${mins === 1 ? "" : "s"} ahead of now`
                : "Travel date & travel time cannot be in the past"
        );
        err.status = 400;
        throw err;
    }
    return policy;
};

module.exports = {
    getTravelPolicy,
    assertTravelNotTooSoon,
    zonedTravelToUtc,
    toDateStr,
};
