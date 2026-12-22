const jwt = require("jsonwebtoken");

/**
 * @param {string} id - User record id
 * @param {"ADMIN"} [role]
 * @param {number} [tokenVersion]
 */
const generateAccessToken = (id, role = "ADMIN", tokenVersion = 0) => {
    return jwt.sign(
        { id, role, tv: Number(tokenVersion) || 0 },
        process.env.JWT_ACCESS_SECRET,
        {
            expiresIn: process.env.ACCESS_TOKEN_EXPIRY || "15m",
        }
    );
};

const generateRefreshToken = (id, role = "ADMIN", tokenVersion = 0) => {
    return jwt.sign(
        { id, role, tv: Number(tokenVersion) || 0 },
        process.env.JWT_REFRESH_SECRET,
        {
            expiresIn: process.env.REFRESH_TOKEN_EXPIRY || "7d",
        }
    );
};

const verifyAccessToken = (token) => {
    return jwt.verify(token, process.env.JWT_ACCESS_SECRET);
};

const verifyRefreshToken = (token) => {
    return jwt.verify(token, process.env.JWT_REFRESH_SECRET);
};

module.exports = {
    generateAccessToken,
    generateRefreshToken,
    verifyAccessToken,
    verifyRefreshToken,
};
