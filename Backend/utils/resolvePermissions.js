const Designation = require("../models/Designation");
const cache = require("../db/cache");
const {
    ALL_PERMISSION_KEYS,
    sanitizePermissionList,
} = require("../constants/permissions");

/**
 * Option C: designation template + per-user grant/deny.
 * Super-admin only when isSuperAdmin === true (explicit). Never auto-promote.
 */
const resolvePermissionsForUser = async (user) => {
    if (!user) {
        return { permissions: [], isSuperAdmin: false, designationId: null };
    }

    const grant = sanitizePermissionList(user.permissionOverrides?.grant || []);
    const deny = sanitizePermissionList(user.permissionOverrides?.deny || []);
    const hasDesignation = Boolean(user.designation);

    // Super only when explicitly true. Legacy null (old owner docs) kept as super
    // so existing owners are not locked out — never promote from "no designation".
    // Staff create always sets isSuperAdmin: false.
    if (user.isSuperAdmin === true || user.isSuperAdmin == null) {
        let allKeys = [...ALL_PERMISSION_KEYS];
        try {
            const Permission = require("../models/Permission");
            const dbKeys = await cache.wrap("perm:active-keys", 60000, () =>
                Permission.find({ status: "ACTIVE" }).distinct("key")
            );
            if (dbKeys?.length) {
                allKeys = [...new Set([...allKeys, ...dbKeys])];
            }
        } catch {
            // constants only
        }
        return {
            permissions: allKeys,
            isSuperAdmin: true,
            designationId: user.designation?._id || user.designation || null,
            base: [],
            grant: [],
            deny: [],
        };
    }

    let base = [];
    if (hasDesignation) {
        const desig =
            user.designation?.permissions != null
                ? user.designation
                : await Designation.findById(user.designation).select("permissions name").lean();
        base = sanitizePermissionList(desig?.permissions || []);
    }

    const set = new Set([...base, ...grant]);
    for (const d of deny) set.delete(d);

    return {
        permissions: [...set],
        isSuperAdmin: false,
        designationId: user.designation?._id || user.designation || null,
        base,
        grant,
        deny,
    };
};

const userHasPermission = (permissions, required) => {
    const have = new Set(permissions || []);
    const need = (Array.isArray(required) ? required : [required]).filter(Boolean);
    if (!need.length) return true;
    return need.some((k) => have.has(k));
};

const userHasAllPermissions = (permissions, required) => {
    const have = new Set(permissions || []);
    const need = (Array.isArray(required) ? required : [required]).filter(Boolean);
    if (!need.length) return true;
    return need.every((k) => have.has(k));
};

module.exports = {
    resolvePermissionsForUser,
    userHasPermission,
    userHasAllPermissions,
};
