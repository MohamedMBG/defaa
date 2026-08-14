import { describe, expect, it } from "vitest";
import { ar, interpolate } from "./i18n";

describe("interpolate", () => {
  it("returns the template unchanged when no params are given", () => {
    expect(interpolate("لا توجد نتائج")).toBe("لا توجد نتائج");
  });

  it("replaces {token} placeholders with provided values", () => {
    expect(interpolate("{shown} من {total}", { shown: 3, total: 12 })).toBe("3 من 12");
  });

  it("leaves unknown placeholders untouched", () => {
    expect(interpolate("الملف {ref}", { other: "x" })).toBe("الملف {ref}");
  });

  it("coerces numeric values to strings", () => {
    expect(interpolate("{n}", { n: 0 })).toBe("0");
  });
});

describe("Arabic catalogue", () => {
  const keys = Object.keys(ar);

  it("has no empty value", () => {
    expect(keys.filter((k) => ar[k].trim() === "")).toEqual([]);
  });

  it("contains no Latin-script user-facing text outside identifiers and file extensions", () => {
    // ICE, PDF, DOCX and JPG are technical identifiers and file formats, which
    // AGENTS.md §4 renders verbatim. {token} placeholders are not user-facing text.
    const allowed = new Set([
      "settings.identity.ice",
      "party.field.iceNumber",
      "party.duplicate.ICE",
      "documents.dialog.drophint",
      "documents.dialog.namePlaceholder",
    ]);
    const latin = keys.filter(
      (k) => !allowed.has(k) && /[A-Za-z]/.test(ar[k].replace(/\{\w+\}/g, "")),
    );
    expect(latin).toEqual([]);
  });

  it("uses موكل rather than عميل for the firm's clients", () => {
    expect(keys.filter((k) => ar[k].includes("عميل") || ar[k].includes("العملاء"))).toEqual([]);
  });
});
