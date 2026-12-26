import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import {
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { checkBrief } from "./proposal.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NOTO_FONT = path.join(__dirname, "fonts", "NotoSansDevanagari.ttf");

function parts(p, notes = false) {
  const out = [];
  for (const section of p.brief || []) {
    if (notes || !section.supporting) {
      out.push([section.id, section.title, section.text]);
    }
  }
  return out;
}

function getDraftInfo(p) {
  try {
    return checkBrief(p);
  } catch {
    return { draft: false, issue_count: 0, high_count: 0, summary: "" };
  }
}

function splitFontRuns(text) {
  const s = String(text || "");
  if (!s) return [];
  const re = /([\u0900-\u097F\u20B9]+)|([^\u0900-\u097F\u20B9]+)/g;
  const runs = [];
  let m;
  while ((m = re.exec(s)) !== null) {
    runs.push({ text: m[0], noto: Boolean(m[1]) });
  }
  return runs;
}

export async function exportDocx(p, notes = false) {
  const draftInfo = getDraftInfo(p);
  const label = draftInfo.draft
    ? "BRIEFREADY     /     DRAFT PROJECT BRIEF"
    : "BRIEFREADY     /     PROJECT BRIEF";
  const children = [
    new Paragraph({
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: label,
          color: draftInfo.draft ? "C2410C" : "315FE4",
          bold: true,
          size: 18,
        }),
      ],
    }),
  ];
  if (draftInfo.draft) {
    children.push(
      new Paragraph({
        spacing: { after: 160 },
        shading: { type: ShadingType.CLEAR, fill: "FFF7ED" },
        border: {
          left: { color: "EA580C", space: 6, style: BorderStyle.SINGLE, size: 16 },
        },
        children: [
          new TextRun({
            text: `DRAFT — Pending items remain (${draftInfo.issue_count} open check${draftInfo.issue_count === 1 ? "" : "s"}). Review before final client sign-off.`,
            color: "9A3412",
            size: 19,
          }),
        ],
      }),
    );
  }

  const sections = parts(p, notes);
  sections.forEach(([_id, heading, body], i) => {
    if (i === 0) {
      children.push(
        new Paragraph({
          text: body || p.title || "Project brief",
          heading: HeadingLevel.TITLE,
          spacing: { after: 200 },
        }),
      );
      return;
    }
    children.push(
      new Paragraph({
        text: heading || "",
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        spacing: { before: 220, after: 100 },
      }),
    );
    for (const line of String(body || "").split(/\r?\n/)) {
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [
            new TextRun({
              text: line,
              size: 21,
              color: "233455",
            }),
          ],
        }),
      );
    }
  });

  if (notes && (p.deliverables || []).length) {
    children.push(
      new Paragraph({
        text: "Deliverables checklist",
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        spacing: { before: 240, after: 120 },
      }),
    );
    const cellBorders = {
      top: { style: BorderStyle.SINGLE, size: 4, color: "D6E0F0" },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: "D6E0F0" },
      left: { style: BorderStyle.SINGLE, size: 4, color: "D6E0F0" },
      right: { style: BorderStyle.SINGLE, size: 4, color: "D6E0F0" },
    };
    const headerRow = new TableRow({
      tableHeader: true,
      children: [
        ["Done", 10],
        ["Deliverable", 30],
        ["Status", 16],
        ["Description", 44],
      ].map(
        ([text, pct]) =>
          new TableCell({
            width: { size: pct, type: WidthType.PERCENTAGE },
            borders: cellBorders,
            shading: { type: ShadingType.CLEAR, fill: "EFF4FF" },
            children: [
              new Paragraph({
                children: [new TextRun({ text, bold: true, size: 19, color: "142449" })],
              }),
            ],
          }),
      ),
    });
    const rows = p.deliverables.map(
      (d) =>
        new TableRow({
          children: [
            [d.done ? "Yes" : "No", 10],
            [d.title || "", 30],
            [d.status ? d.status[0].toUpperCase() + d.status.slice(1) : "", 16],
            [d.description || "", 44],
          ].map(
            ([text, pct]) =>
              new TableCell({
                width: { size: pct, type: WidthType.PERCENTAGE },
                borders: cellBorders,
                children: [
                  new Paragraph({
                    children: [new TextRun({ text, size: 19, color: "233455" })],
                  }),
                ],
              }),
          ),
        }),
    );
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [headerRow, ...rows],
      }),
    );
  }

  const doc = new Document({
    title: p.title || "Project brief",
    description: draftInfo.draft ? "Draft project brief" : "Project brief",
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1000, bottom: 900, left: 1000, right: 1000 },
          },
        },
        children,
      },
    ],
  });
  return Packer.toBuffer(doc);
}

