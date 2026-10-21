import { describe, expect, it } from "vitest";

import {
  PARTY_PAGE_SIZE_MAX,
  PARTY_ROLES,
  PARTY_ROLE_LABELS_AR,
  casePartyCreateSchema,
  casePartyUpdateSchema,
  isEntityPartyType,
  normalizePartyName,
  partyCreateSchema,
  partyListQuerySchema,
  partyUpdateSchema,
  validatePartyUpdateForType,
} from "./parties.js";

describe("normalizePartyName", () => {
  it("folds the Arabic letter variants Moroccan records spell inconsistently", () => {
    // أ / إ / آ → ا, ة → ه, ى → ي: the same person, four spellings.
    expect(normalizePartyName("أحمد")).toBe(normalizePartyName("احمد"));
    expect(normalizePartyName("إدريس")).toBe(normalizePartyName("ادريس"));
    expect(normalizePartyName("فاطمة")).toBe(normalizePartyName("فاطمه"));
    expect(normalizePartyName("مصطفى")).toBe(normalizePartyName("مصطفي"));
  });

  it("strips diacritics and tatweel", () => {
    expect(normalizePartyName("مُحَمَّد")).toBe(normalizePartyName("محمد"));
    expect(normalizePartyName("محـــمد")).toBe(normalizePartyName("محمد"));
  });

  it("collapses whitespace, punctuation, and case", () => {
    expect(normalizePartyName("  Société   Al-Amal  ")).toBe("société al amal");
  });

  it("keeps genuinely different names apart", () => {
    expect(normalizePartyName("محمد العلوي")).not.toBe(normalizePartyName("محمد العلمي"));
  });
});

describe("party type classification", () => {
  it("treats companies, associations, and administrations as legal entities", () => {
    expect(isEntityPartyType("COMPANY")).toBe(true);
    expect(isEntityPartyType("ORGANIZATION")).toBe(true);
    expect(isEntityPartyType("ADMINISTRATION")).toBe(true);
    expect(isEntityPartyType("PERSON")).toBe(false);
  });
});

