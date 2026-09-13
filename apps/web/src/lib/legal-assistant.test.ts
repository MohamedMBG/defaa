import { describe, expect, it } from "vitest";

import {
  isLegalReferenceOnlyRequest,
  isMoroccanLegalQuestion,
  normalizeArabic,
} from "./legal-assistant";

// This module is now only the routing decision between product help and the
// legal knowledge base. The browser-side index of Moroccan law it used to
// contain was removed when the database became the source of truth: retrieval,
// relevance, and citation validation are covered by the API tests under
// apps/api/src/legal-knowledge/, against stored law rather than a bundled copy.

describe("assistant routing", () => {
  it("sends Moroccan-law questions to the legal knowledge base", () => {
    expect(isMoroccanLegalQuestion("ما هي القوة الملزمة للعقد في القانون المغربي؟")).toBe(true);
    expect(isMoroccanLegalQuestion("اشرح الفصل 230 من قانون الالتزامات والعقود")).toBe(true);
    expect(isMoroccanLegalQuestion("ما هو أجل الاستئناف؟")).toBe(true);
  });

  it("sends product questions to the guidance assistant", () => {
    expect(isMoroccanLegalQuestion("كيف أنشئ ملفاً جديداً؟")).toBe(false);
    expect(isMoroccanLegalQuestion("أين أجد قائمة الموكلين؟")).toBe(false);
  });

  it("identifies a follow-up asking only for the references", () => {
    expect(isLegalReferenceOnlyRequest("اعطني المرجع فقط حسب القانون المغربي")).toBe(true);
    expect(isLegalReferenceOnlyRequest("ما شروط صحة العقد؟")).toBe(false);
  });

  it("normalizes Arabic spelling variants and numerals for matching only", () => {
    expect(normalizeArabic("إقرارٌ بالدَّين ـ ٥٨٫٢٥")).toBe("اقرار بالدين 58.25");
    expect(normalizeArabic("أ، إ، آ، ا / ي، ى / ة، ه")).toBe("ا ا ا ا ي ي ه ه");
  });

  it("routes on the normalized form, so spelling variants do not change the route", () => {
    // A question written with diacritics or Arabic-Indic numerals is the same
    // legal question, and must not fall through to product help.
    expect(isMoroccanLegalQuestion("اشرح الفَصل ٢٣٠ من قانون الالتزامات والعقود")).toBe(true);
  });
});
