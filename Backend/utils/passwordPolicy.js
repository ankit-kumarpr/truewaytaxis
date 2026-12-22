/** Shared password strength rules for auth + staff create. */
const MIN_PASSWORD_LENGTH = 8;

const validatePasswordStrength = (raw) => {
    const password = String(raw || "");
    if (password.length < MIN_PASSWORD_LENGTH) {
        return {
            ok: false,
            message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
        };
    }
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
        return {
            ok: false,
            message: "Password must include at least one letter and one number",
        };
    }
    return { ok: true, message: "" };
};

module.exports = {
    MIN_PASSWORD_LENGTH,
    validatePasswordStrength,
};
