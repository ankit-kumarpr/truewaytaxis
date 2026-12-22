const PDFDocument = require("pdfkit");
const https = require("https");
const http = require("http");
const { formatInr } = require("./leadWorkflow");
const { pickOtherChargeItems } = require("./otherCharges");
const { formatAddress } = require("./quotationPdf");
const { formatTravelDateRange } = require("./travelDates");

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

const fmtDate = (d) => {
    if (!d) return "—";
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return "—";
    const dd = String(dt.getDate()).padStart(2, "0");
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const yyyy = dt.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
};

const ones = [
    "",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
];
const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

const twoDigits = (n) => {
    if (n < 20) return ones[n];
    const t = Math.floor(n / 10);
    const o = n % 10;
    return `${tens[t]}${o ? ` ${ones[o]}` : ""}`.trim();
};

const amountInWordsInr = (amount) => {
    let n = Math.round(Number(amount) || 0);
    if (n === 0) return "Zero Rupees Only";
    if (n > 999999999) return `${formatInr(amount)} Only`;

    const crore = Math.floor(n / 10000000);
    n %= 10000000;
    const lakh = Math.floor(n / 100000);
    n %= 100000;
    const thousand = Math.floor(n / 1000);
    n %= 1000;
    const hundred = Math.floor(n / 100);
    const rest = n % 100;

    const parts = [];
    if (crore) parts.push(`${twoDigits(crore)} Crore`);
    if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
    if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
    if (hundred) parts.push(`${ones[hundred]} Hundred`);
    if (rest) parts.push(twoDigits(rest));
    return `${parts.join(" ")} Rupees Only`;
};

const NAVY = "#1e3a5f";
const BLUE = "#1565c0";
const LIGHT_BLUE = "#e3f2fd";
const HEADER_BLUE = "#bbdefb";
const BORDER = "#90caf9";
const GREY_BOX = "#eceff1";
const RED = "#c62828";
const GREEN = "#2e7d32";
const MUTED = "#546e7a";
const ROW_ALT = "#fafafa";

const plain = (doc) => {
    if (!doc) return {};
    if (typeof doc.toObject === "function") {
        return doc.toObject({ depopulate: false, flattenMaps: true });
    }
    return { ...doc };
};

const money = (n) => {
    if (n == null || n === "") return "—";
    if (typeof n === "string" && /inclusive/i.test(n)) return n;
    const num = Number(n);
    if (!Number.isFinite(num)) return String(n);
    return num.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
};

/**
 * Trueway-style A4 tax invoice PDF.
 */
