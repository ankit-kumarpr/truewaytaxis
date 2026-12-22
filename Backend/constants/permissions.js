/**
 * Micro-task permission catalog.
 * Keys are stable API/UI identifiers. Groups drive the admin checkbox UI.
 */
const PERMISSION_GROUPS = [
    {
        key: "dashboard",
        label: "Dashboard",
        permissions: [
            { key: "dashboard.view", label: "View main dashboard" },
        ],
    },
    {
        key: "leads",
        label: "Leads",
        permissions: [
            { key: "leads.view", label: "View leads" },
            { key: "leads.create", label: "Create lead" },
            { key: "leads.edit", label: "Edit lead" },
            { key: "leads.delete", label: "Delete lead" },
            { key: "leads.convert", label: "Convert lead to customer" },
            { key: "leads.status", label: "Change lead status" },
            { key: "leads.followups", label: "Manage lead follow-ups" },
            { key: "leads.quotations", label: "Create / edit quotations" },
            { key: "leads.quotations_send", label: "Send quotations" },
            { key: "leads.quotations_delete", label: "Delete quotations" },
            { key: "leads.payments", label: "Record lead / booking payments" },
            { key: "leads.bookings_confirm", label: "Confirm booking" },
            { key: "leads.bookings_complete", label: "Complete booking / trip" },
            { key: "leads.bookings_cancel", label: "Cancel booking" },
            { key: "leads.feedback", label: "Submit and manage lead feedback" },
            { key: "feedback_types.view", label: "View feedback types" },
            { key: "feedback_types.create", label: "Create feedback type" },
            { key: "feedback_types.edit", label: "Edit feedback type" },
            { key: "feedback_types.status", label: "Change feedback type status" },
            { key: "feedback_types.delete", label: "Delete feedback type" },
        ],
    },
    {
        key: "customers",
        label: "Customers",
        permissions: [
            { key: "customers.view", label: "View customers" },
            { key: "customers.create", label: "Create customer" },
            { key: "customers.edit", label: "Edit customer" },
            { key: "customers.status", label: "Change customer status" },
            { key: "customers.delete", label: "Delete customer" },
        ],
    },
    {
        key: "vendors",
        label: "Vendors",
        permissions: [
            { key: "vendors.view", label: "View vendors" },
            { key: "vendors.create", label: "Register vendor" },
            { key: "vendors.edit", label: "Edit vendor" },
            { key: "vendors.verify", label: "Verify / activate vendor" },
            { key: "vendors.status", label: "Change vendor status" },
            { key: "vendors.delete", label: "Delete vendor" },
            { key: "vendor_types.view", label: "View vendor types" },
            { key: "vendor_types.create", label: "Create vendor type" },
            { key: "vendor_types.edit", label: "Edit vendor type" },
            { key: "vendor_types.status", label: "Change vendor type status" },
            { key: "vendor_types.delete", label: "Delete vendor type" },
        ],
    },
    {
        key: "drivers",
        label: "Drivers",
        permissions: [
            { key: "drivers.view", label: "View drivers" },
            { key: "drivers.create", label: "Create driver" },
            { key: "drivers.edit", label: "Edit driver" },
            { key: "drivers.status", label: "Change driver status" },
            { key: "drivers.verify", label: "Verify / reject driver" },
            { key: "drivers.convert", label: "Convert driver to vendor" },
            { key: "drivers.delete", label: "Delete driver" },
        ],
    },
    {
        key: "fleet",
        label: "Vehicles & trips",
        permissions: [
            { key: "vehicles.view", label: "View vehicles" },
            { key: "vehicles.create", label: "Create vehicle" },
            { key: "vehicles.edit", label: "Edit vehicle" },
            { key: "vehicles.status", label: "Change vehicle status" },
            { key: "vehicles.delete", label: "Delete vehicle" },
            { key: "car_categories.view", label: "View car categories" },
            { key: "car_categories.create", label: "Create car category" },
            { key: "car_categories.edit", label: "Edit car category" },
            { key: "car_categories.status", label: "Change car category status" },
            { key: "car_categories.delete", label: "Delete car category" },
            { key: "trip_types.view", label: "View trip types" },
            { key: "trip_types.create", label: "Create trip type" },
            { key: "trip_types.edit", label: "Edit trip type" },
            { key: "trip_types.status", label: "Change trip type status" },
            { key: "trip_types.delete", label: "Delete trip type" },
            { key: "zones.view", label: "View zones" },
            { key: "zones.create", label: "Create zone" },
            { key: "zones.edit", label: "Edit zone" },
            { key: "zones.status", label: "Change zone status" },
            { key: "zones.delete", label: "Delete zone" },
        ],
    },
    {
        key: "billing",
        label: "Billing",
        permissions: [
            { key: "invoices.view", label: "View invoices" },
            { key: "invoices.create", label: "Create invoices" },
        ],
    },
    {
        key: "accounts",
        label: "Accounts",
        permissions: [
            { key: "accounts.view", label: "View accounts payment details" },
            { key: "accounts.export", label: "Export accounts PDF / Excel" },
        ],
    },
    {
        key: "org",
        label: "Organization",
        permissions: [
            { key: "departments.view", label: "View departments" },
            { key: "departments.create", label: "Create department" },
            { key: "departments.edit", label: "Edit department" },
            { key: "departments.status", label: "Change department status" },
            { key: "departments.delete", label: "Delete department" },
            { key: "designations.view", label: "View designations" },
            { key: "designations.create", label: "Create designation" },
            { key: "designations.edit", label: "Edit designation" },
            { key: "designations.status", label: "Change designation status" },
            { key: "designations.delete", label: "Delete designation" },
            { key: "designations.permissions", label: "Set designation permissions" },
            { key: "staff.view", label: "View employees" },
            { key: "staff.create", label: "Create employee" },
            { key: "staff.edit", label: "Edit employee" },
            { key: "staff.delete", label: "Delete employee" },
            { key: "staff.permissions", label: "Assign employee permissions" },
            { key: "staff.status", label: "Change employee status" },
            { key: "permissions.manage", label: "Manage permission catalog" },
            { key: "company.view", label: "View company profile" },
            { key: "company.edit", label: "Create / update company profile" },
            { key: "api_keys.view", label: "View API keys / integrations" },
            { key: "api_keys.edit", label: "Update API keys / integrations" },
        ],
    },
];

const ALL_PERMISSION_KEYS = PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key));

const PERMISSION_SET = new Set(ALL_PERMISSION_KEYS);

const isValidPermission = (key) => PERMISSION_SET.has(String(key || ""));

const KEY_SHAPE = /^[a-z0-9]+(\.[a-z0-9_]+)+$/;

const sanitizePermissionList = (list) => {
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    for (const raw of list) {
        const key = String(raw || "").trim().toLowerCase();
        if (!key || seen.has(key)) continue;
        if (!PERMISSION_SET.has(key) && !KEY_SHAPE.test(key)) continue;
        seen.add(key);
        out.push(key);
    }
    return out;
};

module.exports = {
    PERMISSION_GROUPS,
    ALL_PERMISSION_KEYS,
    PERMISSION_SET,
    isValidPermission,
    sanitizePermissionList,
};
