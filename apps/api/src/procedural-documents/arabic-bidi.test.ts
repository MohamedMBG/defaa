import { describe, expect, it } from "vitest";

import { baseDirection, prepareForPdf } from "./arabic-bidi.js";

/**
 * These assertions describe the INPUT PDFKit needs, not the output a reader
 * sees. `prepareForPdf` pre-reverses what PDFKit is about to reverse, so a
 * left-to-right run looks backwards here and comes out forwards on the page.
 * The end-to-end proof is in `procedural-pdf.test.ts`, which renders a real PDF
 * and reads the text back out of it.
 */
describe("baseDirection", () => {
  it("reads the first strong character, the way fontkit picks a script", () => {
    expect(baseDirection("طلب تبليغ حكم")).toBe("rtl");
    expect(baseDirection("2026 طلب")).toBe("rtl");
    expect(baseDirection("Ref 2026 طلب")).toBe("ltr");
    expect(baseDirection("2026/1201/123")).toBe("ltr");
    expect(baseDirection("")).toBe("ltr");
  });
});

describe("prepareForPdf", () => {
  it("leaves a left-to-right string untouched, because PDFKit will not reverse it", () => {
    expect(prepareForPdf("Amiri 1.002")).toBe("Amiri 1.002");
  });

  it("leaves Arabic without digits untouched", () => {
    expect(prepareForPdf("طلب تبليغ حكم")).toBe("طلب تبليغ حكم");
  });

  it("reverses a bare number so PDFKit's reversal restores it", () => {
    expect(prepareForPdf("المادة 481")).toBe("المادة 184");
  });

  it("keeps a dotted separator inside one run", () => {
    expect(prepareForPdf("القانون رقم 58.25")).toBe("القانون رقم 52.85");
  });

  it("keeps a court file reference in one run", () => {
    expect(prepareForPdf("رقم الملف 2026/1201/123")).toBe("رقم الملف 321/1021/6202");
  });

  it("keeps an amount with a thousands separator and decimals in one run", () => {
    expect(prepareForPdf("المبلغ 25.000,00 درهم")).toBe("المبلغ 00,000.52 درهم");
  });

  it("treats two numbers separated by an Arabic word as two runs", () => {
    expect(prepareForPdf("المادتان 83 و84")).toBe("المادتان 38 و48");
  });

  it("keeps a Latin phrase and its digits together, so word order survives", () => {
    expect(prepareForPdf("العنوان 12 Rue Hassan")).toBe("العنوان nassaH euR 21");
  });

  it("keeps an email address in one run", () => {
    expect(prepareForPdf("البريد contact@example.ma")).toBe("البريد am.elpmaxe@tcatnoc");
  });

  it("mirrors brackets that sit in the Arabic text", () => {
    // The bracket pair wraps an Arabic word, so PDFKit moves it without
    // flipping it; pre-flipping is what makes it face the right way.
    expect(prepareForPdf("الحكم (نهائي) بتاريخه")).toBe("الحكم )نهائي( بتاريخه");
  });

  it("mirrors a bracket pair around a number, which the run does not swallow", () => {
    // The brackets sit OUTSIDE the digit run, so PDFKit moves them without
    // flipping them. Pre-flipping is what puts «(» to the left of the number
    // once the line is reversed; leaving them alone would render «)25000(».
    expect(prepareForPdf("المبلغ (25000) درهم")).toBe("المبلغ )00052( درهم");
  });

  it("leaves brackets inside a left-to-right run alone, since the run reversal restores them", () => {
    expect(prepareForPdf("المرجع ABC(12)DE")).toBe("المرجع ED)21(CBA");
  });

  it("round-trips: applying PDFKit's reversal to the result restores the input", () => {
    const source = "حكم عدد 456 بتاريخ 10/09/2026";
    const prepared = prepareForPdf(source);
    // What PDFKit does to an RTL run: reverse every code point.
    const asDrawn = [...prepared].reverse().join("");
    const asRead = [...asDrawn].reverse().join("");
    expect(asRead).toBe(prepared);
    // And the digits, read left to right on the page, are the original ones.
    expect(asDrawn).toContain("456");
    expect(asDrawn).toContain("10/09/2026");
  });
});
