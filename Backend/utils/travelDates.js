/** Shared travel date helpers for PDFs, messages, and day counts. */

const toDate = (d) => {
    if (!d) return null;
    const dt = d instanceof Date ? d : new Date(d);
    return Number.isNaN(dt.getTime()) ? null : dt;
};

const formatTravelDate = (d) => {
    const dt = toDate(d);
    if (!dt) return "—";
    return dt.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
};

/**
 * Single date or compact multi-day range (e.g. "18–20 Dec 2026").
 */
const formatTravelDateRange = (start, end) => {
    const s = toDate(start);
    const e = toDate(end);
    if (!s && !e) return "—";
    if (!s) return formatTravelDate(e);
    if (!e) return formatTravelDate(s);
    const sameDay =
        s.getFullYear() === e.getFullYear() &&
        s.getMonth() === e.getMonth() &&
        s.getDate() === e.getDate();
    if (sameDay) return formatTravelDate(s);
    const day = (d) => d.toLocaleDateString("en-IN", { day: "2-digit" });
    const monYear = (d) =>
        d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    const mon = (d) => d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
    if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth()) {
        return `${day(s)}–${monYear(e)}`;
    }
    if (s.getFullYear() === e.getFullYear()) {
        return `${mon(s)} – ${monYear(e)}`;
    }
    return `${formatTravelDate(s)} – ${formatTravelDate(e)}`;
};

/**
 * Inclusive day count from start→end (min 1).
 */
const calcTotalDays = (start, end, fallback = 1) => {
    const s = toDate(start);
    const e = toDate(end);
    if (!s || !e) return Math.max(1, Number(fallback) || 1);
    const sUtc = Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate());
    const eUtc = Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate());
    const days = Math.floor((eUtc - sUtc) / 86400000) + 1;
    return Math.max(1, days);
};

/**
 * Prefer stored end date; else derive from start + inclusive totalDays.
 */
const resolveTravelEndDate = (start, end, totalDays = 1) => {
    const existing = toDate(end);
    if (existing) return existing;
    const s = toDate(start);
    const days = Math.max(1, Number(totalDays) || 1);
    if (!s || days <= 1) return null;
    return new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate() + (days - 1)));
};

module.exports = {
    formatTravelDate,
    formatTravelDateRange,
    calcTotalDays,
    resolveTravelEndDate,
};
