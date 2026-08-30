/**
 * Small dependency-free PDF writer for the invoice download endpoint.
 * Values are escaped and kept as text so the export never executes data from
 * a dossier. The invoice identifier and amounts are the authoritative values;
 * payment history is represented by the paid and remaining totals.
 */
function pdfEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

export function renderInvoicePdf(input: {
  invoiceNumber: string;
  amount: number;
  paidAmount: number;
  remainingBalance: number;
  issuedAt?: Date;
  notes?: string;
}): Buffer {
  const money = (value: number) => `${value.toFixed(2)} MAD`;
  const date = input.issuedAt ? input.issuedAt.toISOString().slice(0, 10) : "-";
  const lines = [
    "INVOICE",
    `Invoice number: ${input.invoiceNumber}`,
    `Issued: ${date}`,
    `Total: ${money(input.amount)}`,
    `Paid: ${money(input.paidAmount)}`,
    `Remaining: ${money(input.remainingBalance)}`,
    "Payment terms: no due date; partial payments accepted.",
    ...(input.notes ? [`Notes: ${input.notes}`] : []),
  ];
  const commands = ["BT", "/F1 18 Tf", "72 740 Td"];
  lines.forEach((line, index) => {
    if (index > 0) commands.push("0 -28 Td", "/F1 11 Tf");
    commands.push(`(${pdfEscape(line.slice(0, 180))}) Tj`);
  });
  commands.push("ET");
  const stream = commands.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`,
  ];
  const header = "%PDF-1.4\n%\xFF\xFF\xFF\xFF\n";
  let pdf = header;
  const offsets = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1)
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}
