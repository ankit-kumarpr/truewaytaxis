const express = require("express");
const router = express.Router();

const {
    createDepartment,
    getDepartments,
    getDepartmentById,
    updateDepartment,
    changeDepartmentStatus,
    deleteDepartment,
} = require("../controllers/department.controller");
const {
    createDesignation,
    getDesignations,
    getDesignationById,
    getDesignationsByDepartment,
    updateDesignation,
    setDesignationPermissions,
    changeDesignationStatus,
    deleteDesignation,
} = require("../controllers/designation.controller");
const {
    createVendorType,
    getVendorTypes,
    getVendorTypeById,
    updateVendorType,
    changeVendorTypeStatus,
    deleteVendorType,
} = require("../controllers/vendorType.controller");
const {
    createVendor,
    getVendors,
    getVendorById,
    updateVendor,
    changeVendorStatus,
    deleteVendor,
    exportVendors,
    convertDriverToVendor,
} = require("../controllers/vendor.controller");
const {
    createDriver,
    getDrivers,
    getDriverById,
    updateDriver,
    changeDriverStatus,
    changeDriverVerification,
    deleteDriver,
    exportDriversExcel,
    exportDriversPdf,
} = require("../controllers/driver.controller");
const {
    createCarCategory,
    getCarCategories,
    getCarCategoryById,
    updateCarCategory,
    changeCarCategoryStatus,
    deleteCarCategory,
} = require("../controllers/carCategory.controller");
const {
    createTripType,
    getTripTypes,
    getTripTypeById,
    updateTripType,
    changeTripTypeStatus,
    deleteTripType,
} = require("../controllers/tripType.controller");
const {
    createFeedbackType,
    getFeedbackTypes,
    getFeedbackTypeById,
    updateFeedbackType,
    changeFeedbackTypeStatus,
    deleteFeedbackType,
} = require("../controllers/feedbackType.controller");
const {
    listFeedback,
    getFeedbackSummary,
    getFeedbackById,
    lookupLead,
    createLeadFeedback,
    updateLeadFeedback,
    deleteLeadFeedback,
} = require("../controllers/leadFeedback.controller");
const {
    createZone,
    getZones,
    getZoneById,
    updateZone,
    changeZoneStatus,
    deleteZone,
    geocodeSearch,
} = require("../controllers/zone.controller");
const {
    createLead,
    getLeads,
    getLeadById,
    updateLead,
    deleteLead,
    changeLeadStatusEndpoint,
    getLeadActivity,
    getLeadStats,
    checkLeadDuplicates,
    exportLeadsExcel,
    exportLeadsPdf,
} = require("../controllers/lead.controller");
const {
    listFollowUps,
    createFollowUp,
    updateFollowUp,
    deleteFollowUp,
    completeFollowUp,
    rescheduleFollowUp,
    getUpcomingFollowUps,
    getOverdueFollowUps,
} = require("../controllers/followUp.controller");
const {
    listQuotations,
    listAllQuotations,
    getQuotation,
    createQuotation,
    updateQuotationDraft,
    deleteQuotationDraft,
    duplicateQuotation,
    generatePdf,
    downloadPdf,
    acceptQuotation,
    rejectQuotation,
    sendQuotation,
    listCommunications,
} = require("../controllers/quotation.controller");
const {
    approveCustomer,
    saveFinalTripDetails,
    uploadLeadDocument,
    configurePayment,
    recordPayment,
    updatePaymentRecord,
    getPaymentSummary,
    confirmBooking,
    assignFleet,
    updateFleetDriverFare,
    startTrip,
    completeTrip,
    getBookingForLead,
    getRazorpayStatus,
    createRazorpayOrder,
    verifyRazorpayPayment,
    sendPaymentQr,
    getPaymentQrStatus,
} = require("../controllers/bookingWorkflow.controller");
const {
    createInvoice,
    listInvoices,
    listAllInvoices,
    getInvoice,
    updateInvoice,
    deleteInvoice,
    sendInvoice,
    downloadInvoicePdf,
} = require("../controllers/invoice.controller");
const {
    listAllPayments,
    voidPayment,
} = require("../controllers/payments.controller");
const {
    listPaymentDetails,
    exportPaymentDetailsExcel,
    exportPaymentDetailsPdf,
    searchPayableTrips,
    listDriverPayouts,
    listCompleteReport,
    exportCompleteReportExcel,
    recordDriverPayout,
    updateDriverPayoutEntry,
    unlockDriverPayout,
} = require("../controllers/accounts.controller");
const {
    listNotifications,
    getUnreadCount,
    markRead,
    markAllRead,
    deleteNotification,
    deleteAllNotifications,
    getPreferences,
    updatePreferences,
} = require("../controllers/notification.controller");
const { getDashboard } = require("../controllers/dashboard.controller");
const {
    createCustomer,
    getCustomers,
    getCustomerById,
    updateCustomer,
    changeCustomerStatus,
    deleteCustomer,
    convertLeadToCustomer,
    exportCustomersExcel,
    exportCustomersPdf,
} = require("../controllers/customer.controller");
const {
    lookupRc,
    createVehicle,
    getVehicles,
    getVehicleById,
    updateVehicle,
    changeVehicleStatus,
    deleteVehicle,
    exportVehiclesExcel,
    exportVehiclesPdf,
} = require("../controllers/vehicle.controller");
const {
    receiveVendorDocuments,
    receiveDriverDocuments,
    receiveVehicleImages,
    receiveCustomerDocuments,
    receiveLeadDocument,
} = require("../config/upload");
const { authenticate, authorize, requirePermission } = require("../middlewares/auth.middleware");

