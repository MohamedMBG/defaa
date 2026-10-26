import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { legalStructuredFileSchema } from "./legal-manifest.js";

function articles(path: string) {
  const file = readFileSync(
    new URL(`../../../../legal-data/legislation/${path}`, import.meta.url),
    "utf8",
  );
  return legalStructuredFileSchema.parse(JSON.parse(file)).articles;
}

describe("commercial register corpus", () => {
  it("covers the Trade Code register chapter, including its inserted provision", () => {
    const provisions = articles("CCOM/commercial-register.json");
    const expected = Array.from({ length: 52 }, (_, index) => String(index + 27));
    expected.splice(16, 0, "1-42");
    expect(provisions.map((article) => article.articleNumber)).toEqual(expected);
  });

  it("includes the electronic-registration law and its gradual rollout rule", () => {
    const law = articles("LAW_88_17/electronic-company-creation.json");
    const decree = articles("DECREE_2_22_92/electronic-registration-rules.json");
    expect(law.map((article) => article.articleNumber)).toEqual(
      Array.from({ length: 12 }, (_, index) => String(index + 1)),
    );
    expect(decree.map((article) => article.articleNumber)).toEqual(
      Array.from({ length: 23 }, (_, index) => String(index + 1)),
    );
    expect(decree[20]?.content).toContain("تدخل مقتضيات هذا المرسوم حيز التنفيذ بكيفية تدريجية");
  });
});