describe("partyCreateSchema", () => {
  it("accepts a person known only by name", () => {
    // An opposing party first met through a filing often has no other detail.
    const parsed = partyCreateSchema.safeParse({ type: "PERSON", displayName: "محمد العلوي" });
    expect(parsed.success).toBe(true);
  });

  it("accepts a person with a CIN", () => {
    const parsed = partyCreateSchema.safeParse({
      type: "PERSON",
      displayName: "محمد العلوي",
      nationalId: "AB123456",
      city: "الدار البيضاء",
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts a company with RC and ICE but no CIN", () => {
    const parsed = partyCreateSchema.safeParse({
      type: "COMPANY",
      displayName: "شركة الأمل",
      registrationNumber: "RC-12345",
      iceNumber: "001234567000089",
      legalRepresentative: "أمين بنعلي",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects a commercial registration on a person", () => {
    const parsed = partyCreateSchema.safeParse({
      type: "PERSON",
      displayName: "محمد العلوي",
      registrationNumber: "RC-12345",
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((i) => i.path[0])).toContain("registrationNumber");
  });

  it("rejects a national identity number on a company", () => {
    const parsed = partyCreateSchema.safeParse({
      type: "COMPANY",
      displayName: "شركة الأمل",
      nationalId: "AB123456",
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((i) => i.path[0])).toContain("nationalId");
  });

  it("rejects an unknown party type", () => {
    expect(partyCreateSchema.safeParse({ type: "BAILIFF", displayName: "x" }).success).toBe(false);
  });

  it("rejects an empty name and unknown fields", () => {
    expect(partyCreateSchema.safeParse({ type: "PERSON", displayName: "  " }).success).toBe(false);
    expect(
      partyCreateSchema.safeParse({ type: "PERSON", displayName: "x", cabinetId: "sneaky" })
        .success,
    ).toBe(false);
  });

  it("does not accept a legal role — a role belongs to a case, not an identity", () => {
    const parsed = partyCreateSchema.safeParse({
      type: "PERSON",
      displayName: "محمد العلوي",
      role: "DEFENDANT",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("partyUpdateSchema", () => {
  it("requires at least one field", () => {
    expect(partyUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("cannot change the party type", () => {
    expect(partyUpdateSchema.safeParse({ type: "COMPANY" }).success).toBe(false);
  });

  it("cannot reach a case-specific role", () => {
    expect(partyUpdateSchema.safeParse({ role: "APPELLANT" }).success).toBe(false);
    expect(partyUpdateSchema.safeParse({ isFirmClient: true }).success).toBe(false);
  });

  it("validates identifiers against the party's stored type", () => {
    expect(validatePartyUpdateForType("PERSON", { city: "الرباط" }).valid).toBe(true);
    expect(validatePartyUpdateForType("PERSON", { registrationNumber: "RC-1" }).valid).toBe(false);
    expect(validatePartyUpdateForType("COMPANY", { nationalId: "AB1" }).valid).toBe(false);
    expect(validatePartyUpdateForType("COMPANY", { iceNumber: "0012" }).valid).toBe(true);
  });
});

describe("casePartyCreateSchema", () => {
  it("links a party with a case-specific role and defaults isFirmClient to false", () => {
    const parsed = casePartyCreateSchema.safeParse({
      partyId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
      role: "DEFENDANT",
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.isFirmClient).toBe(false);
  });

  it("marks the firm's client explicitly rather than inferring it from the role", () => {
    // شركة الأمل is the firm's client AND the plaintiff here; in the next matter
    // the firm's client is the defendant. The flag is independent of the role.
    const asPlaintiff = casePartyCreateSchema.safeParse({
      partyId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
      role: "PLAINTIFF",
      isFirmClient: true,
    });
    const asDefendant = casePartyCreateSchema.safeParse({
      partyId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
      role: "DEFENDANT",
      isFirmClient: true,
    });
    expect(asPlaintiff.success && asPlaintiff.data.isFirmClient).toBe(true);
    expect(asDefendant.success && asDefendant.data.isFirmClient).toBe(true);
  });

  it("allows a free-text role label only with role OTHER", () => {
    const withOther = casePartyCreateSchema.safeParse({
      partyId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
      role: "OTHER",
      roleLabel: "الخبير المنتدب",
    });
    expect(withOther.success).toBe(true);

    const withNamedRole = casePartyCreateSchema.safeParse({
      partyId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
      role: "DEFENDANT",
      roleLabel: "الخبير المنتدب",
    });
    expect(withNamedRole.success).toBe(false);
  });

  it("rejects a client-supplied dossier or cabinet in the body", () => {
    const parsed = casePartyCreateSchema.safeParse({
      partyId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
      role: "DEFENDANT",
      dossierId: "3f2504e0-4f89-11d3-9a0c-0305e82c3302",
    });
    expect(parsed.success).toBe(false);
  });

  it("covers the civil, appeal, administrative, and criminal role vocabularies", () => {
    for (const role of [
      "PLAINTIFF",
      "DEFENDANT",
      "APPELLANT",
      "RESPONDENT",
      "APPLICANT",
      "RESPONDING_PARTY",
      "COMPLAINANT",
      "ACCUSED",
      "VICTIM",
      "INTERVENING_PARTY",
      "CIVIL_RESPONSIBLE_PARTY",
    ]) {
      const parsed = casePartyCreateSchema.safeParse({
        partyId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
        role,
      });
      expect(parsed.success, role).toBe(true);
    }
  });
});

describe("casePartyUpdateSchema", () => {
  it("requires at least one field", () => {
    expect(casePartyUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("changes only case-specific data, never the party identity or its target", () => {
    expect(casePartyUpdateSchema.safeParse({ role: "APPELLANT" }).success).toBe(true);
    expect(casePartyUpdateSchema.safeParse({ displayName: "x" }).success).toBe(false);
    expect(
      casePartyUpdateSchema.safeParse({ partyId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301" }).success,
    ).toBe(false);
  });
});

describe("partyListQuerySchema", () => {
  it("defaults to a bounded first page", () => {
    const parsed = partyListQuerySchema.parse({});
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBeLessThanOrEqual(PARTY_PAGE_SIZE_MAX);
  });

  it("refuses an unbounded page size", () => {
    expect(partyListQuerySchema.safeParse({ pageSize: 100000 }).success).toBe(false);
    expect(partyListQuerySchema.safeParse({ pageSize: 0 }).success).toBe(false);
    expect(partyListQuerySchema.safeParse({ page: 0 }).success).toBe(false);
  });

  it("coerces query-string numbers", () => {
    expect(partyListQuerySchema.parse({ page: "3", pageSize: "10" })).toMatchObject({
      page: 3,
      pageSize: 10,
    });
  });

  it("reads the isClient query-string literals as booleans", () => {
    expect(partyListQuerySchema.parse({ isClient: "true" }).isClient).toBe(true);
    // The trap `z.coerce.boolean` falls into: "false" is a non-empty string.
    expect(partyListQuerySchema.parse({ isClient: "false" }).isClient).toBe(false);
  });

  it("leaves isClient undefined when the filter is absent", () => {
    const parsed = partyListQuerySchema.parse({});
    expect(parsed.isClient).toBeUndefined();
    expect("isClient" in parsed).toBe(false);
  });

  it("refuses any other isClient value rather than guessing", () => {
    for (const value of ["", "1", "0", "yes", "TRUE", "False", true, false]) {
      expect(partyListQuerySchema.safeParse({ isClient: value }).success).toBe(false);
    }
  });
});

describe("PARTY_ROLE_LABELS_AR", () => {
  it("names every role, so a generated document can never print a raw enum", () => {
    for (const role of PARTY_ROLES) {
      expect(PARTY_ROLE_LABELS_AR[role]).toBeTruthy();
    }
    expect(Object.keys(PARTY_ROLE_LABELS_AR)).toHaveLength(PARTY_ROLES.length);
  });
});
