import { describe, expect, it } from "vitest";

import {
  normalizeArabicDigits,
  normalizeArabicForSearch,
  normalizeArticleNumber,
  normalizeLawName,
  searchTokens,
  toTsQueryInput,
} from "./arabic-text.js";

describe("normalizeArabicDigits", () => {
  it("converts Arabic-Indic and Persian digits to Western ones", () => {
    expect(normalizeArabicDigits("الفصل ٢٣٠")).toBe("الفصل 230");
    expect(normalizeArabicDigits("المادة ۴۹")).toBe("المادة 49");
  });

  it("leaves Western digits and surrounding text untouched", () => {
    expect(normalizeArabicDigits("القانون رقم 70.03")).toBe("القانون رقم 70.03");
  });
});

describe("normalizeArabicForSearch", () => {
  it("folds the spelling variants a lawyer and a printer disagree about", () => {
    // Every one of these is the same word in a Moroccan legal text.
    const forms = ["الالتزامات", "الإلتزامات", "الالتزامـات", "الاِلتزامات"];
    const normalized = new Set(forms.map(normalizeArabicForSearch));
    expect(normalized.size).toBe(1);
  });

  it("unifies alef, ya, taa marbuta, and hamza carriers", () => {
    expect(normalizeArabicForSearch("أ إ آ ا")).toBe("ا ا ا ا");
    expect(normalizeArabicForSearch("مقتضى")).toBe(normalizeArabicForSearch("مقتضي"));
    expect(normalizeArabicForSearch("مدونة")).toBe(normalizeArabicForSearch("مدونه"));
    expect(normalizeArabicForSearch("مسؤولية")).toBe(normalizeArabicForSearch("مسوولية"));
  });

  it("removes diacritics without removing letters", () => {
    expect(normalizeArabicForSearch("العَقْدُ المُلْزِمُ")).toBe("العقد الملزم");
  });

  it("replaces punctuation with a space so a number stays its own token", () => {
    expect(searchTokens("الفصل230.")).toContain("230");
    expect(normalizeArabicForSearch("الفصل، 230؛")).toBe("الفصل 230");
  });

  it("never alters the canonical text it is given", () => {
    // The function returns a new string. The stored `content` column is written
    // from the original, and this is the property that keeps a quotation exact.
    const original = "الالتزامات التعاقدية المنشأة على وجه صحيح";
    normalizeArabicForSearch(original);
    expect(original).toBe("الالتزامات التعاقدية المنشأة على وجه صحيح");
  });
});

describe("normalizeLawName", () => {
  it("resolves a law with or without its leading noun", () => {
    expect(normalizeLawName("قانون الالتزامات والعقود")).toBe(
      normalizeLawName("الالتزامات والعقود"),
    );
    expect(normalizeLawName("مدونة الأسرة")).toBe(normalizeLawName("الأسرة"));
    expect(normalizeLawName("من قانون المسطرة المدنية")).toBe(normalizeLawName("المسطرة المدنية"));
  });

  it("keeps different laws distinct", () => {
    expect(normalizeLawName("قانون المسطرة المدنية")).not.toBe(
      normalizeLawName("قانون المسطرة الجنائية"),
    );
  });

  it("turns a dotted abbreviation into its letters", () => {
    expect(normalizeLawName("ق.ل.ع")).toBe("ق ل ع");
  });
});

describe("normalizeArticleNumber", () => {
  it("is stable across digit systems, padding, and separators", () => {
    expect(normalizeArticleNumber("٢٣٠")).toBe("230");
    expect(normalizeArticleNumber("007")).toBe("7");
    expect(normalizeArticleNumber("12.3")).toBe("12-3");
    expect(normalizeArticleNumber("12 - 03")).toBe("12-3");
  });

  it("keeps distinct articles distinct", () => {
    expect(normalizeArticleNumber("230")).not.toBe(normalizeArticleNumber("2300"));
    expect(normalizeArticleNumber("12-3")).not.toBe(normalizeArticleNumber("123"));
  });
});

describe("toTsQueryInput", () => {
  it("drops function words and OR-es the rest", () => {
    const query = toTsQueryInput("ما هي القوة الملزمة للعقد في القانون المغربي؟");
    expect(query).toContain("القوه");
    expect(query).toContain("الملزمه");
    expect(query).toContain(" | ");
    expect(query).not.toContain("في");
  });

  it("emits nothing tsquery could read as an operator", () => {
    // The retriever passes this straight to to_tsquery. Punctuation is already
    // gone by the time a term gets here, so there is no operator to inject.
    const query = toTsQueryInput("العقد & المسؤولية ! (الفسخ) :* 'x'");
    expect(query).not.toMatch(/[&!():*'"<>]/u);
  });

  it("returns an empty string for a question with no content words", () => {
    expect(toTsQueryInput("في من على")).toBe("");
  });
});
