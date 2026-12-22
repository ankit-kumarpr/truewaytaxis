const odm = require("../db/odm");
const Department = require("../models/Department");
const Designation = require("../models/Designation");

// ─── Helpers ──────────────────────────────────────────────────────────────────
const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePagination = (page, limit) => {
    const pageNum  = Math.max(parseInt(page,  10) || 1,  1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
    const skip     = (pageNum - 1) * limitNum;
    return { pageNum, limitNum, skip };
};

// @desc    Create a Department
// @route   POST /api/v1/admin/departments/create
// @access  Private/Admin
const createDepartment = async (req, res, next) => {
    try {
        const { name } = req.body;

        if (!name || !name.trim()) {
            return res.status(400).json({ success: false, message: "Department name is required" });
        }

        // Let PostgreSQL unique index enforce uniqueness — catch 11000 in global handler
        const dept = await Department.create({
            name: name.trim(),
            createdBy: req.user._id,
        });

        res.status(201).json({ success: true, data: dept });
    } catch (error) {
        next(error);
    }
};

// @desc    Get all Departments
// @route   GET /api/v1/admin/departments/list
// @access  Private/Admin
const getDepartments = async (req, res, next) => {
    try {
        const { search, status, page = 1, limit = 10 } = req.query;
        const { pageNum, limitNum, skip } = parsePagination(page, limit);

        let filter = {};

        // Validate status if provided
        if (status) {
            if (!["ACTIVE", "INACTIVE"].includes(status)) {
                return res.status(400).json({ success: false, message: "Invalid status. Use ACTIVE or INACTIVE" });
            }
            filter.status = status;
        }

        // Regex escaped — prevents ReDoS
        if (search) {
            filter.name = { $regex: escapeRegex(search), $options: "i" };
        }

        const [total, depts] = await Promise.all([
            Department.countDocuments(filter),
            Department.find(filter)
                .skip(skip)
                .limit(limitNum)
                .sort({ createdAt: -1 })
                .lean(),
        ]);

        res.status(200).json({
            success: true,
            data: depts,
            pagination: {
                total,
                page:  pageNum,
                pages: Math.ceil(total / limitNum),
                limit: limitNum,
            },
        });
    } catch (error) {
        next(error);
    }
};

// @desc    Get Department by ID
// @route   GET /api/v1/admin/departments/details/:id
// @access  Private/Admin
const getDepartmentById = async (req, res, next) => {
    try {
        // Guard invalid record id — prevents CastError → 500
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid department ID format" });
        }

        const dept = await Department.findById(req.params.id).lean();
        if (!dept) {
            return res.status(404).json({ success: false, message: "Department not found" });
        }

        res.status(200).json({ success: true, data: dept });
    } catch (error) {
        next(error);
    }
};

// @desc    Update Department
// @route   PATCH /api/v1/admin/departments/update/:id
// @access  Private/Admin
const updateDepartment = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid department ID format" });
        }

        const { name } = req.body;
        if (name === undefined) {
            return res.status(400).json({
                success: false,
                message: "Nothing to update — send name",
            });
        }
        const trimmed = String(name || "").trim();
        if (!trimmed) {
            return res.status(400).json({
                success: false,
                message: "Department name is required",
            });
        }

        const dept = await Department.findById(req.params.id);
        if (!dept) {
            return res.status(404).json({ success: false, message: "Department not found" });
        }

        dept.name = trimmed;
        await dept.save();
        res.status(200).json({
            success: true,
            data: dept,
            message: "Department updated",
        });
    } catch (error) {
        next(error); // 11000 caught by global handler
    }
};

// @desc    Change Department Status
// @route   PATCH /api/v1/admin/departments/status/:id
// @access  Private/Admin
const changeDepartmentStatus = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid department ID format" });
        }

        const { status } = req.body;
        if (!["ACTIVE", "INACTIVE"].includes(status)) {
            return res.status(400).json({ success: false, message: "Invalid status value. Use ACTIVE or INACTIVE" });
        }

        const dept = await Department.findById(req.params.id);
        if (!dept) {
            return res.status(404).json({ success: false, message: "Department not found" });
        }

        dept.status = status;
        await dept.save();

        res.status(200).json({ success: true, data: dept, message: `Department marked as ${status}` });
    } catch (error) {
        next(error);
    }
};

// @desc    Delete Department
// @route   DELETE /api/v1/admin/departments/:id
const deleteDepartment = async (req, res, next) => {
    try {
        if (!odm.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid department ID format" });
        }

        const linked = await Designation.countDocuments({ department: req.params.id });
        if (linked > 0) {
            return res.status(400).json({
                success: false,
                message: `Cannot delete — ${linked} designation(s) belong to this department. Delete or move them first.`,
            });
        }

        const dept = await Department.findByIdAndDelete(req.params.id);
        if (!dept) {
            return res.status(404).json({ success: false, message: "Department not found" });
        }

        res.status(200).json({ success: true, message: "Department deleted successfully" });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    createDepartment,
    getDepartments,
    getDepartmentById,
    updateDepartment,
    changeDepartmentStatus,
    deleteDepartment,
};
