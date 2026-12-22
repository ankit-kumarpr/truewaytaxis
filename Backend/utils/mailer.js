const nodemailer = require("nodemailer");
const ApiSettings = require("../models/ApiSettings");
const { decryptSecret } = require("./secretCrypto");

const getSmtpConfig = async () => {
    const host = process.env.SMTP_HOST || "";
    const port = Number(process.env.SMTP_PORT || 587);
    const user = process.env.SMTP_USER || process.env.MAIL_FROM || "";
    const pass = process.env.SMTP_PASS || "";
    const from = process.env.SMTP_FROM || user || "";

    if (host && user && pass) {
        return {
            configured: true,
            host,
            port,
            secure: port === 465,
            user,
            pass,
            from: from || user,
        };
    }

    try {
        const doc = await ApiSettings.findOne({ key: "default" }).lean();
        const senderEmail = doc?.email?.senderEmail || "";
        const enc = doc?.email?.senderPasswordEnc || "";
        const appPass = enc ? decryptSecret(enc) : "";
        if (senderEmail && appPass) {
            return {
                configured: true,
                host: process.env.SMTP_HOST || "smtp.gmail.com",
                port: Number(process.env.SMTP_PORT || 587),
                secure: false,
                user: senderEmail,
                pass: appPass,
                from: senderEmail,
            };
        }
    } catch {
        /* ignore */
    }

    return { configured: false };
};

const sendMailWithAttachment = async ({
    to,
    subject,
    text,
    html,
    attachments = [],
}) => {
    const cfg = await getSmtpConfig();
    if (!cfg.configured) {
        const err = new Error(
            "Email is not configured. Set SMTP credentials in API Keys / environment."
        );
        err.code = "EMAIL_NOT_CONFIGURED";
        throw err;
    }

    const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: { user: cfg.user, pass: cfg.pass },
    });

    const info = await transporter.sendMail({
        from: cfg.from,
        to,
        subject,
        text,
        html: html || undefined,
        attachments,
    });

    return {
        messageId: info.messageId || "",
        response: info.response || "",
    };
};

module.exports = {
    getSmtpConfig,
    sendMailWithAttachment,
};
