const express = require("express");
const router = express.Router();
const { requirePermission } = require("../middlewares/auth.middleware");
const { receiveCompanyMedia } = require("../config/upload");
const {
    getCompany,
    getCompanyBrand,
    getCompanyOps,
    upsertCompany,
    deleteCompanyLogo,
    deleteCompanyQrCode,
} = require("../controllers/company.controller");

router.get("/brand", getCompanyBrand);
router.get("/ops", getCompanyOps);
router.get("/", requirePermission("company.view", "company.edit"), getCompany);

router.put(
    "/",
    requirePermission("company.edit"),
    receiveCompanyMedia,
    upsertCompany
);

router.delete("/logo", requirePermission("company.edit"), deleteCompanyLogo);
router.delete("/qr-code", requirePermission("company.edit"), deleteCompanyQrCode);

module.exports = router;
