const XLSX = require("xlsx");
const PDFDocument = require("pdfkit");

const MAX_EXPORT_ROWS = 5000;

const sendExcel = (res, { rows, sheetName = "Sheet1", filename = "export.xlsx" }) => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(
        rows.length ? rows : [{ Message: "No data for current filters" }]
    );
    XLSX.utils.book_append_sheet(wb, ws, String(sheetName).slice(0, 31));
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(buffer);
};

/**
 * Simple landscape table PDF.
 * @param {object} opts
 * @param {string} opts.title
 * @param {{header:string,width?:number}[]} opts.columns
 * @param {(string|number)[][]} opts.rows — cell values aligned to columns
 * @param {string} opts.filename
 */
const sendPdfTable = (res, { title, columns, rows, filename = "export.pdf" }) => {
    const doc = new PDFDocument({
        size: "A4",
        layout: "landscape",
        margin: 36,
        info: { Title: title || "Export" },
    });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));

    const done = new Promise((resolve, reject) => {
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);
    });

    doc.fontSize(14).fillColor("#191B35").text(title || "Export", { continued: false });
    doc
        .fontSize(9)
        .fillColor("#55576E")
        .text(`Generated ${new Date().toLocaleString("en-IN")} · ${rows.length} row(s)`, {
            continued: false,
        });
    doc.moveDown(0.6);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const widths = columns.map((c) => c.width || pageWidth / columns.length);
    const sumW = widths.reduce((a, b) => a + b, 0);
    const scale = sumW > pageWidth ? pageWidth / sumW : 1;
    const colW = widths.map((w) => w * scale);

    const drawHeader = () => {
        let x = doc.page.margins.left;
        const y = doc.y;
        doc.rect(x, y, pageWidth, 18).fill("#E4E4EF");
        doc.fillColor("#3F4158").fontSize(8).font("Helvetica-Bold");
        columns.forEach((col, i) => {
            doc.text(String(col.header || ""), x + 3, y + 5, {
                width: colW[i] - 6,
                ellipsis: true,
                lineBreak: false,
            });
            x += colW[i];
        });
        doc.y = y + 22;
        doc.font("Helvetica").fillColor("#191B35");
    };

    drawHeader();

    rows.forEach((cells) => {
        if (doc.y > doc.page.height - doc.page.margins.bottom - 24) {
            doc.addPage();
            drawHeader();
        }
        let x = doc.page.margins.left;
        const y = doc.y;
        const rowH = 16;
        columns.forEach((_, i) => {
            const val = cells[i] == null ? "" : String(cells[i]);
            doc.fontSize(7.5).text(val, x + 3, y + 3, {
                width: colW[i] - 6,
                ellipsis: true,
                lineBreak: false,
            });
            x += colW[i];
        });
        doc
            .moveTo(doc.page.margins.left, y + rowH)
            .lineTo(doc.page.margins.left + pageWidth, y + rowH)
            .strokeColor("#E9E9F2")
            .stroke();
        doc.y = y + rowH + 1;
    });

    if (!rows.length) {
        doc.fontSize(10).fillColor("#55576E").text("No data for current filters.");
    }

    doc.end();
    return done.then((buffer) => {
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        res.send(buffer);
    });
};

const stampFilename = (base, ext) =>
    `${base}-${new Date().toISOString().slice(0, 10)}.${ext}`;

module.exports = {
    MAX_EXPORT_ROWS,
    sendExcel,
    sendPdfTable,
    stampFilename,
};
