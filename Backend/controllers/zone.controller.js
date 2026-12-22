const odm = require("../db/odm");
const Zone = require("../models/Zone");
const User = require("../models/User");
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

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePagination = (page, limit) => {
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const skip = (pageNum - 1) * limitNum;
    return { pageNum, limitNum, skip };
};

const normalizePolygon = (raw) => {
    if (!Array.isArray(raw)) return null;
    const points = [];
    for (const p of raw) {
        if (!p || typeof p !== "object") continue;
        const lat = Number(p.lat ?? p.latitude);
        const lng = Number(p.lng ?? p.lon ?? p.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
        points.push({ lat, lng });
    }
    return points.length >= 3 ? points : null;
};

const normalizeEmployeeIds = async (raw) => {
    if (raw == null) return [];
    const list = Array.isArray(raw) ? raw : [raw];
    const ids = [];
    const seen = new Set();
    for (const id of list) {
        const s = String(id || "").trim();
        if (!s || !odm.Types.ObjectId.isValid(s) || seen.has(s)) continue;
        seen.add(s);
        ids.push(s);
    }
    if (!ids.length) return [];
    const found = await User.find({ _id: { $in: ids } }).select("_id").lean();
    return found.map((u) => u._id);
};

const populateZone = (q) =>
    q.populate("assignedEmployees", "name email uniqueId code status");

// POST /admin/zones/create
const createZone = async (req, res, next) => {
    try {
        const { name, description, color, polygon, assignedEmployees } = req.body || {};

        if (!name || !String(name).trim()) {
            return res.status(400).json({ success: false, message: "Zone name is required" });
        }

        const poly = normalizePolygon(polygon);
        if (!poly) {
            return res.status(400).json({
                success: false,
                message:
                    "Finish the zone on the map: draw at least 3 corners, then click Finish",
            });
        }

        const employees = await normalizeEmployeeIds(assignedEmployees);

        const doc = await Zone.create({
            name: String(name).trim(),
            description: description != null ? String(description).trim() : "",
            color: color != null && String(color).trim() ? String(color).trim() : "#2563EB",
            polygon: poly,
            assignedEmployees: employees,
            createdBy: req.user._id,
        });

        const populated = await populateZone(Zone.findById(doc._id)).lean();
        res.status(201).json({ success: true, data: populated });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ success: false, message: "Zone name already exists" });
        }
        next(error);
    }
};

// GET /admin/zones/list
const getZones = async (req, res, next) => {
    try {
        const { search, status, employeeId, page = 1, limit = 10 } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);

        const filter = {};
        if (status) {
            if (!["ACTIVE", "INACTIVE"].includes(status)) {
                return res
                    .status(400)
                    .json({ success: false, message: "Invalid status. Use ACTIVE or INACTIVE" });
            }
            filter.status = status;
        }
        if (employeeId) {
            if (!odm.Types.ObjectId.isValid(String(employeeId))) {
                return res
                    .status(400)
                    .json({ success: false, message: "Invalid employee ID format" });
            }
            filter.assignedEmployees = String(employeeId);
        }
        if (search) {
            const rx = { $regex: escapeRegex(String(search)), $options: "i" };
            filter.$or = [{ name: rx }, { description: rx }];
        }

        const [total, rows] = await Promise.all([
            Zone.countDocuments(filter),
            populateZone(
                Zone.find(filter).skip(skip).limit(limitNum).sort({ createdAt: -1 })
            ).lean(),
        ]);

        res.status(200).json({
            success: true,
            data: rows,
            pagination: {
                total,
                page: pageNum,
                pages: Math.ceil(total / limitNum) || 1,
                limit: limitNum,
            },
        });
    } catch (error) {
        next(error);
    }
};

// GET /admin/zones/details/:id
const getZoneById = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid zone ID format" });
        }

        const doc = await populateZone(Zone.findById(req.params.id)).lean();
        if (!doc) {
            return res.status(404).json({ success: false, message: "Zone not found" });
        }

        res.status(200).json({ success: true, data: doc });
    } catch (error) {
        next(error);
    }
};

