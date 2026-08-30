import { describe, expect, it } from "vitest";

import {
  analyzeLegalQuery,
  filterSupportedSources,
  generateLegalAnswer,
  normalizeArabic,
  retrieveLegalSources,
  searchLegalSources,
} from "./legal-assistant";

describe("Arabic-aware legal assistant retrieval", () => {
  it("normalizes Arabic spelling variants and Arabic numerals for matching only", () => {
    expect(normalizeArabic("إقرارٌ بالدَّين ـ ٥٨٫٢٥")).toBe("اقرار بالدين 58.25");
    expect(normalizeArabic("أ، إ، آ، ا / ي، ى / ة، ه")).toBe("ا ا ا ا ي ي ه ه");
  });

  it("classifies the three reported intents without using an inflexible domain filter", () => {
    expect(
      analyzeLegalQuery("ما هي شروط صحة العقد وفق قانون الالتزامات والعقود المغربي؟"),
    ).toMatchObject({
      intent: "contract-validity",
      domains: expect.arrayContaining(["قانون الالتزامات والعقود"]),
    });
    expect(analyzeLegalQuery("موكلي أقرض شخصاً 80,000 درهم بموجب اعتراف بدين").intent).toBe(
      "debt-recovery",
    );
    expect(
      analyzeLegalQuery("تم تبليغ الحكم يوم 5 مارس 2026. ما آخر يوم للاستئناف؟"),
    ).toMatchObject({
      intent: "appeal-deadline",
      eventDate: "2026-03-05",
    });
  });

  it("retrieves a source by law number and preserves the existing API", () => {
    expect(searchLegalSources("ما هو القانون 58.25؟").map((source) => source.id)).toContain(
      "MA-CPC-58-25",
    );
  });

  it("retrieves auction provisions for an auction question", () => {
    const result = retrieveLegalSources("متى يكون السدس في البيوعات العقارية؟");
    expect(result.relevantHits[0]?.source.id).toBe("MA-CPC-479-SIXTH-INCREASE");
    expect(result.relevantHits[0]?.source.answer).toContain("الفصل 479");
  });

  it("rejects auction passages for contract validity", () => {
    const result = retrieveLegalSources(
      "ما هي شروط صحة العقد وفق قانون الالتزامات والعقود المغربي؟",
    );
    expect(result.relevantHits).toEqual([]);
    expect(
      result.hits.find((hit) => hit.source.id === "MA-CPC-479-SIXTH-INCREASE")?.rejectedReason,
    ).toBe("domain-mismatch");
  });

  it("does not retrieve criminal-procedure content for a civil contract question", () => {
    const result = retrieveLegalSources("شروط صحة العقد في قانون الالتزامات والعقود");
    expect(result.relevantHits.some((hit) => hit.source.id === "MA-CPP-AMEND-03-23")).toBe(false);
  });

  it("removes a citation whose passage does not support the claim", () => {
    const source = searchLegalSources("متى يكون السدس في البيوعات العقارية؟")[0];
    expect(filterSupportedSources("شروط صحة العقد", [source])).toEqual([]);
    expect(filterSupportedSources("الزيادة بالسدس في البيع القضائي", [source])).toEqual([source]);
  });

  it("gives a precise knowledge-gap response for missing contract provisions", () => {
    const answer = generateLegalAnswer(
      "ما هي شروط صحة العقد وفق قانون الالتزامات والعقود المغربي؟",
    );
    expect(answer.text).toContain("شروط صحة العقد");
    expect(answer.text).toContain("لا تتضمن");
    expect(answer.text).not.toMatch(/الفصل 479|الزيادة بالسدس|المسطرة الجنائية/);
    expect(answer.sources).toEqual([]);
    expect(answer.validation.valid).toBe(true);
  });

  it("recognizes debt recovery and asks for material facts instead of refusing generically", () => {
    const answer = generateLegalAnswer(
      "موكلي أقرض شخصاً 80,000 درهم بموجب اعتراف بدين، لكنه امتنع عن الأداء. ما الإجراءات الممكنة؟",
    );
    expect(answer.retrieval.analysis.intent).toBe("debt-recovery");
    expect(answer.text).toContain("الأمر بالأداء");
    expect(answer.text).toContain("مكتوب وموقع");
    expect(answer.text).toContain("المحكمة المختصة");
    expect(answer.text).not.toContain("أعد صياغة السؤال");
  });

  it("never invents the final appeal date from a notification date alone", () => {
    const answer = generateLegalAnswer("تم تبليغ الحكم يوم 5 مارس 2026. ما آخر يوم للاستئناف؟");
    expect(answer.retrieval.analysis.intent).toBe("appeal-deadline");
    expect(answer.text).toContain("لا يمكن تحديد آخر يوم");
    expect(answer.text).toContain("نوع القضية");
    expect(answer.text).toContain("طريقة التبليغ");
    expect(answer.text).not.toMatch(/آخر يوم هو|ينتهي في \d/);
  });

  it("excludes a future-effective source from an earlier event", () => {
    const result = retrieveLegalSources(
      "ما هي قواعد المسطرة المدنية وفق القانون 58.25 عن حدث وقع يوم 5 مارس 2026؟",
    );
    expect(result.relevantHits.some((hit) => hit.source.id === "MA-CPC-58-25")).toBe(false);
    expect(result.hits.find((hit) => hit.source.id === "MA-CPC-58-25")?.rejectedReason).toBe(
      "effective-date",
    );
  });

  it("returns an explicit gap for an unrelated question rather than a random source", () => {
    const result = retrieveLegalSources("سؤال خارج قاعدة المعرفة");
    expect(result.relevantHits).toEqual([]);
    expect(result.gap).toContain("سند");
  });
});
