const { formatInr } = require("./leadWorkflow");
const { formatTravelDateRange } = require("./travelDates");

const buildBookingConfirmMessages = ({
    companyName = "",
    companyPhone = "",
    companyEmail = "",
    customerName = "",
    bookingNo = "",
    travelDate = null,
    travelEndDate = null,
    pickupAddress = "",
    dropAddress = "",
    vehicleType = "",
    totalAmount = 0,
    totalReceived = 0,
    totalPending = 0,
    paymentStatus = "",
    payments = [],
} = {}) => {
    const brand = String(companyName || "Taxi CRM").trim();
    const name = String(customerName || "Customer").trim();
    const booking = String(bookingNo || "—").trim();
    const paid = formatInr(totalReceived);
    const total = formatInr(totalAmount);
    const pending = formatInr(totalPending);
    const status = String(paymentStatus || "UNPAID").replace(/_/g, " ");
    const travelLabel = formatTravelDateRange(travelDate, travelEndDate);

    const paymentLines =
        Array.isArray(payments) && payments.length
            ? payments
                  .map(
                      (p, i) =>
                          `${i + 1}. ${formatInr(p.amount)} via ${p.paymentMethod || "—"}${
                              p.transactionReference ? ` (Ref: ${p.transactionReference})` : ""
                          } — ${p.paidTo || ""}`
                  )
                  .join("\n")
            : `Received so far: ${paid}`;

    const emailSubject = `Booking confirmed — ${booking} | ${brand}`;

    const email = [
        `Dear ${name},`,
        ``,
        `Your booking with ${brand} is confirmed.`,
        ``,
        `Booking ID     : ${booking}`,
        `Travel date    : ${travelLabel}`,
        `Pickup         : ${pickupAddress || "—"}`,
        `Drop           : ${dropAddress || "—"}`,
        `Vehicle type   : ${vehicleType || "—"}`,
        ``,
        `Payment summary`,
        `Total amount   : ${total}`,
        `Amount paid    : ${paid}`,
        `Pending        : ${pending}`,
        `Status         : ${status}`,
        ``,
        `Payment details:`,
        paymentLines,
        ``,
        `We will share your driver and vehicle details once assigned.`,
        ``,
        companyPhone || companyEmail
            ? `Contact: ${[companyPhone, companyEmail].filter(Boolean).join(" · ")}`
            : "",
        ``,
        `Thank you,`,
        brand,
    ]
        .filter((line) => line !== undefined)
        .join("\n");

    return { emailSubject, email };
};

const buildAssignmentMessages = ({
    companyName = "",
    companyPhone = "",
    companyEmail = "",
    customerName = "",
    bookingNo = "",
    travelDate = null,
    travelEndDate = null,
    pickupAddress = "",
    pickupTime = "",
    dropAddress = "",
    driverName = "",
    driverPhone = "",
    vehicleNumber = "",
    vehicleType = "",
    vendorName = "",
} = {}) => {
    const brand = String(companyName || "Taxi CRM").trim();
    const name = String(customerName || "Customer").trim();
    const booking = String(bookingNo || "—").trim();
    const driver = String(driverName || "—").trim();
    const dPhone = String(driverPhone || "—").trim();
    const vehNo = String(vehicleNumber || "—").trim();
    const vType = String(vehicleType || "—").trim();
    const vendor = String(vendorName || "").trim();
    const travelLabel = formatTravelDateRange(travelDate, travelEndDate);

    const emailSubject = `Your trip assignment — ${booking} | ${brand}`;

    const email = [
        `Dear ${name},`,
        ``,
        `Your driver and vehicle have been assigned for booking ${booking}.`,
        ``,
        `Travel date    : ${travelLabel}${pickupTime ? ` · ${pickupTime}` : ""}`,
        `Pickup         : ${pickupAddress || "—"}`,
        `Drop           : ${dropAddress || "—"}`,
        ``,
        `Driver         : ${driver}`,
        `Driver mobile  : ${dPhone}`,
        `Vehicle number : ${vehNo}`,
        `Vehicle type   : ${vType}`,
        vendor ? `Vendor         : ${vendor}` : null,
        ``,
        companyPhone || companyEmail
            ? `Need help? ${[companyPhone, companyEmail].filter(Boolean).join(" · ")}`
            : "",
        ``,
        `Have a safe journey,`,
        brand,
    ]
        .filter((line) => line != null && line !== undefined)
        .join("\n");

    const whatsapp = [
        `Hi ${name}, your trip is assigned ✅`,
        ``,
        `Booking: ${booking}`,
        `Driver: ${driver} (${dPhone})`,
        `Vehicle: ${vehNo}${vType && vType !== "—" ? ` · ${vType}` : ""}`,
        `Pickup: ${pickupAddress || "—"}`,
        `Date: ${travelLabel}${pickupTime ? ` ${pickupTime}` : ""}`,
        ``,
        `— ${brand}`,
    ].join("\n");

    const sms = `Booking ${booking}: Driver ${driver} ${dPhone}, Vehicle ${vehNo}. Travel ${travelLabel}. - ${brand}`.slice(
        0,
        160
    );

    return { emailSubject, email, whatsapp, sms };
};

