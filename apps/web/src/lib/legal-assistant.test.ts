import { describe, expect, it } from "vitest";

import { isLegalReferenceOnlyRequest, normalizeArabic } from "./legal-assistant";

describe("legal assistant helpers", () => {
  it("identifies a follow-up asking only for the references", () => {
    expect(isLegalReferenceOnlyRequest("اعطني المرجع فقط حسب القانون المغربي")).toBe(true);
    expect(isLegalReferenceOnlyRequest("ما شروط صحة العقد؟")).toBe(false);
  });

  it("normalizes Arabic spelling variants and numerals for matching only", () => {
    expect(normalizeArabic("إقرارٌ بالدَّين ـ ٥٨٫٢٥")).toBe("اقرار بالدين 58.25");
    expect(normalizeArabic("أ، إ، آ، ا / ي، ى / ة، ه")).toBe("ا ا ا ا ي ي ه ه");
  });

  it("normalizes a legal question for matching without changing the submitted wording", () => {
    const original = "اشرح الفَصل ٢٣٠ من قانون الالتزامات والعقود";
    expect(normalizeArabic(original)).toBe("اشرح الفصل 230 من قانون الالتزامات والعقود");
    expect(original).toContain("٢٣٠");
  });
});
