const odm = require("../db/odm");
const CarCategory = require("../models/CarCategory");
const Vehicle = require("../models/Vehicle");

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePagination = (page, limit) => {
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const skip = (pageNum - 1) * limitNum;
    return { pageNum, limitNum, skip };
};

// POST /admin/car-categories/create
const createCarCategory = async (req, res, next) => {
    try {
        const { name, description } = req.body || {};

        if (!name || !String(name).trim()) {
            return res.status(400).json({ success: false, message: "Category name is required" });
        }

        const doc = await CarCategory.create({
            name: String(name).trim(),
            description: description != null ? String(description).trim() : "",
            createdBy: req.user._id,
        });

        res.status(201).json({ success: true, data: doc });
    } catch (error) {
        next(error);
    }
};

// GET /admin/car-categories/list?search=&status=&page=&limit=
const getCarCategories = async (req, res, next) => {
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
            CarCategory.countDocuments(filter),
            CarCategory.find(filter)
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

// GET /admin/car-categories/details/:id
const getCarCategoryById = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid category ID format" });
        }

        const doc = await CarCategory.findById(req.params.id).lean();
        if (!doc) {
            return res.status(404).json({ success: false, message: "Car category not found" });
        }

        res.status(200).json({ success: true, data: doc });
    } catch (error) {
        next(error);
    }
};

// PATCH /admin/car-categories/update/:id
const updateCarCategory = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid category ID format" });
        }

        const { name, description } = req.body || {};
        const doc = await CarCategory.findById(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Car category not found" });
        }

        if (name != null) {
            if (!String(name).trim()) {
                return res.status(400).json({ success: false, message: "Category name is required" });
            }
            doc.name = String(name).trim();
        }
        if (description != null) {
            doc.description = String(description).trim();
        }

        await doc.save();
        res.status(200).json({ success: true, data: doc });
    } catch (error) {
        next(error);
    }
};

// PATCH /admin/car-categories/status/:id
const changeCarCategoryStatus = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid category ID format" });
        }

        const { status } = req.body || {};
        if (!["ACTIVE", "INACTIVE"].includes(status)) {
            return res.status(400).json({ success: false, message: "Invalid status value. Use ACTIVE or INACTIVE" });
        }

        const doc = await CarCategory.findById(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Car category not found" });
        }

        doc.status = status;
        await doc.save();

        res.status(200).json({ success: true, data: doc, message: `Car category marked as ${status}` });
    } catch (error) {
        next(error);
    }
};

// DELETE /admin/car-categories/:id
const deleteCarCategory = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid category ID format" });
        }

        const linked = await Vehicle.countDocuments({ category: req.params.id });
        if (linked > 0) {
            return res.status(400).json({
                success: false,
                message: `Cannot delete — ${linked} vehicle(s) use this category`,
            });
        }

        const doc = await CarCategory.findByIdAndDelete(req.params.id);
        if (!doc) {
            return res.status(404).json({ success: false, message: "Car category not found" });
        }

        res.status(200).json({ success: true, message: "Car category deleted successfully" });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    createCarCategory,
    getCarCategories,
    getCarCategoryById,
    updateCarCategory,
    changeCarCategoryStatus,
    deleteCarCategory,
};
