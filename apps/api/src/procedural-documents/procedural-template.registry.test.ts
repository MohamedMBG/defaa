import { describe, expect, it, vi } from "vitest";

import { extractPdfLines } from "./pdf-text.testing.js";
import { renderProceduralPdf } from "./procedural-pdf.js";
import { findActiveTemplate } from "./procedural-template.registry.js";

vi.setConfig({ testTimeout: 30_000 });

const VALUES = {
  requesterName: "الأستاذة فاطمة العلوي",
  requesterAddress: "12 شارع الحسن الثاني، الرباط",
  requesterProvince: "الرباط",
  requesterNationalId: "AB123456",
  documentCity: "الرباط",
  documentDate: "13/09/2026",
  court: "محكمة الاستئناف بالرباط",
  recipientTitle: "رئيس مصلحة كتابة الضبط",
  dossierInternalReference: "2026/45",
  caseTypeAr: "مدني",
  dossierCourtReference: "2026/1201/123",
  decisionTypeAr: "قرار",
  decisionNumber: "456",
  decisionDate: "10/09/2026",
} as const;

describe("copy-request templates", () => {
  it("offers the combined notification and executory-copy request without a target party", () => {
    const template = findActiveTemplate("SERVICE_AND_EXECUTORY_COPY_REQUEST");

    expect(template).not.toBeNull();
    expect(template).toMatchObject({
      category: "SERVICE",
      perParty: false,
      requiresTargetParty: false,
      procedureEffect: "NONE",
    });
    expect(template?.legalBasis.map((basis) => basis.article)).toEqual(["114", "449"]);
  });

  it("renders both requested copies and every recorded decision reference", () => {
    const template = findActiveTemplate("SERVICE_AND_EXECUTORY_COPY_REQUEST");
    const body = template?.render(VALUES) ?? "";

    expect(body).toContain("نسخة تبليغية وأخرى تنفيذية");
    expect(body).toContain("في الرباط بتاريخ 13/09/2026");
    expect(body).toContain("من: الأستاذة فاطمة العلوي");
    expect(body).toContain("الساكن: 12 شارع الحسن الثاني، الرباط");
    expect(body).toContain("عدد الملف: 2026/1201/123");
    expect(body).toContain("القرار عدد: 456");
    expect(body).toContain("صدر بتاريخ: 10/09/2026");
    expect(body).not.toMatch(/undefined|null|\[object Object\]/u);
  });

  it("keeps the combined request legible after PDF export", async () => {
    const template = findActiveTemplate("SERVICE_AND_EXECUTORY_COPY_REQUEST");
    const body = template?.render(VALUES) ?? "";
    const bytes = await renderProceduralPdf({
      titleAr: template?.titleAr ?? "",
      bannerAr: "مسودة",
      bodyText: body,
      footerAr: "مكتب الأستاذة فاطمة العلوي — ملف رقم 2026/45",
      layout: template?.pdfLayout,
    });
    const pages = await extractPdfLines(bytes);
    const [page] = pages;
    const text = page?.join("\n") ?? "";

    expect(pages).toHaveLength(1);
    expect(text).toContain("طلب سحب نسخة تبليغية وتنفيذية");
    expect(text).toContain("تبليغية");
    expect(text).toContain("تنفيذية");
    expect(text).toContain("2026/1201/123");
    expect(text).toContain("456");
    expect(text).toContain("10/09/2026");
  });

  it("keeps each separate copy request available without creating a legal procedure", () => {
    for (const code of ["SERVICE_ORDINARY_COPY_REQUEST", "ENFORCEMENT_EXECUTORY_COPY_REQUEST"]) {
      const template = findActiveTemplate(code);
      expect(template).toMatchObject({ requiresTargetParty: false, procedureEffect: "NONE" });
    }
  });

  it("changes the request wording without leaking the other copy type", () => {
    const notification = findActiveTemplate("SERVICE_ORDINARY_COPY_REQUEST")!;
    const enforcement = findActiveTemplate("ENFORCEMENT_EXECUTORY_COPY_REQUEST")!;
    const notificationBody = notification.render(VALUES);
    const enforcementBody = enforcement.render(VALUES);

    expect(notification.titleAr).toBe("طلب سحب نسخة تبليغية");
    expect(notificationBody).toContain("تزويدي بنسخة تبليغية");
    expect(notificationBody).not.toContain("نسخة تنفيذية");
    expect(enforcement.titleAr).toBe("طلب سحب نسخة تنفيذية");
    expect(enforcementBody).toContain("تزويدي بنسخة تنفيذية");
    expect(enforcementBody).not.toContain("نسخة تبليغية");
  });

  it.each([
    ["حكم", "الحكم عدد: 456"],
    ["قرار", "القرار عدد: 456"],
    ["أمر", "الأمر عدد: 456"],
  ])("uses the recorded decision noun for %s", (decisionType, expected) => {
    const template = findActiveTemplate("SERVICE_AND_EXECUTORY_COPY_REQUEST")!;
    expect(template.render({ ...VALUES, decisionTypeAr: decisionType })).toContain(expected);
  });
});
