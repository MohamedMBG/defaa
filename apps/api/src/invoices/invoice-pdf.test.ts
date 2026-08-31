import { describe, expect, it } from "vitest";

import { renderInvoicePdf } from "./invoice-pdf.js";

describe("renderInvoicePdf", () => {
  it("returns a downloadable PDF containing the invoice totals", () => {
    const pdf = renderInvoicePdf({
      businessName: "Cabinet Exemple",
      lawyerName: "Me Exemple",
      clientName: "Client Exemple",
      invoiceNumber: "INV-2026-0001",
      amount: 1000,
      vatEnabled: true,
      vatAmount: 200,
      totalAmount: 1200,
      paidAmount: 250,
      remainingBalance: 750,
      issuedAt: new Date("2026-08-30T00:00:00.000Z"),
    });

    expect(pdf.subarray(0, 8).toString("latin1")).toBe("%PDF-1.4");
    expect(pdf.toString("latin1")).toContain("INV-2026-0001");
    expect(pdf.toString("latin1")).toContain("Business: Cabinet Exemple");
    expect(pdf.toString("latin1")).toContain("VAT 20%: 200.00 MAD");
    expect(pdf.toString("latin1")).toContain("Total: 1200.00 MAD");
    expect(pdf.toString("latin1")).toContain("Remaining: 750.00 MAD");
    expect(pdf.toString("latin1")).toContain("partial payments accepted");
    expect(pdf.toString("latin1")).toContain("%%EOF");
  });
});
