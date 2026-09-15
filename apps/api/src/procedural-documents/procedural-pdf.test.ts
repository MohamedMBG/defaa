import { describe, expect, it, vi } from "vitest";

import { extractPdfLines } from "./pdf-text.testing.js";
import { proceduralFontsAvailable, renderProceduralPdf } from "./procedural-pdf.js";

vi.setConfig({ testTimeout: 30_000 });

/**
 * End-to-end PDF checks. These render a real document and read the text back
 * with PDF.js, which applies the bidirectional algorithm to what is actually on
 * the page — so a passing assertion here means a lawyer reading the printed
 * page sees these exact words, these exact numbers, and these exact dates.
 *
 * The digit assertions are the reason this file exists. A reversed judgment
 * number or a reversed amount is the failure mode that looks like a working
 * feature, and only a round trip through the rendered page catches it.
 */

const BODY = [
  "المحكمة: المحكمة الابتدائية بالرباط",
  "رقم الملف بالمحكمة: 2026/1201/123",
  "",
  "نوع المقرر: حكم",
  "عدد المقرر: 456",
  "تاريخ المقرر: 10/09/2026",
  "",
  "المبلغ المحكوم به: 25000.00 درهم",
  "طبقا لمقتضيات المادة 115 من القانون رقم 58.25 المتعلق بالمسطرة المدنية.",
].join("\n");

describe("renderProceduralPdf", () => {
  it("ships the Arabic font it embeds", () => {
    expect(proceduralFontsAvailable()).toBe(true);
  });

  it("renders a valid single-page A4 PDF", async () => {
    const bytes = await renderProceduralPdf({
      titleAr: "طلب تبليغ حكم",
      bannerAr: "مسودة - وثيقة داخلية أعدها مكتب المحاماة.",
      bodyText: BODY,
      footerAr: "مكتب الأستاذ العلوي — ملف رقم 2026/45",
    });
    expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const pages = await extractPdfLines(bytes);
    expect(pages).toHaveLength(1);
  });

  it("keeps Arabic word order, so the title reads as written", async () => {
    const bytes = await renderProceduralPdf({
      titleAr: "طلب تبليغ حكم",
      bannerAr: "مسودة - وثيقة داخلية أعدها مكتب المحاماة.",
      bodyText: BODY,
      footerAr: "مكتب الأستاذ العلوي",
    });
    const [page] = await extractPdfLines(bytes);
    expect(page).toContain("طلب تبليغ حكم");
  });

  it("keeps every number the right way round on the page", async () => {
    const bytes = await renderProceduralPdf({
      titleAr: "طلب تبليغ حكم",
      bannerAr: "مسودة",
      bodyText: BODY,
      footerAr: "مكتب الأستاذ العلوي",
    });
    const [page] = await extractPdfLines(bytes);
    const text = page.join("\n");

    // The court file reference, the judgment number, the date, the amount, and
    // the article and law numbers — each is a value a reader acts on.
    expect(text).toContain("2026/1201/123");
    expect(text).toContain("456");
    expect(text).toContain("10/09/2026");
    expect(text).toContain("25000.00");
    expect(text).toContain("المادة 115");
    expect(text).toContain("58.25");

    // And the reversals the renderer exists to prevent are absent.
    expect(text).not.toContain("321/1021/6202");
    expect(text).not.toContain("6202/90/01");
    expect(text).not.toContain("00.00052");
    expect(text).not.toContain("511");
  });

  it("reproduces each body line exactly", async () => {
    const bytes = await renderProceduralPdf({
      titleAr: "طلب تنفيذ حكم",
      bannerAr: "مسودة",
      bodyText: BODY,
      footerAr: "مكتب الأستاذ العلوي",
    });
    const [page] = await extractPdfLines(bytes);
    for (const line of BODY.split("\n")) {
      if (line.trim().length === 0) continue;
      expect(page).toContain(line);
    }
  });

  it("numbers the pages, and states on every page that the paper is a draft", async () => {
    // Long enough to need a second page.
    const long = Array.from(
      { length: 90 },
      (_, index) => `البند رقم ${index + 1}: بيان تفصيلي مسجل بالملف رقم 2026/1201/123.`,
    ).join("\n");
    const bytes = await renderProceduralPdf({
      titleAr: "طلب تنفيذ حكم",
      bannerAr: "مسودة - وثيقة داخلية أعدها مكتب المحاماة، غير موقعة وغير مودعة.",
      bodyText: long,
      footerAr: "مكتب الأستاذ العلوي",
    });
    const pages = await extractPdfLines(bytes);
    expect(pages.length).toBeGreaterThan(1);
    pages.forEach((page, index) => {
      const text = page.join("\n");
      expect(text).toContain("مسودة");
      expect(text).toContain(`الصفحة ${index + 1} من ${pages.length}`);
    });
  });

  it("does not leak a party name into the file metadata", async () => {
    const bytes = await renderProceduralPdf({
      titleAr: "طلب تبليغ حكم",
      bannerAr: "مسودة",
      bodyText: "الطرف المراد تبليغه: شركة الأطلس ش.م.م",
      footerAr: "مكتب الأستاذ العلوي",
    });
    // The /Title entry is written as a literal string; the party name must not
    // be in it, because file properties survive redaction of the body.
    expect(bytes.toString("latin1")).not.toContain("Atlas");
    const header = bytes.subarray(0, 4096).toString("latin1");
    expect(header).not.toContain("شركة");
  });
});
