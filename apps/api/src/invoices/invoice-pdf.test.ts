import { describe, expect, it } from "vitest";

import { renderInvoicePdf } from "./invoice-pdf.js";

describe("renderInvoicePdf", () => {
  it("returns a downloadable PDF containing the invoice totals", () => {
    const pdf = renderInvoicePdf({
      invoiceNumber: "INV-2026-0001",
      amount: 1000,
      paidAmount: 250,
      remainingBalance: 750,
      issuedAt: new Date("2026-08-30T00:00:00.000Z"),
    });

    expect(pdf.subarray(0, 8).toString("latin1")).toBe("%PDF-1.4");
    expect(pdf.toString("latin1")).toContain("INV-2026-0001");
    expect(pdf.toString("latin1")).toContain("Remaining: 750.00 MAD");
    expect(pdf.toString("latin1")).toContain("partial payments accepted");
    expect(pdf.toString("latin1")).toContain("%%EOF");
  });
});
