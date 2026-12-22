const {
    formatTravelDate,
    formatTravelDateRange,
    resolveTravelEndDate,
} = require("./travelDates");

const formatInrPlain = (n) =>
    `₹${Number(n || 0).toLocaleString("en-IN", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    })}`;

const fmtTravelDate = formatTravelDate;

/**
 * Professional customer-facing quotation messages (company-branded).
 */
const buildQuotationMessages = ({
    companyName = "our company",
    companyPhone = "",
    companyEmail = "",
    customerName = "Customer",
    quotationNo = "",
    travelDate,
    travelEndDate = null,
    pickupAddress = "",
    dropAddress = "",
    vehicleType = "",
    travelType = "",
    grandTotal = 0,
    pdfLink = "",
} = {}) => {
    const brand = String(companyName || "our company").trim() || "our company";
    const name = String(customerName || "Customer").trim() || "Customer";
    const qNo = String(quotationNo || "").trim() || "—";
    const amount = formatInrPlain(grandTotal);
    const resolvedEnd = resolveTravelEndDate(travelDate, travelEndDate);
    const dateLabel = formatTravelDateRange(travelDate, resolvedEnd);
    const endLabel =
        resolvedEnd && dateLabel.includes("–")
            ? formatTravelDate(resolvedEnd)
            : null;
    const route = [pickupAddress, dropAddress].filter(Boolean).join(" → ") || "—";
    const vehicle = String(vehicleType || "").trim() || "—";
    const trip = String(travelType || "").trim();
    const contactBits = [
        companyPhone ? `call us on ${companyPhone}` : "",
        companyEmail ? `email ${companyEmail}` : "",
    ].filter(Boolean);
    const contactLine = contactBits.length
        ? `For any assistance, please ${contactBits.join(" or ")}.`
        : "For any assistance, please reply to this message.";

    const whatsapp = [
        `Namaste ${name} ji,`,
        ``,
        `Greetings from *${brand}*.`,
        ``,
        `Thank you for your travel enquiry. Please find your quotation details below:`,
        ``,
        `• Quotation No: *${qNo}*`,
        `• Travel Date: ${dateLabel}`,
        endLabel ? `• End Date: ${endLabel}` : null,
        trip ? `• Travel Type: ${trip}` : null,
        `• Route: ${route}`,
        `• Vehicle: ${vehicle}`,
        `• Total Amount: *${amount}*`,
        ``,
        pdfLink
            ? `Your quotation PDF is ready here:\n${pdfLink}`
            : `Your quotation PDF is attached / will be shared separately.`,
        ``,
        contactLine,
        ``,
        `Warm regards,`,
        brand,
    ]
        .filter((l) => l !== null)
        .join("\n");

    const emailSubject = `Your Travel Quotation – ${qNo} | ${brand}`;

    const email = [
        `Dear ${name},`,
        ``,
        `Greetings from ${brand}.`,
        ``,
        `Thank you for choosing us for your travel requirement. Please find your quotation details below.`,
        ``,
        `Quotation No   : ${qNo}`,
        `Travel Date    : ${dateLabel}`,
        endLabel ? `End Date       : ${endLabel}` : null,
        trip ? `Travel Type    : ${trip}` : null,
        `Route          : ${route}`,
        `Vehicle        : ${vehicle}`,
        `Total Amount   : ${amount}`,
        ``,
        pdfLink
            ? `You can also download your quotation PDF from the link below:\n${pdfLink}`
            : `Please find the quotation PDF attached with this email.`,
        ``,
        `This quotation is valid as mentioned in the PDF. Kindly confirm at the earliest so we can reserve your vehicle.`,
        ``,
        contactLine,
        ``,
        `Warm regards,`,
        brand,
        companyPhone ? `Phone: ${companyPhone}` : null,
        companyEmail ? `Email: ${companyEmail}` : null,
    ]
        .filter((l) => l !== null)
        .join("\n");

    const sms = pdfLink
        ? `${brand}: Hi ${name}, quotation ${qNo} for ${dateLabel} is ready. Total ${amount}. View PDF: ${pdfLink}`
        : `${brand}: Hi ${name}, quotation ${qNo} for ${dateLabel} is ready. Total ${amount}. Please check your email/WhatsApp for the PDF.`;

    return {
        whatsapp,
        emailSubject,
        email,
        sms,
    };
};

module.exports = {
    buildQuotationMessages,
    formatInrPlain,
    fmtTravelDate,
};