/**
 * @swagger
 * tags:
 *   name: Admin
 *   description: Departments, Designations, Staff & Permissions
 */

router.use(authenticate, authorize("ADMIN"));

router.get(
    "/dashboard",
    requirePermission("dashboard.view", "leads.view", "staff.view"),
    getDashboard
);

router.use("/staff", require("./staff.routes"));
router.use("/permissions", require("./permission.routes"));
router.use("/company", require("./company.routes"));
router.use("/api-settings", require("./apiSettings.routes"));

// ─── Departments ─────────────────────────────────────────────────────────────

/**
 * @swagger
 * /api/v1/admin/departments/create:
 *   post:
 *     summary: Create a Department
 *     tags: [Admin - Departments]
 *     security:
 *       - BearerAuth: []
 */
router.post("/departments/create", requirePermission("departments.create"), createDepartment);
router.get(
    "/departments/list",
    requirePermission("departments.view", "staff.view", "staff.create", "staff.edit"),
    getDepartments
);
router.get("/departments/details/:id", requirePermission("departments.view"), getDepartmentById);
router.patch("/departments/update/:id", requirePermission("departments.edit"), updateDepartment);
router.patch(
    "/departments/status/:id",
    requirePermission("departments.status"),
    changeDepartmentStatus
);
router.delete("/departments/:id", requirePermission("departments.delete"), deleteDepartment);

// ─── Designations ────────────────────────────────────────────────────────────

router.post("/designations/create", requirePermission("designations.create"), createDesignation);
router.get(
    "/designations/list",
    requirePermission("designations.view", "staff.view", "staff.create", "staff.edit"),
    getDesignations
);
router.get("/designations/details/:id", requirePermission("designations.view"), getDesignationById);
router.get(
    "/designations/list/department/:departmentId",
    requirePermission("designations.view", "staff.view", "staff.create", "staff.edit"),
    getDesignationsByDepartment
);
router.patch("/designations/update/:id", requirePermission("designations.edit"), updateDesignation);
router.put(
    "/designations/:id/permissions",
    requirePermission("designations.permissions"),
    setDesignationPermissions
);
router.patch(
    "/designations/status/:id",
    requirePermission("designations.status"),
    changeDesignationStatus
);
router.delete("/designations/:id", requirePermission("designations.delete"), deleteDesignation);