// PATCH /admin/zones/update/:id
const updateZone = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid zone ID format" });
        }

        const { name, description, color, polygon, assignedEmployees } = req.body || {};
        const doc = await Zone.findById(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Zone not found" });
        }

        if (name != null) {
            if (!String(name).trim()) {
                return res.status(400).json({ success: false, message: "Zone name is required" });
            }
            doc.name = String(name).trim();
        }
        if (description != null) {
            doc.description = String(description).trim();
        }
        if (color != null && String(color).trim()) {
            doc.color = String(color).trim();
        }
        if (polygon != null) {
            const poly = normalizePolygon(polygon);
            if (!poly) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Zone polygon must have at least 3 corners. Click Finish after drawing.",
                });
            }
            doc.polygon = poly;
        }
        if (assignedEmployees != null) {
            doc.assignedEmployees = await normalizeEmployeeIds(assignedEmployees);
        }

        await doc.save();
        const populated = await populateZone(Zone.findById(doc._id)).lean();
        res.status(200).json({ success: true, data: populated });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ success: false, message: "Zone name already exists" });
        }
        next(error);
    }
};

// PATCH /admin/zones/status/:id
const changeZoneStatus = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid zone ID format" });
        }

        const { status } = req.body || {};
        if (!["ACTIVE", "INACTIVE"].includes(status)) {
            return res
                .status(400)
                .json({ success: false, message: "Invalid status value. Use ACTIVE or INACTIVE" });
        }

        const doc = await Zone.findById(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Zone not found" });
        }

        doc.status = status;
        await doc.save();

        res.status(200).json({
            success: true,
            data: doc,
            message: `Zone marked as ${status}`,
        });
    } catch (error) {
        next(error);
    }
};

// DELETE /admin/zones/:id
const deleteZone = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid zone ID format" });
        }

        const doc = await Zone.findByIdAndDelete(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Zone not found" });
        }

        res.status(200).json({ success: true, message: "Zone deleted successfully" });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /admin/zones/geocode?q=
 * Search order: Google Places/Geocoding → Geoapify → Nominatim.
 * Google shows business / registered places; OSM alone often misses them.
 */
