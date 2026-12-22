const Zone = require("../models/Zone");
const ApiSettings = require("../models/ApiSettings");
const { decryptSecret } = require("../utils/secretCrypto");

const getMapsKeys = async () => {
    const doc = await ApiSettings.findOne({ key: "default" }).lean();
    return {
        google:
            decryptSecret(doc?.maps?.googleMapsApiKeyEnc || "") ||
            process.env.GOOGLE_MAPS_API_KEY ||
            "",
        geoapify:
            decryptSecret(doc?.maps?.geoapifyApiKeyEnc || "") ||
            process.env.GEOAPIFY_API_KEY ||
            "",
    };
};

/**
 * Ray-casting point-in-polygon.
 * @param {{lat:number,lng:number}} point
 * @param {{lat:number,lng:number}[]} polygon
 */
const pointInPolygon = (point, polygon) => {
    if (!point || !Array.isArray(polygon) || polygon.length < 3) return false;
    const x = Number(point.lng);
    const y = Number(point.lat);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;

    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = Number(polygon[i].lng);
        const yi = Number(polygon[i].lat);
        const xj = Number(polygon[j].lng);
        const yj = Number(polygon[j].lat);
        if (![xi, yi, xj, yj].every(Number.isFinite)) continue;
        const intersect =
            yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 0.0) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
};

/**
 * Geocode a free-text address in India → { lat, lng, label } or null.
 */
const geocodeAddress = async (address) => {
    const q = String(address || "").trim();
    if (q.length < 2) return null;

    const keys = await getMapsKeys();

    if (keys.google) {
        try {
            const placeUrl = new URL(
                "https://maps.googleapis.com/maps/api/place/textsearch/json"
            );
            placeUrl.searchParams.set("query", q);
            placeUrl.searchParams.set("region", "in");
            placeUrl.searchParams.set("key", keys.google);
            const placeResp = await fetch(placeUrl.toString());
            const placeJson = await placeResp.json().catch(() => ({}));
            const first = (placeJson.results || [])[0];
            if (first?.geometry?.location) {
                const lat = Number(first.geometry.location.lat);
                const lng = Number(first.geometry.location.lng);
                if (Number.isFinite(lat) && Number.isFinite(lng)) {
                    return {
                        lat,
                        lng,
                        label: first.formatted_address || first.name || q,
                    };
                }
            }

            const geoUrl = new URL("https://maps.googleapis.com/maps/api/geocode/json");
            geoUrl.searchParams.set("address", q);
            geoUrl.searchParams.set("region", "in");
            geoUrl.searchParams.set("components", "country:IN");
            geoUrl.searchParams.set("key", keys.google);
            const geoResp = await fetch(geoUrl.toString());
            const geoJson = await geoResp.json().catch(() => ({}));
            const g0 = (geoJson.results || [])[0];
            if (g0?.geometry?.location) {
                const lat = Number(g0.geometry.location.lat);
                const lng = Number(g0.geometry.location.lng);
                if (Number.isFinite(lat) && Number.isFinite(lng)) {
                    return { lat, lng, label: g0.formatted_address || q };
                }
            }
        } catch {
            /* fall through */
        }
    }

    if (keys.geoapify) {
        try {
            const url = new URL("https://api.geoapify.com/v1/geocode/search");
            url.searchParams.set("text", q);
            url.searchParams.set("limit", "1");
            url.searchParams.set("filter", "countrycode:in");
            url.searchParams.set("apiKey", keys.geoapify);
            const resp = await fetch(url.toString());
            if (resp.ok) {
                const json = await resp.json();
                const f = (json.features || [])[0];
                const [lng, lat] = f?.geometry?.coordinates || [];
                if (Number.isFinite(lat) && Number.isFinite(lng)) {
                    return {
                        lat: Number(lat),
                        lng: Number(lng),
                        label: f.properties?.formatted || q,
                    };
                }
            }
        } catch {
            /* fall through */
        }
    }

    try {
        const nomUrl = new URL("https://nominatim.openstreetmap.org/search");
        nomUrl.searchParams.set("q", q);
        nomUrl.searchParams.set("format", "jsonv2");
        nomUrl.searchParams.set("limit", "1");
        nomUrl.searchParams.set("countrycodes", "in");
        const resp = await fetch(nomUrl.toString(), {
            headers: {
                "User-Agent": "TruewayTaxisCRM/1.0 (lead-zone)",
                Accept: "application/json",
            },
        });
        if (resp.ok) {
            const json = await resp.json();
            const item = (Array.isArray(json) ? json : [])[0];
            const lat = Number(item?.lat);
            const lng = Number(item?.lon);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
                return { lat, lng, label: item.display_name || q };
            }
        }
    } catch {
        /* ignore */
    }

    return null;
};

/**
 * Find first ACTIVE zone whose polygon contains the point.
 */
const findZoneContainingPoint = async (lat, lng) => {
    const zones = await Zone.find({ status: "ACTIVE" })
        .select("_id name color polygon assignedEmployees status")
        .lean();
    for (const z of zones) {
        if (pointInPolygon({ lat, lng }, z.polygon || [])) {
            return z;
        }
    }
    return null;
};

/**
 * Resolve zone from pickup address text.
 * @returns {{ zoneId: ObjectId|null, lat: number|null, lng: number|null }}
 */
const resolveZoneFromPickup = async (pickupLocation) => {
    const geo = await geocodeAddress(pickupLocation);
    if (!geo) {
        return { zoneId: null, lat: null, lng: null, geocodedLabel: null };
    }
    const zone = await findZoneContainingPoint(geo.lat, geo.lng);
    return {
        zoneId: zone?._id || null,
        lat: geo.lat,
        lng: geo.lng,
        geocodedLabel: geo.label || null,
        zoneName: zone?.name || null,
    };
};

/**
 * Zone IDs assigned to an employee.
 */
const getZoneIdsForEmployee = async (userId) => {
    if (!userId) return [];
    const zones = await Zone.find({
        status: "ACTIVE",
        assignedEmployees: userId,
    })
        .select("_id")
        .lean();
    return zones.map((z) => z._id);
};

/**
 * Whether user can see all leads (super admin).
 */
const canViewAllLeads = (user) => Boolean(user?.isSuperAdmin);

module.exports = {
    pointInPolygon,
    geocodeAddress,
    findZoneContainingPoint,
    resolveZoneFromPickup,
    getZoneIdsForEmployee,
    canViewAllLeads,
    getMapsKeys,
};
