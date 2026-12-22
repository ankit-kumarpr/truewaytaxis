const crypto = require("crypto");
const User = require("../models/User");
const { generateAccessToken, generateRefreshToken, verifyRefreshToken } = require("../utils/tokenUtils");
const { resolvePermissionsForUser } = require("../utils/resolvePermissions");
const { validatePasswordStrength } = require("../utils/passwordPolicy");
const { hashToken, matchesStoredRefreshToken } = require("../utils/tokenHash");

const timingSafeCompare = (a, b) => {
    try {
        return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
    } catch {
        return false;
    }
};

const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;

/** Temporary: auth via Bearer tokens in JSON (no httpOnly cookies). Revisit for production hardening. */

const buildAdminPayload = async (userDoc) => {
    const user = await User.findById(userDoc._id)
        .select("-password -refreshToken")
        .populate("designation", "name permissions")
        .populate("department", "name");
    if (!user) {
        return {
            id: userDoc._id,
            userType: "ADMIN",
            name: userDoc.name,
            email: userDoc.email,
            permissions: [],
            isSuperAdmin: false,
        };
    }
    const resolved = await resolvePermissionsForUser(user);
    return {
        id: user._id,
        _id: user._id,
        userType: "ADMIN",
        name: user.name,
        email: user.email,
        phone: user.phone,
        status: user.status,
        address: user.address || null,
        department: user.department || null,
        designation: user.designation || null,
        isSuperAdmin: resolved.isSuperAdmin,
        permissions: resolved.permissions,
        permissionOverrides: user.permissionOverrides || { grant: [], deny: [] },
        createdAt: user.createdAt,
    };
};

const registerAdmin = async (req, res, next) => {
    try {
        const { admin_secret, name, email, phone, password, address } = req.body;

        if (!process.env.ADMIN_CREATION_SECRET) {
            return res.status(500).json({ success: false, message: "Admin creation is not configured" });
        }

        if (!admin_secret || !timingSafeCompare(admin_secret, process.env.ADMIN_CREATION_SECRET)) {
            return res.status(403).json({ success: false, message: "Invalid admin creation secret" });
        }

        const strength = validatePasswordStrength(password);
        if (!strength.ok) {
            return res.status(400).json({ success: false, message: strength.message });
        }

        const existingUser = await User.findOne({ $or: [{ email }, { phone }] });
        if (existingUser) {
            return res.status(409).json({ success: false, message: "User with email or phone already exists" });
        }

        const newAdmin = await User.create({
            name,
            email,
            phone,
            password,
            address,
            userType: "ADMIN",
            isSuperAdmin: true,
        });

        res.status(201).json({
            success: true,
            message: "Admin created successfully",
            data: { id: newAdmin._id, name: newAdmin.name, email: newAdmin.email },
        });
    } catch (error) {
        next(error);
    }
};

const login = async (req, res, next) => {
    try {
        const { email, password } = req.body;
        const normalizedEmail = String(email || "").trim().toLowerCase();

        const admin = await User.findOne({ email: normalizedEmail }).select("+password +refreshToken");
        if (!admin) {
            return res.status(401).json({ success: false, message: "Invalid email or password" });
        }

        if (admin.loginLockUntil && admin.loginLockUntil.getTime() > Date.now()) {
            const mins = Math.ceil((admin.loginLockUntil.getTime() - Date.now()) / 60000);
            return res.status(423).json({
                success: false,
                message: `Account locked after too many failed logins. Try again in ~${mins} min.`,
                code: "ACCOUNT_LOCKED",
            });
        }

        if (admin.status === "BLOCKED") {
            return res.status(403).json({ success: false, message: "Account is blocked. Contact support." });
        }
        if (admin.status === "INACTIVE") {
            return res.status(403).json({ success: false, message: "Account is not active. Contact support." });
        }

        const isMatch = await admin.matchPassword(password);
        if (!isMatch) {
            admin.loginFailedAttempts = (Number(admin.loginFailedAttempts) || 0) + 1;
            if (admin.loginFailedAttempts >= MAX_LOGIN_ATTEMPTS) {
                admin.loginLockUntil = new Date(Date.now() + LOGIN_LOCK_MS);
                admin.loginFailedAttempts = 0;
            }
            await admin.save();
            return res.status(401).json({ success: false, message: "Invalid email or password" });
        }

        const tv = Number(admin.tokenVersion) || 0;
        const accessToken = generateAccessToken(admin._id, "ADMIN", tv);
        const refresh = generateRefreshToken(admin._id, "ADMIN", tv);
        admin.refreshToken = hashToken(refresh);
        admin.loginFailedAttempts = 0;
        admin.loginLockUntil = null;
        await admin.save();

        return res.status(200).json({
            success: true,
            message: "Login successful",
            data: {
                user: await buildAdminPayload(admin),
                accessToken,
                refreshToken: refresh,
            },
        });
    } catch (error) {
        next(error);
    }
};

