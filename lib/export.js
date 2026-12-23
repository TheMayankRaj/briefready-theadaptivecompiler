import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NOTO_FONT = path.join(__dirname, "fonts", "NotoSansDevanagari.ttf");

function parts(p, notes = false) {
  const out = [];
  for (const section of p.brief || []) {
    if (notes || !section.supporting) {
      out.push([section.title, section.text]);
    }
  }
  if (notes && (p.deliverables || []).length) {
    const lines = p.deliverables.map((d) => {
      const box = d.done ? "[x] " : "[ ] ";
      const status = d.status ? d.status[0].toUpperCase() + d.status.slice(1) : "";
      return `${box}${d.title} · ${status} — ${d.description || ""}`;
    });
    out.push(["Deliverables checklist", lines.join("\n")]);
  }
  return out;
}

export async function exportDocx(p, notes = false) {
  const children = [
    new Paragraph({
      children: [
        new TextRun({
          text: "BRIEFREADY     /     PROJECT BRIEF",
          color: "315FE4",
          bold: true,
          size: 18,
        }),
      ],
    }),
  ];
  const sections = parts(p, notes);
  sections.forEach(([heading, body], i) => {
    if (i === 0) {
      children.push(
        new Paragraph({
          text: body || "",
          heading: HeadingLevel.TITLE,
        }),
      );
    } else {
      children.push(
        new Paragraph({
          text: heading || "",
          heading: HeadingLevel.HEADING_1,
        }),
      );
      for (const line of String(body || "").split(/\r?\n/)) {
        children.push(new Paragraph({ text: line }));
      }
    }
  });
  const doc = new Document({
    sections: [{ children }],
  });
  return Packer.toBuffer(doc);
}

export async function exportPdf(p, notes = false) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 80, bottom: 55, left: 52, right: 52 },
      bufferPages: true,
      info: { Title: "Project brief" },
    });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    let notoLoaded = false;
    if (fs.existsSync(NOTO_FONT)) {
      try {
        doc.registerFont("Noto", NOTO_FONT);
        notoLoaded = true;
      } catch {
        // Fallback to built-in Helvetica if font registration fails.
      }
    }

    const pickFont = (text) =>
      notoLoaded && /[\u0900-\u097f]/.test(text || "") ? "Noto" : "Helvetica";

    const sections = parts(p, notes);
    sections.forEach(([heading, text], i) => {
      if (i > 0) {
        doc.moveDown(0.7);
        doc
          .font("Helvetica-Bold")
          .fontSize(13)
          .fillColor("#2353bf")
          .text(heading || "");
        doc.moveDown(0.2);
      }
      for (const line of String(text || "").split(/\r?\n/)) {
        const fontName = pickFont(line);
        if (i === 0) {
          doc
            .font(fontName === "Noto" ? "Noto" : "Helvetica-Bold")
            .fontSize(22)
            .fillColor("#142449")
            .text(line);
        } else {
          doc.font(fontName).fontSize(10).fillColor("#233455").text(line);
        }
        doc.moveDown(0.18);
      }
    });

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc
        .font("Helvetica-Bold")
        .fontSize(10)
        .fillColor("#2959e6")
        .text("BriefReady    /    PROJECT BRIEF", 52, 30, { lineBreak: false });
      doc
        .strokeColor("#d6e0f0")
        .lineWidth(0.75)
        .moveTo(52, 50)
        .lineTo(doc.page.width - 52, 50)
        .stroke();
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor("#5b6e8c")
        .text(String(i + 1), doc.page.width - 72, doc.page.height - 36, {
          width: 20,
          align: "right",
          lineBreak: false,
        });
    }

    doc.end();
  });
}
