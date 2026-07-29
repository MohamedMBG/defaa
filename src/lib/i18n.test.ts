import { describe, expect, it } from "vitest";
import { ar, fr, interpolate } from "./i18n";

describe("interpolate", () => {
  it("returns the template unchanged when no params are given", () => {
    expect(interpolate("Aucun résultat")).toBe("Aucun résultat");
  });

  it("replaces {token} placeholders with provided values", () => {
    expect(interpolate("{shown} sur {total}", { shown: 3, total: 12 })).toBe("3 sur 12");
  });

  it("leaves unknown placeholders untouched", () => {
    expect(interpolate("Dossier {ref}", { other: "x" })).toBe("Dossier {ref}");
  });

  it("coerces numeric values to strings", () => {
    expect(interpolate("{n}", { n: 0 })).toBe("0");
  });
});

describe("catalogue parity (fr ⇄ ar)", () => {
  const frKeys = Object.keys(fr).sort();
  const arKeys = Object.keys(ar).sort();

  it("Arabic covers exactly the same keys as French", () => {
    expect(arKeys).toEqual(frKeys);
  });

  it("no French value is empty", () => {
    const empty = frKeys.filter((k) => fr[k].trim() === "");
    expect(empty).toEqual([]);
  });

  it("no Arabic value is empty", () => {
    const empty = arKeys.filter((k) => ar[k].trim() === "");
    expect(empty).toEqual([]);
  });

  it("every {token} in a French message also appears in its Arabic counterpart", () => {
    const tokensOf = (s: string) => (s.match(/\{(\w+)\}/g) ?? []).sort();
    const mismatched = frKeys.filter(
      (k) => tokensOf(fr[k]).join(",") !== tokensOf(ar[k] ?? "").join(","),
    );
    expect(mismatched).toEqual([]);
  });
});
