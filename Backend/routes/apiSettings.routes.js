const express = require("express");
const router = express.Router();
const { requirePermission } = require("../middlewares/auth.middleware");
const {
    getApiSettings,
    updateApiSettings,
} = require("../controllers/apiSettings.controller");

router.get("/", requirePermission("api_keys.view", "api_keys.edit"), getApiSettings);
router.put("/", requirePermission("api_keys.edit"), updateApiSettings);

module.exports = router;