const geocodeSearch = async (req, res, next) => {
    try {
        const q = String(req.query.q || "").trim();
        if (q.length < 2) {
            return res.status(400).json({
                success: false,
                message: "Search query must be at least 2 characters",
            });
        }

        const keys = await getMapsKeys();

        // 1) Google Places Text + Geocoding (best for Google-registered places)
        if (keys.google) {
            const placeUrl = new URL(
                "https://maps.googleapis.com/maps/api/place/textsearch/json"
            );
            placeUrl.searchParams.set("query", q);
            placeUrl.searchParams.set("region", "in");
            placeUrl.searchParams.set("key", keys.google);

            const placeResp = await fetch(placeUrl.toString());
            const placeJson = await placeResp.json().catch(() => ({}));

            if (placeJson.status === "OK" || placeJson.status === "ZERO_RESULTS") {
                const results = (placeJson.results || [])
                    .map((item) => ({
                        label:
                            item.formatted_address ||
                            item.name ||
                            q,
                        name: item.name || "",
                        lat: Number(item.geometry?.location?.lat),
                        lng: Number(item.geometry?.location?.lng),
                        city: "",
                        state: "",
                    }))
                    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));

                if (results.length) {
                    return res.status(200).json({
                        success: true,
                        provider: "google_places",
                        data: results.slice(0, 8),
                    });
                }
            } else if (
                placeJson.status &&
                !["ZERO_RESULTS", "OK"].includes(placeJson.status)
            ) {
                // Places failed (billing/key) — try Geocoding before giving up
                const geoUrl = new URL(
                    "https://maps.googleapis.com/maps/api/geocode/json"
                );
                geoUrl.searchParams.set("address", q);
                geoUrl.searchParams.set("region", "in");
                geoUrl.searchParams.set("components", "country:IN");
                geoUrl.searchParams.set("key", keys.google);

                const geoResp = await fetch(geoUrl.toString());
                const geoJson = await geoResp.json().catch(() => ({}));
                if (geoJson.status === "OK") {
                    const results = (geoJson.results || [])
                        .map((item) => ({
                            label: item.formatted_address || q,
                            lat: Number(item.geometry?.location?.lat),
                            lng: Number(item.geometry?.location?.lng),
                            city: "",
                            state: "",
                        }))
                        .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
                    if (results.length) {
                        return res.status(200).json({
                            success: true,
                            provider: "google_geocoding",
                            data: results.slice(0, 8),
                        });
                    }
                }
                return res.status(502).json({
                    success: false,
                    message:
                        placeJson.error_message ||
                        `Google Maps error: ${placeJson.status}. Enable Places API + billing, or check the key in API Keys.`,
                });
            } else {
                // ZERO_RESULTS from Places — try Geocoding once
                const geoUrl = new URL(
                    "https://maps.googleapis.com/maps/api/geocode/json"
                );
                geoUrl.searchParams.set("address", q);
                geoUrl.searchParams.set("region", "in");
                geoUrl.searchParams.set("components", "country:IN");
                geoUrl.searchParams.set("key", keys.google);
                const geoResp = await fetch(geoUrl.toString());
                const geoJson = await geoResp.json().catch(() => ({}));
                if (geoJson.status === "OK") {
                    const results = (geoJson.results || [])
                        .map((item) => ({
                            label: item.formatted_address || q,
                            lat: Number(item.geometry?.location?.lat),
                            lng: Number(item.geometry?.location?.lng),
                            city: "",
                            state: "",
                        }))
                        .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
                    if (results.length) {
                        return res.status(200).json({
                            success: true,
                            provider: "google_geocoding",
                            data: results.slice(0, 8),
                        });
                    }
                }
            }
        }

        // 2) Geoapify
        if (keys.geoapify) {
            const url = new URL("https://api.geoapify.com/v1/geocode/search");
            url.searchParams.set("text", q);
            url.searchParams.set("limit", "8");
            url.searchParams.set("filter", "countrycode:in");
            url.searchParams.set("bias", "countrycode:in");
            url.searchParams.set("apiKey", keys.geoapify);

            const resp = await fetch(url.toString());
            if (resp.ok) {
                const json = await resp.json();
                const features = Array.isArray(json.features) ? json.features : [];
                const results = features
                    .map((f) => {
                        const props = f.properties || {};
                        const [lng, lat] = f.geometry?.coordinates || [];
                        return {
                            label: props.formatted || props.name || q,
                            lat: Number(lat),
                            lng: Number(lng),
                            city: props.city || props.county || "",
                            state: props.state || "",
                        };
                    })
                    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
                if (results.length) {
                    return res.status(200).json({
                        success: true,
                        provider: "geoapify",
                        data: results,
                    });
                }
            }
        }

        // 3) Nominatim free fallback (OpenStreetMap — not Google listings)
        const nomUrl = new URL("https://nominatim.openstreetmap.org/search");
        nomUrl.searchParams.set("q", q);
        nomUrl.searchParams.set("format", "jsonv2");
        nomUrl.searchParams.set("limit", "8");
        nomUrl.searchParams.set("countrycodes", "in");
        nomUrl.searchParams.set("addressdetails", "1");
        nomUrl.searchParams.set("dedupe", "1");

        const resp = await fetch(nomUrl.toString(), {
            headers: {
                "User-Agent": "TruewayTaxisCRM/1.0 (zone-admin)",
                Accept: "application/json",
            },
        });
        if (!resp.ok) {
            return res.status(502).json({
                success: false,
                message:
                    "Map search unavailable. Add a Google Maps API key in Settings → API Keys for Google places.",
            });
        }
        const json = await resp.json();
        const results = (Array.isArray(json) ? json : [])
            .map((item) => ({
                label: item.display_name || q,
                lat: Number(item.lat),
                lng: Number(item.lon),
                city: item.address?.city || item.address?.town || item.address?.village || "",
                state: item.address?.state || "",
            }))
            .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));

        res.status(200).json({
            success: true,
            provider: "nominatim",
            data: results,
            hint: keys.google
                ? undefined
                : "For Google-registered shops/places, add Google Maps API key in API Keys settings.",
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    createZone,
    getZones,
    getZoneById,
    updateZone,
    changeZoneStatus,
    deleteZone,
    geocodeSearch,
};