const buildInvoicePdf = async (invoice, company = {}) => {
    const inv = plain(invoice);
    const addr = formatAddress(company?.registeredAddress || {});
    const bank = company?.bankDetails || {};
    const logoUrl = company?.logo?.url || "";
    const qrUrl = company?.qrCode?.url || "";

    const [logoBuf, qrBuf] = await Promise.all([
        fetchBuffer(logoUrl),
        fetchBuffer(qrUrl),
    ]);

    const numOrZero = (v) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
    };
    /** Prefer first positive amount (0 means "missing" for fare fields) */
    const firstPositive = (...vals) => {
        for (const v of vals) {
            const n = numOrZero(v);
            if (n > 0) return n;
        }
        return 0;
    };

    const lineSum = Array.isArray(inv.lineItems)
        ? inv.lineItems.reduce((s, i) => s + numOrZero(i.amount), 0)
        : 0;
    const paidFromSnapshot = Array.isArray(inv.paymentSnapshot)
        ? inv.paymentSnapshot.reduce((s, p) => s + numOrZero(p.amount), 0)
        : 0;

    const discount = numOrZero(inv.discount);
    const otherCharges = numOrZero(inv.additionalCharges);
    const nightCharges = numOrZero(inv.nightCharges);
    const parseFeeAmount = (v) => {
        if (v == null || v === "") return 0;
        const s = String(v).trim().toLowerCase();
        if (!s || s === "inclusive" || s === "—" || s === "-" || s === "na" || s === "n/a") {
            return 0;
        }
        const n = Number(String(v).replace(/[^\d.]/g, ""));
        return Number.isFinite(n) ? n : 0;
    };
    const tollAmt = parseFeeAmount(inv.tollPlaza);
    const parkingAmt = parseFeeAmount(inv.parkingFee);
    const extrasTotal = Math.round((tollAmt + parkingAmt + otherCharges + nightCharges) * 100) / 100;
    let gstPercent = numOrZero(inv.gstPercent);
    let gstAmount = numOrZero(inv.gstAmount);
    let grandTotal = firstPositive(
        inv.grandTotal,
        lineSum + gstAmount - discount + extrasTotal
    );
    let amountPaid = firstPositive(inv.amountPaid, paidFromSnapshot);
    let amountDue = Math.max(0, numOrZero(inv.amountDue));
    if (amountDue <= 0 && grandTotal > 0) {
        amountDue = Math.max(0, Math.round((grandTotal - amountPaid) * 100) / 100);
    }

    // Journey fare: never stick on stored 0 if we have better totals
    let journeyFare = firstPositive(
        inv.journeyFare,
        inv.subtotal,
        inv.lineItems?.[0]?.amount,
        inv.lineItems?.[0]?.unitPrice,
        grandTotal > 0 && gstAmount >= 0
            ? Math.round((grandTotal - gstAmount + discount - extrasTotal) * 100) / 100
            : 0,
        grandTotal
    );

    // If GST missing but percent present, derive; if percent missing but gst present on total, keep
    if (gstAmount <= 0 && gstPercent > 0 && journeyFare > 0) {
        gstAmount = Math.round(((journeyFare * gstPercent) / 100) * 100) / 100;
    }
    if (gstPercent <= 0 && gstAmount > 0 && journeyFare > 0) {
        gstPercent = Math.round((gstAmount / journeyFare) * 10000) / 100;
    }
    if (grandTotal <= 0 && journeyFare > 0) {
        grandTotal =
            Math.round((journeyFare + gstAmount - discount + extrasTotal) * 100) / 100;
    }

    const halfGst = Math.round((gstAmount / 2) * 100) / 100;
    const halfPct = Math.round((gstPercent / 2) * 100) / 100;
    const tollPlaza =
        inv.tollPlaza != null && inv.tollPlaza !== ""
            ? inv.tollPlaza
            : tollAmt > 0
              ? String(tollAmt)
              : "Inclusive";
    const parkingFee =
        inv.parkingFee != null && inv.parkingFee !== ""
            ? inv.parkingFee
            : parkingAmt > 0
              ? String(parkingAmt)
              : "—";

    const paymentLabel = (() => {
        if (amountDue <= 0.001 && amountPaid > 0) {
            const methods = (inv.paymentSnapshot || [])
                .map((p) => String(p.paymentMethod || "").toLowerCase())
                .filter(Boolean);
            const uniq = [...new Set(methods)];
            const via = uniq.length ? ` (${uniq.join(", ")})` : "";
            return { text: `Paid${via}`, color: GREEN };
        }
        if (amountPaid > 0) return { text: "Partially Paid", color: "#ef6c00" };
        return { text: "Unpaid", color: RED };
    })();

    const doc = new PDFDocument({
        size: "A4",
        margins: { top: 36, bottom: 40, left: 36, right: 36 },
        bufferPages: true,
        autoFirstPage: true,
        info: {
            Title: `Invoice ${inv.uniqueId || inv.code || ""}`,
            Author: company?.name || "Taxi CRM",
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

    // ── Header: logo + company | meta box ──
    const headerTop = y;
    const logoSize = 48;
    if (logoBuf) {
        try {
            doc.image(logoBuf, left, y, { fit: [logoSize, logoSize] });
        } catch {
            /* ignore */
        }
    } else {
        doc.roundedRect(left, y, logoSize, logoSize, 6).fill(NAVY);
        doc.fontSize(16).fillColor("#ffffff").font("Helvetica-Bold");
        doc.text("TW", left, y + 14, { width: logoSize, align: "center", lineBreak: false });
    }

    const companyX = left + logoSize + 12;
    const metaW = 168;
    const companyW = pageWidth - logoSize - 12 - metaW - 12;

    doc.fontSize(16).fillColor(BLUE).font("Helvetica-Bold");
    doc.text(company?.name || "Company", companyX, y, {
        width: companyW,
        lineBreak: false,
    });
    let cy = y + 20;
    doc.fontSize(8).fillColor(MUTED).font("Helvetica");
    const companyLines = [
        addr || "",
        company?.gstNumber ? `GSTIN: ${company.gstNumber}` : "",
        [company?.phone ? `Ph: ${company.phone}` : "", company?.email || ""]
            .filter(Boolean)
            .join(" · "),
    ].filter(Boolean);
    companyLines.forEach((line) => {
        doc.text(line, companyX, cy, { width: companyW, height: 11, ellipsis: true });
        cy += 11;
    });

    const metaX = left + pageWidth - metaW;
    const metaH = 72;
    doc.roundedRect(metaX, headerTop, metaW, metaH, 4).fill(GREY_BOX);
    const metaRows = [
        ["Invoice No:", inv.uniqueId || inv.code || "—"],
        ["Booking No:", inv.bookingNo || "—"],
        ["Date:", fmtDate(inv.invoiceDate)],
        ["Payment:", paymentLabel.text],
    ];
    metaRows.forEach(([k, v], i) => {
        const my = headerTop + 8 + i * 15;
        doc.fontSize(8).fillColor(MUTED).font("Helvetica");
        doc.text(k, metaX + 8, my, { width: 70, lineBreak: false });
        doc
            .font("Helvetica-Bold")
            .fillColor(i === 3 ? paymentLabel.color : NAVY)
            .text(v, metaX + 78, my, { width: metaW - 86, lineBreak: false });
    });

    y = Math.max(cy, headerTop + metaH) + 14;

    // ── Customer & Journey Details ──
    ensureSpace(160);
    const sectionTitleH = 22;
    doc.rect(left, y, pageWidth, sectionTitleH).fill(HEADER_BLUE);
    doc.fontSize(10).fillColor(NAVY).font("Helvetica-Bold");
    doc.text("Customer & Journey Details", left, y + 5, {
        width: pageWidth,
        align: "center",
        lineBreak: false,
    });
    y += sectionTitleH;

    const colW = pageWidth / 2;
    const leftRows = [
        ["Name", inv.customerName || "—"],
        ["Address", inv.customerAddress || inv.pickupAddress || "—"],
        ["Mobile", inv.customerPhone || "—"],
        ["Firm / Organization", inv.firmName || "—"],
        ["GSTIN", inv.customerGstin || "—"],
    ];
    const rightRows = [
        ["From", inv.pickupAddress || "—"],
        ["To", inv.dropAddress || "—"],
        ["Pickup", inv.pickupAddress || "—"],
        ["Drop", inv.dropAddress || "—"],
        ["Date", formatTravelDateRange(inv.travelDate, inv.travelEndDate)],
        ["Vehicle No", inv.vehicleNumber || "—"],
        ["Type", inv.vehicleType || "—"],
        ["Journey Type", inv.travelType || "—"],
    ];

    const rowH = 16;
    const blockH = Math.max(leftRows.length, rightRows.length) * rowH + 8;
    doc.rect(left, y, pageWidth, blockH).strokeColor(BORDER).stroke();
    doc
        .moveTo(left + colW, y)
        .lineTo(left + colW, y + blockH)
        .strokeColor(BORDER)
        .stroke();

    leftRows.forEach(([k, v], i) => {
        const ry = y + 4 + i * rowH;
        doc.fontSize(8).fillColor(MUTED).font("Helvetica-Bold");
        doc.text(`${k}:`, left + 8, ry, { width: 100, lineBreak: false });
        doc.font("Helvetica").fillColor("#111");
        doc.text(String(v), left + 108, ry, {
            width: colW - 116,
            height: rowH - 2,
            ellipsis: true,
        });
    });
    rightRows.forEach(([k, v], i) => {
        const ry = y + 4 + i * rowH;
        doc.fontSize(8).fillColor(MUTED).font("Helvetica-Bold");
        doc.text(`${k}:`, left + colW + 8, ry, { width: 90, lineBreak: false });
        doc.font("Helvetica").fillColor("#111");
        doc.text(String(v), left + colW + 98, ry, {
            width: colW - 106,
            height: rowH - 2,
            ellipsis: true,
        });
    });
    y += blockH + 14;

    // ── Fare & Charges ──
    ensureSpace(220);
    doc.rect(left, y, pageWidth, sectionTitleH).fill(HEADER_BLUE);
    doc.fontSize(10).fillColor(NAVY).font("Helvetica-Bold");
    doc.text("Fare & Charges", left, y + 5, {
        width: pageWidth,
        align: "center",
        lineBreak: false,
    });
    y += sectionTitleH;

    const amtColW = 120;
    const partColW = pageWidth - amtColW;
    // column headers
    doc.rect(left, y, pageWidth, 18).fill("#e8eaf6");
    doc.fontSize(8).fillColor(NAVY).font("Helvetica-Bold");
    doc.text("Particular", left + 8, y + 5, { width: partColW - 16, lineBreak: false });
    doc.text("Amount (Rs)", left + partColW, y + 5, {
        width: amtColW - 8,
        align: "right",
        lineBreak: false,
    });
    y += 18;

    const fareRows = [
        { label: "Journey Fare", value: money(journeyFare), bold: false },
        { label: "Toll Plaza", value: String(tollPlaza), bold: false },
        {
            label: "Parking Fee",
            value: parkingFee === "—" || parkingFee === "" ? "—" : money(parkingFee),
            bold: false,
        },
        { label: "Night Charges", value: money(nightCharges), bold: false },
        ...(() => {
            const items = pickOtherChargeItems(inv, {
                otherCharges,
                otherChargeItems: inv.otherChargeItems,
            });
            if (items.length) {
                return items
                    .filter((row) => Number(row.amount) > 0)
                    .map((row) => ({
                        label: row.name || "Other Charges",
                        value: money(row.amount),
                        bold: false,
                    }));
            }
            return [
                {
                    label: "Other Charges",
                    value: money(otherCharges),
                    note: "(waiting / night / cancellation / extra luggage etc.)",
                    bold: false,
                },
            ];
        })(),
        {
            label: "Discount",
            value: discount > 0 ? money(discount) : "—",
            bold: false,
        },
        {
            label: "Tax Amount",
            value: money(gstAmount),
            taxSplit: gstAmount > 0,
            bold: false,
        },
        { label: "Received Payment", value: money(amountPaid), bold: false },
        { label: "Balance Amount", value: money(amountDue), bold: false },
        {
            label: "Total Payable",
            value: money(grandTotal),
            highlight: true,
            bold: true,
        },
    ];

    fareRows.forEach((row, idx) => {
        const extra = row.note || row.taxSplit ? 14 : 0;
        const h = 18 + extra;
        ensureSpace(h + 4);
        if (row.highlight) {
            doc.rect(left, y, pageWidth, h).fill(LIGHT_BLUE);
        } else if (idx % 2 === 1) {
            doc.rect(left, y, pageWidth, h).fill(ROW_ALT);
        }
        doc.rect(left, y, pageWidth, h).strokeColor("#e0e0e0").stroke();

        doc
            .fontSize(8)
            .fillColor(NAVY)
            .font(row.bold ? "Helvetica-Bold" : "Helvetica");
        doc.text(row.label, left + 8, y + 4, { width: partColW - 16, lineBreak: false });
        doc
            .font(row.bold ? "Helvetica-Bold" : "Helvetica")
            .fillColor("#111")
            .text(row.value, left + partColW, y + 4, {
                width: amtColW - 8,
                align: "right",
                lineBreak: false,
            });

        if (row.note) {
            doc.fontSize(6.5).fillColor(MUTED).font("Helvetica");
            doc.text(row.note, left + 16, y + 16, { width: partColW - 24, lineBreak: false });
        }
        if (row.taxSplit) {
            doc.fontSize(7).fillColor(MUTED).font("Helvetica");
            doc.text(`CGST (${halfPct}%): ${money(halfGst)}`, left + 16, y + 16, {
                width: (partColW - 24) / 2,
                lineBreak: false,
            });
            doc.text(`SGST (${halfPct}%): ${money(halfGst)}`, left + 16 + (partColW - 24) / 2, y + 16, {
                width: (partColW - 24) / 2,
                lineBreak: false,
            });
        }
        y += h;
    });

    y += 8;
    ensureSpace(28);
    doc.fontSize(8).fillColor(NAVY).font("Helvetica-Bold");
    doc.text(`Amount in Words: ${amountInWordsInr(grandTotal)}`, left, y, {
        width: pageWidth,
    });
    y = doc.y + 12;

    // ── Bank + QR + Pay online ──
    ensureSpace(130);
    const bankBoxW = pageWidth * 0.55;
    const bankBoxH = 78;
    doc.roundedRect(left, y, bankBoxW, bankBoxH, 4).fillAndStroke("#f5f5f5", "#dddddd");
    doc.fontSize(9).fillColor(NAVY).font("Helvetica-Bold");
    doc.text("Bank Details", left + 10, y + 8, { lineBreak: false });
    doc.fontSize(8).fillColor("#222").font("Helvetica");
    const bankLines = [
        `Bank Name: ${bank.bankName || "—"}`,
        `A/C Number: ${bank.accountNumber || "—"}`,
        `IFSC: ${bank.ifscCode || "—"}`,
        `UPI ID: ${bank.upiId || "—"}`,
    ];
    bankLines.forEach((line, i) => {
        doc.text(line, left + 10, y + 24 + i * 12, {
            width: bankBoxW - 20,
            lineBreak: false,
        });
    });

    const payX = left + bankBoxW + 12;
    const payW = pageWidth - bankBoxW - 12;
    const payH = bankBoxH;
    doc.roundedRect(payX, y, payW, payH, 4).dash(3, { space: 2 }).strokeColor(BORDER).stroke().undash();
    doc.fontSize(8).fillColor(NAVY).font("Helvetica-Bold");
    doc.text("Online Payment", payX + 8, y + 6, { width: payW - 16, align: "center" });

    const qrFit = 48;
    if (qrBuf) {
        try {
            doc.image(qrBuf, payX + (payW - qrFit) / 2, y + 18, { fit: [qrFit, qrFit] });
        } catch {
            /* ignore */
        }
    } else {
        doc
            .roundedRect(payX + (payW - qrFit) / 2, y + 18, qrFit, qrFit, 2)
            .strokeColor("#ccc")
            .stroke();
        doc.fontSize(6).fillColor(MUTED).font("Helvetica");
        doc.text("QR", payX, y + 36, { width: payW, align: "center", lineBreak: false });
    }
    doc.fontSize(6.5).fillColor(MUTED).font("Helvetica");
    doc.text(bank.upiId || "UPI / Card / Net Banking", payX + 4, y + payH - 12, {
        width: payW - 8,
        align: "center",
        lineBreak: false,
    });

    y += bankBoxH + 12;

    ensureSpace(36);
    doc.fontSize(8).fillColor(RED).font("Helvetica-Bold");
    doc.text(
        "Make the payment immediately after ride completion via the link only, ignore if already paid. (* Don't pay any CASH to the driver *)",
        left,
        y,
        { width: pageWidth }
    );
    y = doc.y + 10;

    if (inv.notes) {
        ensureSpace(40);
        doc.fontSize(8).fillColor(MUTED).font("Helvetica-Bold");
        doc.text("Notes", left, y);
        y += 12;
        doc.font("Helvetica").fillColor("#333");
        doc.text(String(inv.notes), left, y, { width: pageWidth });
        y = doc.y + 8;
    }

    // Footers
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i += 1) {
        doc.switchToPage(range.start + i);
        const bottom = doc.page.height - 28;
        doc.fontSize(7).fillColor(MUTED).font("Helvetica");
        doc.text(
            `${company?.name || "Invoice"} · ${inv.uniqueId || ""} · Page ${i + 1} of ${range.count}`,
            left,
            bottom,
            { width: pageWidth, align: "center", lineBreak: false }
        );
    }

    doc.end();

    const buffer = await new Promise((resolve, reject) => {
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);
    });

    return { buffer };
};

module.exports = {
    buildInvoicePdf,
    amountInWordsInr,
};