// ─── Vendor Types ────────────────────────────────────────────────────────────

router.post("/vendor-types/create", requirePermission("vendor_types.create"), createVendorType);
router.get("/vendor-types/list", requirePermission("vendor_types.view", "vendors.view", "vendors.create", "vendors.edit"), getVendorTypes);
router.get("/vendor-types/details/:id", requirePermission("vendor_types.view"), getVendorTypeById);
router.patch("/vendor-types/update/:id", requirePermission("vendor_types.edit"), updateVendorType);
router.patch("/vendor-types/status/:id", requirePermission("vendor_types.status"), changeVendorTypeStatus);
router.delete("/vendor-types/:id", requirePermission("vendor_types.delete"), deleteVendorType);

// ─── Vendors ─────────────────────────────────────────────────────────────────

router.post(
    "/vendors/create",
    requirePermission("vendors.create"),
    receiveVendorDocuments,
    createVendor
);
router.get(
    "/vendors/list",
    requirePermission("vendors.view", "vehicles.view", "vehicles.create", "vehicles.edit"),
    getVendors
);
router.get("/vendors/export", requirePermission("vendors.view"), exportVendors);
router.get("/vendors/details/:id", requirePermission("vendors.view"), getVendorById);
router.patch(
    "/vendors/update/:id",
    requirePermission("vendors.edit"),
    receiveVendorDocuments,
    updateVendor
);
router.patch(
    "/vendors/status/:id",
    requirePermission("vendors.status", "vendors.verify"),
    changeVendorStatus
);
router.delete("/vendors/:id", requirePermission("vendors.delete"), deleteVendor);

// ─── Drivers ─────────────────────────────────────────────────────────────────

router.post(
    "/drivers/create",
    requirePermission("drivers.create"),
    receiveDriverDocuments,
    createDriver
);
router.get(
    "/drivers/list",
    requirePermission("drivers.view", "vehicles.view", "vehicles.create", "vehicles.edit"),
    getDrivers
);
router.get("/drivers/export.xlsx", requirePermission("drivers.view"), exportDriversExcel);
router.get("/drivers/export.pdf", requirePermission("drivers.view"), exportDriversPdf);
router.get("/drivers/details/:code", requirePermission("drivers.view"), getDriverById);
router.patch(
    "/drivers/update/:code",
    requirePermission("drivers.edit"),
    receiveDriverDocuments,
    updateDriver
);
router.patch("/drivers/status/:code", requirePermission("drivers.status"), changeDriverStatus);
router.patch(
    "/drivers/verification/:code",
    requirePermission("drivers.verify"),
    changeDriverVerification
);
router.post(
    "/drivers/:code/convert",
    requirePermission("drivers.convert", "vendors.create"),
    receiveVendorDocuments,
    convertDriverToVendor
);
router.delete("/drivers/:code", requirePermission("drivers.delete"), deleteDriver);

// ─── Car Categories ──────────────────────────────────────────────────────────

router.post("/car-categories/create", requirePermission("car_categories.create"), createCarCategory);
router.get(
    "/car-categories/list",
    requirePermission("car_categories.view", "vehicles.view", "vehicles.create", "vehicles.edit"),
    getCarCategories
);
router.get("/car-categories/details/:id", requirePermission("car_categories.view"), getCarCategoryById);
router.patch("/car-categories/update/:id", requirePermission("car_categories.edit"), updateCarCategory);
router.patch("/car-categories/status/:id", requirePermission("car_categories.status"), changeCarCategoryStatus);
router.delete("/car-categories/:id", requirePermission("car_categories.delete"), deleteCarCategory);

// ─── Vehicles ────────────────────────────────────────────────────────────────

