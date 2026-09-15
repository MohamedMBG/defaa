import { describe, expect, it } from "vitest";

import { findActiveTemplate } from "./procedural-template.registry.js";
import { renderProceduralDocx } from "./procedural-docx.js";

describe("renderProceduralDocx", () => {
  it("produces a valid editable Word package from the frozen request text", async () => {
    const template = findActiveTemplate("SERVICE_AND_EXECUTORY_COPY_REQUEST");
    const bytes = await renderProceduralDocx({
      titleAr: template?.titleAr ?? "طلب سحب نسخة تبليغية وتنفيذية",
      bodyText: [
        "الحمد لله وحده",
        "في الرباط بتاريخ 13/09/2026",
        "إلى جناب السيد:",
        "رئيس مصلحة كتابة الضبط",
        "لدى محكمة الاستئناف بالرباط",
        "الموضوع: طلب سحب نسخة تبليغية وتنفيذية.",
        "يشرفني أن ألتمس من سيادتكم تزويدي بنسخة تبليغية وأخرى تنفيذية من القرار الصادر في الملف المشار إلى مراجعه أسفله كما يلي:",
        "المرجع: 2026/45\nعدد الملف: 2026/1201/123\nالقرار عدد: 456\nصدر بتاريخ: 10/09/2026",
        "وتفضلوا بقبول عظيم الشكر والاحترام.",
        "والسلام./.",
        "إمضاء:",
      ].join("\n\n"),
      bannerAr: "مسودة - وثيقة داخلية",
      template,
    });

    expect(bytes.subarray(0, 2).toString("latin1")).toBe("PK");
    expect(bytes.byteLength).toBeGreaterThan(2_000);
  });
});
