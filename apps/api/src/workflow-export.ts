import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";

/**
 * Small exporters for the two internal workflow records.
 * Word output is standards-friendly UTF-8 HTML that Microsoft Word opens as a
 * document; PDF output embeds an OFL Arabic font and never interprets stored
 * values as PDF operators.
 */
export interface WorkflowExportData {
  title: string;
  clientName: string;
  otherPartyLabel: string;
  otherPartyName: string;
  court: string;
  subject: string;
  referenceLabel: string;
  reference: string;
  dateLabel: string;
  date: Date;
  amount?: number | null;
  steps: Array<{ label: string; status: string; dueAt: Date | null }>;
}

function htmlEscape(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function displayDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function renderWorkflowWord(data: WorkflowExportData): Buffer {
  const rows = [
    ["الموكل", data.clientName],
    [data.otherPartyLabel, data.otherPartyName],
    ["المحكمة", data.court],
    ["الموضوع", data.subject],
    [data.referenceLabel, data.reference],
    [data.dateLabel, displayDate(data.date)],
    ...(data.amount !== undefined && data.amount !== null
      ? [["المبلغ (درهم)", data.amount.toFixed(2)]]
      : []),
  ];
  const table = rows
    .map(([label, value]) => `<tr><th>${htmlEscape(label)}</th><td>${htmlEscape(value)}</td></tr>`)
    .join("");
  const steps =
    data.steps.length === 0
      ? "<p>لا توجد إجراءات مسجلة.</p>"
      : `<ol>${data.steps.map((step) => `<li>${htmlEscape(step.label)} — ${htmlEscape(step.status)}${step.dueAt ? ` — ${displayDate(step.dueAt)}` : ""}</li>`).join("")}</ol>`;
  return Buffer.from(
    `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${htmlEscape(data.title)}</title><style>body{font-family:Arial,sans-serif;direction:rtl;margin:40px}h1{color:#14283d}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccd3da;padding:8px;text-align:right}th{background:#eef2f5;width:28%}</style></head><body><h1>${htmlEscape(data.title)}</h1><table>${table}</table><h2>الإجراءات</h2>${steps}<p>وثيقة داخلية لمكتب المحاماة — تم إنشاؤها من نظام موكل.</p></body></html>`,
    "utf8",
  );
}

export async function renderWorkflowPdf(data: WorkflowExportData): Promise<Buffer> {
  // Amiri is OFL-licensed and shipped with the API package so production does
  // not depend on a host OS font. PDFKit/fontkit embeds the glyph subset,
  // preserving Arabic characters in the exported file.
  const fontPath = fileURLToPath(
    new URL(
      "../node_modules/@fontsource/amiri/files/amiri-arabic-400-normal.woff",
      import.meta.url,
    ),
  );
  const document = new PDFDocument({ size: "A4", margin: 54 });
  const chunks: Buffer[] = [];
  document.on("data", (chunk: Buffer) => chunks.push(chunk));
  document.font(fontPath).fontSize(18).text(data.title, { align: "right" });
  document.moveDown();
  const lines = [
    ["الموكل", data.clientName],
    [data.otherPartyLabel, data.otherPartyName],
    ["المحكمة", data.court],
    ["الموضوع", data.subject],
    [data.referenceLabel, data.reference],
    [data.dateLabel, displayDate(data.date)],
    ...(data.amount !== undefined && data.amount !== null
      ? [["المبلغ (درهم)", data.amount.toFixed(2)]]
      : []),
  ];
  document.fontSize(11);
  for (const [label, value] of lines) document.text(`${label}: ${value}`, { align: "right" });
  document.moveDown().fontSize(14).text("الإجراءات", { align: "right" });
  document.fontSize(11);
  if (data.steps.length === 0) document.text("لا توجد إجراءات مسجلة.", { align: "right" });
  data.steps.forEach((step, index) =>
    document.text(
      `${index + 1}. ${step.label} — ${step.status}${step.dueAt ? ` — ${displayDate(step.dueAt)}` : ""}`,
      { align: "right" },
    ),
  );
  document.end();
  await new Promise<void>((resolve, reject) => {
    document.once("end", resolve);
    document.once("error", reject);
  });
  return Buffer.concat(chunks);
}