export async function exportPdf(p, notes = false) {
  const draftInfo = getDraftInfo(p);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 82, bottom: 58, left: 52, right: 52 },
      bufferPages: true,
      info: {
        Title: `${draftInfo.draft ? "[DRAFT] " : ""}${p.title || "Project brief"}`,
      },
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

    const writeMixedText = (line, { size = 10, color = "#233455", bold = false, lineGap = 3 } = {}) => {
      const content = String(line || "");
      if (!content) {
        doc.moveDown(0.35);
        return;
      }
      const hasComplex = notoLoaded && /[\u0900-\u097F\u20B9]/.test(content);
      if (!hasComplex) {
        doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(color).text(content, {
          lineGap,
          width: doc.page.width - 104,
        });
        return;
      }
      const runs = splitFontRuns(content);
      runs.forEach((run, idx) => {
        const fontName = run.noto ? "Noto" : bold ? "Helvetica-Bold" : "Helvetica";
        const isLast = idx === runs.length - 1;
        doc.font(fontName).fontSize(size).fillColor(color).text(run.text, {
          continued: !isLast,
          lineGap,
          width: doc.page.width - 104,
        });
      });
    };

    const ensureSpace = (minHeight) => {
      if (doc.y + minHeight > doc.page.height - 68) {
        doc.addPage();
      }
    };

    if (draftInfo.draft) {
      doc
        .roundedRect(52, doc.y, doc.page.width - 104, 28, 4)
        .fillAndStroke("#FFF7ED", "#FDBA74");
      doc
        .font("Helvetica-Bold")
        .fontSize(9.5)
        .fillColor("#9A3412")
        .text(
          `DRAFT — ${draftInfo.issue_count} open item(s) remain. Review before final client sign-off.`,
          62,
          doc.y + 9,
          { width: doc.page.width - 124 },
        );
      doc.y += 14;
      doc.moveDown(0.6);
    }

    const sections = parts(p, notes);
    sections.forEach(([_id, heading, text], i) => {
      if (i > 0) {
        ensureSpace(72);
        doc.moveDown(0.65);
        doc
          .font("Helvetica-Bold")
          .fontSize(12.5)
          .fillColor("#2353bf")
          .text(heading || "", 52, doc.y, { width: doc.page.width - 104 });
        doc.moveDown(0.22);
      }
      for (const line of String(text || "").split(/\r?\n/)) {
        if (i === 0) {
          writeMixedText(line, { size: 21, color: "#142449", bold: true, lineGap: 4 });
          doc.moveDown(0.25);
        } else {
          ensureSpace(22);
          writeMixedText(line, { size: 10, color: "#233455", lineGap: 3 });
          doc.moveDown(0.16);
        }
      }
    });

    if (notes && (p.deliverables || []).length) {
      ensureSpace(88);
      doc.moveDown(0.75);
      doc
        .font("Helvetica-Bold")
        .fontSize(12.5)
        .fillColor("#2353bf")
        .text("Deliverables checklist", 52, doc.y);
      doc.moveDown(0.3);
      for (const d of p.deliverables) {
        ensureSpace(34);
        const box = d.done ? "[x]" : "[ ]";
        const status = d.status ? d.status[0].toUpperCase() + d.status.slice(1) : "";
        writeMixedText(`${box} ${d.title} (${status})`, {
          size: 10,
          color: "#142449",
          bold: true,
          lineGap: 2,
        });
        if (d.description) {
          writeMixedText(d.description, { size: 9.2, color: "#475569", lineGap: 2 });
        }
        doc.moveDown(0.2);
      }
    }

    const range = doc.bufferedPageRange();
    const totalPages = range.count;
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const headerLabel = draftInfo.draft
        ? "BriefReady    /    DRAFT PROJECT BRIEF"
        : "BriefReady    /    PROJECT BRIEF";
      doc
        .font("Helvetica-Bold")
        .fontSize(9.5)
        .fillColor(draftInfo.draft ? "#C2410C" : "#2959e6")
        .text(headerLabel, 52, 30, { lineBreak: false });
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
        .text(`${i + 1} / ${totalPages}`, doc.page.width - 96, doc.page.height - 36, {
          width: 44,
          align: "right",
          lineBreak: false,
        });
    }

    doc.end();
  });
}