const buildInvoiceMessages = ({
    companyName = "",
    companyPhone = "",
    companyEmail = "",
    customerName = "",
    invoiceNo = "",
    bookingNo = "",
    travelDate = null,
    travelEndDate = null,
    pickupAddress = "",
    dropAddress = "",
    grandTotal = 0,
    amountPaid = 0,
    amountDue = 0,
    vehicleNumber = "",
    driverName = "",
} = {}) => {
    const brand = String(companyName || "Taxi CRM").trim();
    const name = String(customerName || "Customer").trim();
    const inv = String(invoiceNo || "—").trim();
    const bkg = String(bookingNo || "—").trim();
    const travelLabel = formatTravelDateRange(travelDate, travelEndDate);

    const emailSubject = `Invoice ${inv} — ${brand}`;
    const email = [
        `Dear ${name},`,
        ``,
        `Please find your trip invoice details below.`,
        ``,
        `Invoice No     : ${inv}`,
        `Booking ID     : ${bkg}`,
        `Travel date    : ${travelLabel}`,
        `Pickup         : ${pickupAddress || "—"}`,
        `Drop           : ${dropAddress || "—"}`,
        driverName ? `Driver         : ${driverName}` : null,
        vehicleNumber ? `Vehicle        : ${vehicleNumber}` : null,
        ``,
        `Grand total    : ${formatInr(grandTotal)}`,
        `Amount paid    : ${formatInr(amountPaid)}`,
        `Amount due     : ${formatInr(amountDue)}`,
        ``,
        companyPhone || companyEmail
            ? `Contact: ${[companyPhone, companyEmail].filter(Boolean).join(" · ")}`
            : "",
        ``,
        `Thank you,`,
        brand,
    ]
        .filter((line) => line != null)
        .join("\n");

    const whatsapp = [
        `Hi ${name}, here is your invoice ✅`,
        `Invoice: ${inv}`,
        `Booking: ${bkg}`,
        `Travel: ${travelLabel}`,
        `Total: ${formatInr(grandTotal)} · Paid: ${formatInr(amountPaid)}`,
        amountDue > 0.001 ? `Due: ${formatInr(amountDue)}` : `Fully paid`,
        `— ${brand}`,
    ].join("\n");

    const sms = `Invoice ${inv}: Travel ${travelLabel}. Total ${formatInr(grandTotal)}, Paid ${formatInr(amountPaid)}. Booking ${bkg}. - ${brand}`.slice(
        0,
        160
    );

    return { emailSubject, email, whatsapp, sms };
};

module.exports = {
    buildBookingConfirmMessages,
    buildAssignmentMessages,
    buildInvoiceMessages,
};