router.post(
    "/vehicles/lookup-rc",
    requirePermission("vehicles.create", "vehicles.edit"),
    lookupRc
);
router.post(
    "/vehicles/create",
    requirePermission("vehicles.create"),
    receiveVehicleImages,
    createVehicle
);
router.get("/vehicles/list", requirePermission("vehicles.view"), getVehicles);
router.get("/vehicles/export.xlsx", requirePermission("vehicles.view"), exportVehiclesExcel);
router.get("/vehicles/export.pdf", requirePermission("vehicles.view"), exportVehiclesPdf);
router.get("/vehicles/details/:code", requirePermission("vehicles.view"), getVehicleById);
router.patch(
    "/vehicles/update/:code",
    requirePermission("vehicles.edit"),
    receiveVehicleImages,
    updateVehicle
);
router.patch("/vehicles/status/:code", requirePermission("vehicles.status"), changeVehicleStatus);
router.delete("/vehicles/:code", requirePermission("vehicles.delete"), deleteVehicle);

// ─── Trip Types ──────────────────────────────────────────────────────────────

router.post("/trip-types/create", requirePermission("trip_types.create"), createTripType);
router.get(
    "/trip-types/list",
    requirePermission(
        "trip_types.view",
        "trips.view",
        "trips.create",
        "trips.edit",
        "leads.view",
        "leads.create",
        "leads.edit"
    ),
    getTripTypes
);
router.get("/trip-types/details/:id", requirePermission("trip_types.view"), getTripTypeById);
router.patch("/trip-types/update/:id", requirePermission("trip_types.edit"), updateTripType);
router.patch("/trip-types/status/:id", requirePermission("trip_types.status"), changeTripTypeStatus);
router.delete("/trip-types/:id", requirePermission("trip_types.delete"), deleteTripType);

// ─── Feedback types ──────────────────────────────────────────────────────────

router.post("/feedback-types/create", requirePermission("feedback_types.create"), createFeedbackType);
router.get(
    "/feedback-types/list",
    requirePermission("feedback_types.view", "leads.view", "leads.feedback", "leads.edit"),
    getFeedbackTypes
);
router.get("/feedback-types/details/:id", requirePermission("feedback_types.view"), getFeedbackTypeById);
router.patch("/feedback-types/update/:id", requirePermission("feedback_types.edit"), updateFeedbackType);
router.patch("/feedback-types/status/:id", requirePermission("feedback_types.status"), changeFeedbackTypeStatus);
router.delete("/feedback-types/:id", requirePermission("feedback_types.delete"), deleteFeedbackType);

// ─── Lead feedback ───────────────────────────────────────────────────────────

router.get("/feedback/summary", requirePermission("leads.view", "leads.feedback"), getFeedbackSummary);
router.get("/feedback/list", requirePermission("leads.view", "leads.feedback"), listFeedback);
router.get("/feedback/lead-lookup", requirePermission("leads.feedback", "leads.edit", "leads.view"), lookupLead);
router.post("/feedback/create", requirePermission("leads.feedback", "leads.edit"), createLeadFeedback);
router.get("/feedback/details/:id", requirePermission("leads.view", "leads.feedback"), getFeedbackById);
router.patch("/feedback/update/:id", requirePermission("leads.feedback", "leads.edit"), updateLeadFeedback);
router.delete("/feedback/:id", requirePermission("leads.feedback", "leads.edit"), deleteLeadFeedback);

// ─── Zones (map polygons + employee assignment) ───────────────────────────────

router.get(
    "/zones/geocode",
    requirePermission("zones.view", "zones.create", "zones.edit"),
    geocodeSearch
);
router.post("/zones/create", requirePermission("zones.create"), createZone);
router.get(
    "/zones/list",
    requirePermission(
        "zones.view",
        "leads.view",
        "leads.create",
        "leads.edit",
        "staff.view"
    ),
    getZones
);
router.get("/zones/details/:id", requirePermission("zones.view"), getZoneById);
router.patch("/zones/update/:id", requirePermission("zones.edit"), updateZone);
router.patch("/zones/status/:id", requirePermission("zones.status"), changeZoneStatus);
router.delete("/zones/:id", requirePermission("zones.delete"), deleteZone);