const refreshToken = async (req, res, next) => {
    try {
        const token =
            String(req.body?.refreshToken || "").trim() ||
            String(req.headers["x-refresh-token"] || "").trim() ||
            "";
        if (!token) {
            return res.status(401).json({ success: false, message: "No refresh token provided" });
        }

        let decoded;
        try {
            decoded = verifyRefreshToken(token);
        } catch (err) {
            if (err.name === "TokenExpiredError") {
                return res.status(401).json({
                    success: false,
                    message: "Refresh token expired — please login again",
                    code: "REFRESH_TOKEN_EXPIRED",
                });
            }
            return res.status(401).json({ success: false, message: "Invalid refresh token" });
        }

        const account = await User.findById(decoded.id).select("+refreshToken");

        if (!account || !matchesStoredRefreshToken(token, account.refreshToken)) {
            if (account) {
                account.refreshToken = null;
                await account.save();
            }
            return res.status(401).json({
                success: false,
                message: "Invalid refresh token — please login again",
                code: "TOKEN_REUSE_DETECTED",
            });
        }

        const refreshTv = Number(decoded.tv || 0);
        const userTv = Number(account.tokenVersion || 0);
        if (refreshTv !== userTv) {
            account.refreshToken = null;
            await account.save();
            return res.status(401).json({
                success: false,
                message: "Session revoked — please login again",
                code: "SESSION_REVOKED",
            });
        }

        if (account.status === "BLOCKED" || account.status === "INACTIVE") {
            account.refreshToken = null;
            await account.save();
            return res.status(403).json({
                success: false,
                message: "Account is not allowed to refresh token",
            });
        }

        const newAccessToken = generateAccessToken(account._id, "ADMIN", userTv);
        const newRefreshToken = generateRefreshToken(account._id, "ADMIN", userTv);

        account.refreshToken = hashToken(newRefreshToken);
        await account.save();

        res.status(200).json({
            success: true,
            message: "Token refreshed",
            data: {
                accessToken: newAccessToken,
                refreshToken: newRefreshToken,
            },
        });
    } catch (error) {
        next(error);
    }
};

const logout = async (req, res, next) => {
    try {
        await User.findByIdAndUpdate(req.user._id, {
            refreshToken: null,
            $inc: { tokenVersion: 1 },
        });

        res.status(200).json({ success: true, message: "Logged out successfully" });
    } catch (error) {
        next(error);
    }
};

const getMe = async (req, res, next) => {
    try {
        const user = await User.findById(req.user._id)
            .select("-password -refreshToken")
            .populate("designation", "name permissions")
            .populate("department", "name");
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        res.status(200).json({ success: true, data: await buildAdminPayload(user) });
    } catch (error) {
        next(error);
    }
};

const applyPasswordChange = async (doc, currentPassword, newPassword) => {
    if (!newPassword) return null;
    const next = String(newPassword).trim();
    const strength = validatePasswordStrength(next);
    if (!strength.ok) {
        return { status: 400, message: strength.message };
    }
    if (!currentPassword) {
        return { status: 400, message: "Current password is required to set a new password" };
    }
    const ok = await doc.matchPassword(String(currentPassword));
    if (!ok) {
        return { status: 400, message: "Current password is incorrect" };
    }
    doc.password = next;
    // Kill all sessions — force re-login with new password
    doc.refreshToken = null;
    doc.tokenVersion = (Number(doc.tokenVersion) || 0) + 1;
    return null;
};

const updateMyProfile = async (req, res, next) => {
    try {
        const body = req.body || {};
        const currentPassword = body.currentPassword;
        const newPassword = body.newPassword;

        const user = await User.findById(req.user._id).select("+password +refreshToken");
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        if (body.name !== undefined) {
            const name = String(body.name || "").trim();
            if (!name) {
                return res.status(400).json({ success: false, message: "Name is required" });
            }
            user.name = name;
        }
        if (body.phone !== undefined) {
            const phone = String(body.phone || "").trim();
            if (!phone) {
                return res.status(400).json({ success: false, message: "Phone is required" });
            }
            const taken = await User.findOne({ phone, _id: { $ne: user._id } });
            if (taken) {
                return res.status(409).json({ success: false, message: "Phone already in use" });
            }
            user.phone = phone;
        }
        if (body.email !== undefined) {
            const email = String(body.email || "").toLowerCase().trim();
            if (!email) {
                return res.status(400).json({ success: false, message: "Email is required" });
            }
            const taken = await User.findOne({ email, _id: { $ne: user._id } });
            if (taken) {
                return res.status(409).json({ success: false, message: "Email already in use" });
            }
            user.email = email;
        }
        if (body.address && typeof body.address === "object") {
            const a = body.address;
            user.address = {
                city: String(a.city || user.address?.city || "").trim(),
                state: String(a.state || user.address?.state || "").trim(),
                pincode: String(a.pincode || user.address?.pincode || "").trim(),
                locality: String(a.locality || user.address?.locality || "").trim(),
                street: String(a.street || user.address?.street || "").trim(),
                landmark: String(a.landmark || user.address?.landmark || "").trim(),
            };
            if (!user.address.city || !user.address.state || !user.address.pincode || !user.address.locality || !user.address.street) {
                return res.status(400).json({
                    success: false,
                    message: "Address city, state, pincode, locality and street are required",
                });
            }
        }

        const pwdErr = await applyPasswordChange(user, currentPassword, newPassword);
        if (pwdErr) {
            return res.status(pwdErr.status).json({ success: false, message: pwdErr.message });
        }

        await user.save();
        return res.status(200).json({
            success: true,
            message: newPassword
                ? "Profile updated — please login again with your new password"
                : "Profile updated",
            data: await buildAdminPayload(user),
            ...(newPassword ? { reauthRequired: true } : {}),
        });
    } catch (error) {
        next(error);
    }
};

module.exports = { registerAdmin, login, refreshToken, logout, getMe, updateMyProfile };
