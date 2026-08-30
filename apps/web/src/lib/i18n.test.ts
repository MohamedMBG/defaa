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
    // MOWAKIL is the Latin half of the brand lockup and stays Latin by design,
    // and the email placeholder is a sample address, not prose.
    const allowed = new Set([
      "app.brand.latin",
      "deadline.field.emails.placeholder",
      "settings.identity.ice",
      "party.field.iceNumber",
      "party.duplicate.ICE",
      "documents.dialog.drophint",
      "documents.dialog.error.type",
      "document.error.fileType",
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

  /**
   * الموكل (the person the firm represents) and الطرف (someone the client's
   * matter is against or with) are two business concepts, and the catalogue is
   * the one place the whole product reads its words from. These assertions pin
   * the vocabulary so a later edit cannot quietly collapse them.
   */
  describe("الموكل and الطرف stay distinct", () => {
    it("names the client sections الموكل / الموكلون", () => {
      expect(ar["nav.clients"]).toBe("الموكلون");
      expect(ar["clients.title"]).toBe("الموكلون");
      expect(ar["client.new.title"]).toBe("إضافة موكل");
      expect(ar["client.section.info"]).toBe("معلومات الموكل");
      expect(ar["client.section.dossiers"]).toBe("ملفات الموكل");
      expect(ar["dossierClient.title"]).toBe("الموكل");
    });

    it("names the party sections الأطراف / طرف", () => {
      expect(ar["nav.parties"]).toBe("الأطراف");
      expect(ar["parties.title"]).toBe("الأطراف");
      expect(ar["parties.add"]).toBe("إضافة طرف");
      expect(ar["party.section.info"]).toBe("معلومات الطرف");
      expect(ar["party.section.dossiers"]).toBe("الملفات المرتبطة");
      expect(ar["caseParties.title"]).toBe("الأطراف");
      expect(ar["caseParties.add"]).toBe("ربط طرف بالملف");
    });

    it("never calls the firm's client a طرف on the client screens", () => {
      const clientKeys = keys.filter((k) => k.startsWith("clients.") || k.startsWith("client."));
      // Registering a client is the one flow where both words belong: a client
      // is a relationship pointing at a party identity (ADR 0013), so its copy
      // has to name the party being registered. Nothing else on the client
      // screens may call the firm's client a طرف.
      const registrationFlow = new Set([
        "client.error.alreadyClient",
        "client.error.partyRequired",
      ]);
      const conflated = clientKeys.filter(
        (k) =>
          !k.startsWith("client.new.") && !registrationFlow.has(k) && /طرف|الأطراف/.test(ar[k]),
      );
      expect(conflated).toEqual([]);
    });

    it("never calls a party a موكل on the party screens", () => {
      const partyKeys = keys.filter((k) => k.startsWith("parties.") || k.startsWith("party."));
      // The parties list explains what a party is NOT, which requires the word.
      const allowed = new Set(["parties.subtitle", "parties.empty.desc"]);
      const conflated = partyKeys.filter((k) => !allowed.has(k) && /موكل/.test(ar[k]));
      expect(conflated).toEqual([]);
    });

    it("keeps موكل المكتب as the only wording for the firm-client marker", () => {
      expect(ar["caseParties.firmClient"]).toBe("موكل المكتب");
      expect(ar["caseParties.field.firmClient"]).toBe("موكل المكتب");
    });
  });
});