// ─── Leads ───────────────────────────────────────────────────────────────────

router.post("/leads/create", requirePermission("leads.create"), createLead);
router.get(
    "/leads/check-duplicates",
    requirePermission("leads.create", "leads.view"),
    checkLeadDuplicates
);
router.get("/leads/stats", requirePermission("leads.view"), getLeadStats);
router.get("/leads/reports/summary", requirePermission("leads.view"), getLeadStats);
router.get("/leads/follow-ups/upcoming", requirePermission("leads.view", "leads.followups"), getUpcomingFollowUps);
router.get("/leads/follow-ups/overdue", requirePermission("leads.view", "leads.followups"), getOverdueFollowUps);
router.get("/leads/list", requirePermission("leads.view"), getLeads);
router.get("/leads/export.xlsx", requirePermission("leads.view"), exportLeadsExcel);
router.get("/leads/export.pdf", requirePermission("leads.view"), exportLeadsPdf);
router.get("/leads/details/:code", requirePermission("leads.view"), getLeadById);
router.patch("/leads/update/:code", requirePermission("leads.edit"), updateLead);
router.patch(
    "/leads/:code/status",
    requirePermission("leads.status", "leads.bookings_cancel", "leads.edit"),
    changeLeadStatusEndpoint
);
router.get("/leads/:code/activity", requirePermission("leads.view"), getLeadActivity);
router.post(
    "/leads/:code/convert",
    requirePermission("leads.convert", "customers.create"),
    convertLeadToCustomer
);
router.delete("/leads/:code", requirePermission("leads.delete"), deleteLead);

// Follow-ups
router.get("/leads/:code/feedback", requirePermission("leads.view", "leads.feedback"), listFeedback);
router.post("/leads/:code/feedback", requirePermission("leads.feedback", "leads.edit"), createLeadFeedback);
router.get("/leads/:code/follow-ups", requirePermission("leads.view", "leads.followups"), listFollowUps);
router.post("/leads/:code/follow-ups", requirePermission("leads.followups", "leads.edit"), createFollowUp);
router.patch(
    "/leads/:code/follow-ups/:followUpId",
    requirePermission("leads.followups", "leads.edit"),
    updateFollowUp
);
router.delete(
    "/leads/:code/follow-ups/:followUpId",
    requirePermission("leads.followups", "leads.edit"),
    deleteFollowUp
);
router.post(
    "/leads/:code/follow-ups/:followUpId/complete",
    requirePermission("leads.followups", "leads.edit"),
    completeFollowUp
);
router.post(
    "/leads/:code/follow-ups/:followUpId/reschedule",
    requirePermission("leads.followups", "leads.edit"),
    rescheduleFollowUp
);

// Global quotations / invoices (all leads)
router.get(
    "/quotations",
    requirePermission("leads.view", "leads.quotations"),
    listAllQuotations
);
router.get(
    "/invoices",
    requirePermission("leads.view", "leads.bookings_confirm", "invoices.view"),
    listAllInvoices
);

// Payment records (lead/booking money — not accounts desk)
router.get(
    "/payments",
    requirePermission("leads.payments", "leads.view"),
    listAllPayments
);
router.post(
    "/payments/:id/void",
    requirePermission("leads.payments"),
    voidPayment
);

