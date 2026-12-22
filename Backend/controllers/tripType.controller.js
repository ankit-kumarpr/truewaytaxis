const odm = require("../db/odm");
const TripType = require("../models/TripType");

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePagination = (page, limit) => {
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const skip = (pageNum - 1) * limitNum;
    return { pageNum, limitNum, skip };
};

// POST /admin/trip-types/create
const createTripType = async (req, res, next) => {
    try {
        const { name, description, requiresEndDate } = req.body || {};

        if (!name || !String(name).trim()) {
            return res.status(400).json({ success: false, message: "Trip type name is required" });
        }

        const doc = await TripType.create({
            name: String(name).trim(),
            description: description != null ? String(description).trim() : "",
            requiresEndDate: Boolean(requiresEndDate === true || requiresEndDate === "1" || requiresEndDate === "true"),
            createdBy: req.user._id,
        });

        res.status(201).json({ success: true, data: doc });
    } catch (error) {
        next(error);
    }
};

// GET /admin/trip-types/list?search=&status=&page=&limit=
const getTripTypes = async (req, res, next) => {
    try {
        const { search, status, page = 1, limit = 10 } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);

        const filter = {};

        if (status) {
            if (!["ACTIVE", "INACTIVE"].includes(status)) {
                return res.status(400).json({ success: false, message: "Invalid status. Use ACTIVE or INACTIVE" });
            }
            filter.status = status;
        }

        if (search) {
            const rx = { $regex: escapeRegex(String(search)), $options: "i" };
            filter.$or = [{ name: rx }, { description: rx }];
        }

        const [total, rows] = await Promise.all([
            TripType.countDocuments(filter),
            TripType.find(filter)
                .skip(skip)
                .limit(limitNum)
                .sort({ createdAt: -1 })
                .lean(),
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

// GET /admin/trip-types/details/:id
const getTripTypeById = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid trip type ID format" });
        }

        const doc = await TripType.findById(req.params.id).lean();
        if (!doc) {
            return res.status(404).json({ success: false, message: "Trip type not found" });
        }

        res.status(200).json({ success: true, data: doc });
    } catch (error) {
        next(error);
    }
};

// PATCH /admin/trip-types/update/:id
const updateTripType = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid trip type ID format" });
        }

        const { name, description, requiresEndDate } = req.body || {};
        const doc = await TripType.findById(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Trip type not found" });
        }

        if (name != null) {
            if (!String(name).trim()) {
                return res.status(400).json({ success: false, message: "Trip type name is required" });
            }
            doc.name = String(name).trim();
        }
        if (description != null) {
            doc.description = String(description).trim();
        }
        if (requiresEndDate != null) {
            doc.requiresEndDate = Boolean(
                requiresEndDate === true || requiresEndDate === "1" || requiresEndDate === "true"
            );
        }

        await doc.save();
        res.status(200).json({ success: true, data: doc });
    } catch (error) {
        next(error);
    }
};

// PATCH /admin/trip-types/status/:id
const changeTripTypeStatus = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid trip type ID format" });
        }

        const { status } = req.body || {};
        if (!["ACTIVE", "INACTIVE"].includes(status)) {
            return res.status(400).json({ success: false, message: "Invalid status value. Use ACTIVE or INACTIVE" });
        }

        const doc = await TripType.findById(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Trip type not found" });
        }

        doc.status = status;
        await doc.save();

        res.status(200).json({ success: true, data: doc, message: `Trip type marked as ${status}` });
    } catch (error) {
        next(error);
    }
};

// DELETE /admin/trip-types/:id
const deleteTripType = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid trip type ID format" });
        }

        const doc = await TripType.findByIdAndDelete(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Trip type not found" });
        }

        res.status(200).json({ success: true, message: "Trip type deleted successfully" });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    createTripType,
    getTripTypes,
    getTripTypeById,
    updateTripType,
    changeTripTypeStatus,
    deleteTripType,
};
