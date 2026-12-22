const PDFDocument = require("pdfkit");
const https = require("https");
const http = require("http");
const { formatInr } = require("./leadWorkflow");
const { pickOtherChargeItems } = require("./otherCharges");
const {
    formatTravelDate,
    formatTravelDateRange,
    resolveTravelEndDate,
} = require("./travelDates");

const fetchBuffer = (url, redirectsLeft = 3) =>
    new Promise((resolve) => {
        if (!url || !/^https?:\/\//i.test(String(url))) return resolve(null);
        const lib = String(url).startsWith("https") ? https : http;
        const req = lib.get(url, { timeout: 12000 }, (res) => {
            if (
                res.statusCode &&
                res.statusCode >= 300 &&
                res.statusCode < 400 &&
                res.headers.location &&
                redirectsLeft > 0
            ) {
                res.resume();
                return fetchBuffer(res.headers.location, redirectsLeft - 1).then(resolve);
            }
            if (res.statusCode && res.statusCode >= 400) {
                res.resume();
                return resolve(null);
            }
            const chunks = [];
            res.on("data", (c) => chunks.push(c));
            res.on("end", () => resolve(Buffer.concat(chunks)));
            res.on("error", () => resolve(null));
        });
        req.on("error", () => resolve(null));
        req.on("timeout", () => {
            req.destroy();
            resolve(null);
        });
    });

const stripHtml = (html) =>
    String(html || "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>/gi, "\n")
        .replace(/<\/li>/gi, "\n")
        .replace(/<li[^>]*>/gi, "• ")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

const formatAddress = (addr = {}) =>
    [addr.street, addr.locality, addr.city, addr.state, addr.pincode]
        .map((x) => String(x || "").trim())
        .filter(Boolean)
        .join(", ");

const fmtDate = (d) => {
    if (!d) return "—";
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return "—";
    const dd = String(dt.getDate()).padStart(2, "0");
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const yyyy = dt.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
};

const fmtDateTime = (d) => {
    if (!d) return "—";
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return "—";
    return `${fmtDate(dt)}, ${dt.toLocaleTimeString("en-IN", {
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
        hour12: true,
    })}`;
};

const NAVY = "#1e3a5f";
const LIGHT_BLUE = "#e8f0fe";
const BORDER = "#7ba3d4";
const RED = "#c62828";
const MUTED = "#546e7a";

const plain = (quotation) => {
    if (!quotation) return {};
    if (typeof quotation.toObject === "function") {
        return quotation.toObject({ depopulate: true, flattenMaps: true });
    }
    return { ...quotation };
};

/**
 * Build premium A4 quotation PDF buffer + company snapshot used.
 */
const buildQuotationPdf = async (quotation, company) => {
    const q = plain(quotation);
    const companySnapshot = {
        name: company?.name || "",
        phone: company?.phone || "",
        email: company?.email || "",
        website: company?.website || "",
        gstNumber: company?.gstNumber || "",
        registeredAddress: company?.registeredAddress
            ? {
                  street: company.registeredAddress.street || "",
                  locality: company.registeredAddress.locality || "",
                  city: company.registeredAddress.city || "",
                  state: company.registeredAddress.state || "",
                  pincode: company.registeredAddress.pincode || "",
              }
            : {},
        bankDetails: company?.bankDetails
            ? {
                  bankName: company.bankDetails.bankName || "",
                  ifscCode: company.bankDetails.ifscCode || "",
                  accountNumber: company.bankDetails.accountNumber || "",
                  accountHolder: company.bankDetails.accountHolder || "",
                  upiId: company.bankDetails.upiId || "",
              }
            : {},
        logoUrl: company?.logo?.url || "",
        qrCodeUrl: company?.qrCode?.url || "",
        termsAndConditions: company?.termsAndConditions || "",
        snappedAt: new Date().toISOString(),
    };

    const [logoBuf, qrBuf] = await Promise.all([
        fetchBuffer(companySnapshot.logoUrl),
        fetchBuffer(companySnapshot.qrCodeUrl),
    ]);

    const doc = new PDFDocument({
        size: "A4",
        margins: { top: 40, bottom: 55, left: 40, right: 40 },
        bufferPages: true,
        autoFirstPage: true,
        info: {
            Title: `Quotation ${q.uniqueId || q.code || ""}`,
            Author: companySnapshot.name || "Taxi CRM",
        },
    });

    const chunks = [];
    doc.on("data", (c) => chunks.push(c));

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const left = doc.page.margins.left;
    let y = doc.page.margins.top;

    const ensureSpace = (needed) => {
        const limit = doc.page.height - doc.page.margins.bottom - 8;
        if (y + needed > limit) {
            doc.addPage();
            y = doc.page.margins.top;
        }
    };

    const drawText = (text, x, atY, opts = {}) => {
        doc.text(String(text ?? ""), x, atY, {
            lineBreak: false,
            ...opts,
        });
    };

    // Header / logo
    if (logoBuf) {
        try {
            doc.image(logoBuf, left, y, { fit: [140, 50] });
        } catch {
            /* ignore bad image */
        }
    }

    const headerX = left + (logoBuf ? 155 : 0);
    const headerW = pageWidth - (logoBuf ? 155 : 0);
    doc.fontSize(15).fillColor(NAVY).font("Helvetica-Bold");
    drawText(companySnapshot.name || "Company", headerX, y, { width: headerW });
    y = Math.max(doc.y, y + 18);

    doc.fontSize(8).fillColor(MUTED).font("Helvetica");
    const addr = formatAddress(companySnapshot.registeredAddress);
    const contactLine = [
        companySnapshot.phone ? `Ph: ${companySnapshot.phone}` : "",
        companySnapshot.email || "",
        companySnapshot.website || "",
    ]
        .filter(Boolean)
        .join(" · ");
    const headerLines = [
        addr,
        companySnapshot.gstNumber ? `GSTIN: ${companySnapshot.gstNumber}` : "",
        contactLine,
    ].filter(Boolean);

    headerLines.forEach((line) => {
        ensureSpace(12);
        doc.text(line, headerX, y, { width: headerW, height: 12, ellipsis: true });
        y += 11;
    });

    y = Math.max(y, doc.page.margins.top + 58) + 8;
    doc
        .moveTo(left, y)
        .lineTo(left + pageWidth, y)
        .dash(3, { space: 2 })
        .strokeColor(BORDER)
        .stroke()
        .undash();

    y += 10;
    doc.fontSize(9).fillColor(NAVY).font("Helvetica");
    const metaLeft = fmtDateTime(q.quotationDate || q.createdAt || new Date());
    const metaRight = `Quotation No: ${q.uniqueId || q.code || "—"}`;
    drawText(metaLeft, left, y, { width: pageWidth / 2 });
    drawText(metaRight, left, y, { width: pageWidth, align: "right" });
    y += 18;

    const travelEnd = resolveTravelEndDate(q.travelDate, q.travelEndDate, q.totalDays);
    const isMultiDay = Boolean(travelEnd) && Number(q.totalDays || 1) > 1;
    const rows = [
        ["Client Name", `${q.customerName || ""} - ${q.customerPhone || ""}`],
        [
            "Travelling Date",
            isMultiDay
                ? formatTravelDate(q.travelDate)
                : formatTravelDateRange(q.travelDate, travelEnd),
        ],
        ...(isMultiDay ? [["End Date", formatTravelDate(travelEnd)]] : []),
        ["Pickup Time", q.pickupTime || "—"],
        ["Pickup Address", q.pickupAddress || "—"],
        ["Drop Address", q.dropAddress || "—"],
        [
            "Travel Schedule",
            q.travelSchedule || `${q.pickupAddress || ""} to ${q.dropAddress || ""}`,
        ],
        ["Travel Type", q.travelType || "—"],
        ["Total Days", String(q.totalDays || 1)],
        ["Vehicle Type", q.vehicleType || "—"],
        [
            "Fare",
            `Base: ${formatInr(q.baseFare)} | GST (${q.gstPercent}%): ${formatInr(
                q.gstAmount
            )} | Total: ${formatInr(q.grandTotal)}`,
        ],
    ];
    if (Number(q.discount) > 0) rows.push(["Discount", formatInr(q.discount)]);
    if (Number(q.tollCharges) > 0) rows.push(["Toll Charges", formatInr(q.tollCharges)]);
    if (Number(q.parkingCharges) > 0) {
        rows.push(["Parking Charges", formatInr(q.parkingCharges)]);
    }
    const otherItems = pickOtherChargeItems(q);
    if (otherItems.length) {
        otherItems.forEach((row) => {
            if (Number(row.amount) > 0) {
                rows.push([row.name || "Other Charges", formatInr(row.amount)]);
            }
        });
    } else if (Number(q.otherCharges) > 0) {
        rows.push(["Other Charges", formatInr(q.otherCharges)]);
    }
    const breakdownSum =
        (Number(q.tollCharges) || 0) +
        (Number(q.parkingCharges) || 0) +
        (Number(q.otherCharges) || 0);
    if (Number(q.additionalCharges) > 0 && breakdownSum <= 0) {
        rows.push(["Additional Charges", formatInr(q.additionalCharges)]);
    }
    rows.push([
        "Special Note",
        q.validityNotes || q.specialNotes || "Valid for 48 hours from quotation date.",
    ]);

    const rowH = 20;
    const labelW = 120;
    const tableH = rows.length * rowH + 6;
    ensureSpace(tableH + 10);
    doc.roundedRect(left, y, pageWidth, tableH, 4).fillAndStroke(LIGHT_BLUE, BORDER);

    let ry = y + 3;
    rows.forEach(([label, value]) => {
        doc.fontSize(8).fillColor(NAVY).font("Helvetica-Bold");
        drawText(label, left + 8, ry + 5, { width: labelW });
        doc.font("Helvetica").fillColor("#1a1a1a");
        doc.text(String(value || "—"), left + labelW + 8, ry + 5, {
            width: pageWidth - labelW - 20,
            height: rowH - 6,
            ellipsis: true,
            lineBreak: false,
        });
        ry += rowH;
    });
    y = y + tableH + 16;

    ensureSpace(140);
    doc.fontSize(11).fillColor(NAVY).font("Helvetica-Bold");
    drawText("Company Payment Details", left, y);
    doc
        .moveTo(left, y + 14)
        .lineTo(left + 170, y + 14)
        .strokeColor(NAVY)
        .stroke();
    y += 22;

    const bank = companySnapshot.bankDetails || {};
    const boxW = pageWidth * 0.58;
    const boxH = 88;
    doc.roundedRect(left, y, boxW, boxH, 4).fillAndStroke("#f5f5f5", "#dddddd");
    doc.fontSize(8).fillColor("#222222").font("Helvetica");
    const bankLines = [
        `Bank Name: ${bank.bankName || "—"}`,
        `Account Number: ${bank.accountNumber || "—"}`,
        `IFSC Code: ${bank.ifscCode || "—"}`,
        `Account Holder Name: ${bank.accountHolder || "—"}`,
    ];
    bankLines.forEach((line, i) => {
        drawText(line, left + 10, y + 10 + i * 17, { width: boxW - 20 });
    });

    const qrX = left + boxW + 18;
    if (qrBuf) {
        try {
            doc.image(qrBuf, qrX, y, { fit: [72, 72] });
        } catch {
            /* ignore */
        }
    }
    doc.fontSize(7).fillColor(MUTED);
    drawText(`UPI ID: ${bank.upiId || "—"}`, qrX, y + 76, { width: 110 });

    y += boxH + 12;
    ensureSpace(36);
    doc.fontSize(8).fillColor(RED).font("Helvetica-Bold");
    doc.text(
        "Make the payment immediately after ride completion via the link only, ignore if already paid. (* Don't pay any CASH to the driver *)",
        left,
        y,
        { width: pageWidth, height: 28 }
    );
    y = doc.y + 12;

    ensureSpace(40);
    doc.fontSize(11).fillColor(NAVY).font("Helvetica-Bold");
    drawText("Terms & Conditions (For Customer)", left, y);
    y += 16;

    const termsText = stripHtml(companySnapshot.termsAndConditions);
    let termLines = termsText
        ? termsText
              .split(/\n+/)
              .map((t) => t.replace(/^•\s*/, "").trim())
              .filter(Boolean)
        : [
              "Waiting charges of ₹200/hr after 30 mins free waiting.",
              "10% cancellation charge if cancelled within one hour of pickup.",
              "Luggage limits apply as per vehicle type.",
              "Payment is required immediately after ride completion.",
          ];
    // Prevent runaway pages from huge HTML terms
    termLines = termLines.slice(0, 40);

    doc.fontSize(8).fillColor(NAVY).font("Helvetica");
    termLines.forEach((line, i) => {
        ensureSpace(16);
        doc.text(`${i + 1}. ${line}`, left, y, {
            width: pageWidth,
            height: 28,
            ellipsis: true,
        });
        y = Math.max(doc.y + 3, y + 12);
    });

    // Footers after layout — never draw inside pageAdded (avoids infinite addPage loop)
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i += 1) {
        doc.switchToPage(range.start + i);
        const bottom = doc.page.height - 36;
        doc.fontSize(7).fillColor(MUTED).font("Helvetica");
        doc.text(
            `${companySnapshot.name || "Quotation"} · Page ${i + 1} of ${range.count}`,
            left,
            bottom,
            {
                width: pageWidth,
                align: "center",
                lineBreak: false,
            }
        );
    }

    doc.end();

    const buffer = await new Promise((resolve, reject) => {
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);
    });

    return { buffer, companySnapshot };
};

module.exports = {
    buildQuotationPdf,
    stripHtml,
    formatAddress,
};