// Accounts — payment details desk
router.get(
    "/accounts/payment-details",
    requirePermission("accounts.view", "leads.payments", "leads.view"),
    listPaymentDetails
);
router.get(
    "/accounts/payment-details/export.xlsx",
    requirePermission("accounts.export", "accounts.view"),
    exportPaymentDetailsExcel
);
router.get(
    "/accounts/payment-details/export.pdf",
    requirePermission("accounts.export", "accounts.view"),
    exportPaymentDetailsPdf
);
router.get(
    "/accounts/trips/search",
    requirePermission("accounts.view", "leads.payments", "leads.view"),
    searchPayableTrips
);
router.get(
    "/accounts/driver-payments",
    requirePermission("accounts.view", "leads.payments", "leads.view"),
    listDriverPayouts
);
router.get(
    "/accounts/complete-report",
    requirePermission("accounts.view", "leads.payments", "leads.view"),
    listCompleteReport
);
router.get(
    "/accounts/complete-report/export.xlsx",
    requirePermission("accounts.export", "accounts.view"),
    exportCompleteReportExcel
);
router.post(
    "/accounts/driver-payout",
    requirePermission("accounts.view", "leads.payments"),
    receiveLeadDocument,
    recordDriverPayout
);
router.put(
    "/accounts/driver-payout/:bookingId/entries/:entryId",
    requirePermission("accounts.view", "leads.payments"),
    receiveLeadDocument,
    updateDriverPayoutEntry
);
router.post(
    "/accounts/driver-payout/:bookingId/unlock",
    requirePermission("accounts.view", "leads.payments"),
    unlockDriverPayout
);

// Admin in-app notifications (does not affect customer email/WA/SMS)
router.get("/notifications", listNotifications);
router.get("/notifications/unread-count", getUnreadCount);
router.get("/notifications/preferences", getPreferences);
router.put("/notifications/preferences", updatePreferences);
router.post("/notifications/read-all", markAllRead);
router.delete("/notifications", deleteAllNotifications);
router.post("/notifications/:id/read", markRead);
router.delete("/notifications/:id", deleteNotification);

// Quotations
router.get("/leads/:code/quotations", requirePermission("leads.view", "leads.quotations"), listQuotations);
router.post("/leads/:code/quotations", requirePermission("leads.quotations", "leads.edit"), createQuotation);
router.get(
    "/leads/:code/quotations/:quotationId",
    requirePermission("leads.view", "leads.quotations"),
    getQuotation
);
router.patch(
    "/leads/:code/quotations/:quotationId",
    requirePermission("leads.quotations", "leads.edit"),
    updateQuotationDraft
);
router.delete(
    "/leads/:code/quotations/:quotationId",
    requirePermission("leads.quotations_delete", "leads.quotations", "leads.edit"),
    deleteQuotationDraft
);
router.post(
    "/leads/:code/quotations/:quotationId/duplicate",
    requirePermission("leads.quotations", "leads.edit"),
    duplicateQuotation
);
router.post(
    "/leads/:code/quotations/:quotationId/pdf",
    requirePermission("leads.quotations", "leads.view"),
    generatePdf
);
router.get(
    "/leads/:code/quotations/:quotationId/pdf",
    requirePermission("leads.quotations", "leads.view"),
    downloadPdf
);
router.post(
    "/leads/:code/quotations/:quotationId/send",
    requirePermission("leads.quotations_send", "leads.quotations", "leads.edit"),
    sendQuotation
);
router.post(
    "/leads/:code/quotations/:quotationId/accept",
    requirePermission("leads.quotations", "leads.edit"),
    acceptQuotation
);
router.post(
    "/leads/:code/quotations/:quotationId/reject",
    requirePermission("leads.quotations", "leads.edit"),
    rejectQuotation
);
router.get(
    "/leads/:code/quotations/:quotationId/communications",
    requirePermission("leads.view", "leads.quotations"),
    listCommunications
);

// Booking workflow (through confirmation only)
router.post(
    "/leads/:code/approve-customer",
    requirePermission("leads.bookings_confirm", "leads.edit"),
    approveCustomer
);
router.post(
    "/leads/:code/final-trip",
    requirePermission("leads.bookings_confirm", "leads.edit"),
    saveFinalTripDetails
);
router.post(
    "/leads/:code/documents",
    requirePermission("leads.edit", "leads.bookings_confirm"),
    receiveLeadDocument,
    uploadLeadDocument
);
router.post(
    "/leads/:code/payment-config",
    requirePermission("leads.payments", "leads.bookings_confirm"),
    configurePayment
);
router.post(
    "/leads/:code/payments",
    requirePermission("leads.payments"),
    receiveLeadDocument,
    recordPayment
);
router.patch(
    "/leads/:code/payments/:paymentId",
    requirePermission("leads.payments"),
    updatePaymentRecord
);
router.get(
    "/leads/:code/payments/summary",
    requirePermission("leads.view", "leads.payments"),
    getPaymentSummary
);
router.post(
    "/leads/:code/confirm-booking",
    requirePermission("leads.bookings_confirm"),
    confirmBooking
);

router.post(
    "/leads/:code/assign-fleet",
    requirePermission("leads.bookings_confirm", "leads.edit"),
    assignFleet
);
router.patch(
    "/leads/:code/fleet-fare",
    requirePermission("leads.bookings_confirm", "leads.edit"),
    updateFleetDriverFare
);
router.post(
    "/leads/:code/start-trip",
    requirePermission("leads.bookings_confirm", "leads.edit"),
    startTrip
);
router.post(
    "/leads/:code/complete-trip",
    requirePermission("leads.bookings_complete", "leads.bookings_confirm", "leads.edit"),
    completeTrip
);

router.get(
    "/leads/:code/invoices",
    requirePermission("leads.view", "leads.bookings_confirm"),
    listInvoices
);
router.post(
    "/leads/:code/invoices",
    requirePermission("invoices.create", "leads.bookings_confirm", "leads.edit"),
    createInvoice
);
router.get(
    "/leads/:code/invoices/:invoiceId/pdf",
    requirePermission("leads.view", "leads.bookings_confirm"),
    downloadInvoicePdf
);
router.get(
    "/leads/:code/invoices/:invoiceId",
    requirePermission("leads.view", "leads.bookings_confirm"),
    getInvoice
);
router.patch(
    "/leads/:code/invoices/:invoiceId",
    requirePermission("leads.bookings_confirm", "leads.edit"),
    updateInvoice
);
router.delete(
    "/leads/:code/invoices/:invoiceId",
    requirePermission("leads.bookings_confirm", "leads.edit"),
    deleteInvoice
);
router.post(
    "/leads/:code/invoices/:invoiceId/send",
    requirePermission("leads.bookings_confirm", "leads.edit"),
    sendInvoice
);

router.get(
    "/leads/:code/razorpay/status",
    requirePermission("leads.payments", "leads.bookings_confirm", "leads.view"),
    getRazorpayStatus
);
router.post(
    "/leads/:code/razorpay/order",
    requirePermission("leads.payments", "leads.bookings_confirm"),
    createRazorpayOrder
);
router.post(
    "/leads/:code/razorpay/verify",
    requirePermission("leads.payments", "leads.bookings_confirm"),
    verifyRazorpayPayment
);
router.post(
    "/leads/:code/payment-qr/send",
    requirePermission("leads.payments", "leads.bookings_confirm"),
    sendPaymentQr
);
router.get(
    "/leads/:code/payment-qr/status",
    requirePermission("leads.payments", "leads.bookings_confirm", "leads.view"),
    getPaymentQrStatus
);
router.get(
    "/leads/:code/booking",
    requirePermission("leads.view", "leads.bookings_confirm"),
    getBookingForLead
);

// ─── Customers ───────────────────────────────────────────────────────────────

router.post(
    "/customers/create",
    requirePermission("customers.create"),
    receiveCustomerDocuments,
    createCustomer
);
router.get("/customers/list", requirePermission("customers.view"), getCustomers);
router.get("/customers/export.xlsx", requirePermission("customers.view"), exportCustomersExcel);
router.get("/customers/export.pdf", requirePermission("customers.view"), exportCustomersPdf);
router.get("/customers/details/:code", requirePermission("customers.view"), getCustomerById);
router.patch(
    "/customers/update/:code",
    requirePermission("customers.edit"),
    receiveCustomerDocuments,
    updateCustomer
);
router.patch("/customers/status/:code", requirePermission("customers.status"), changeCustomerStatus);
router.delete("/customers/:code", requirePermission("customers.delete"), deleteCustomer);

module.exports = router;
