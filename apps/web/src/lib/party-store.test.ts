import type { AuthzSubject } from "@dossier-calm/contracts";
import { beforeEach, describe, expect, it } from "vitest";

import { dossiers } from "./mock-data";
import { validatePartyForm, emptyPartyForm } from "./party-form-values";
import { identifierFor } from "./party-labels";
import {
  accessibleDossierCount,
  createParty,
  duplicateCandidates,
  casePartiesForDossier,
  linkPartyToDossier,
  listParties,
  partyDetail,
  resetPartyStore,
  unlinkPartyFromDossier,
  updateCaseParty,
  updateParty,
} from "./party-store";

// The الأطراف data layer: search/pagination, per-dossier disclosure filtering,
// and the party/case-party separation. These are the rules the screens depend on,
// so they are tested here rather than through the DOM.

const subject = (
  accessMode: AuthzSubject["accessMode"],
  permissions: string[] = ["party.view", "party.manage"],
): AuthzSubject => ({
  membershipStatus: "ACTIVE",
  accessMode,
  permissions: new Set(permissions) as AuthzSubject["permissions"],
});

/** A lawyer who may open any non-restricted file. */
const lawyer = subject("ALL_NON_RESTRICTED");
/** An assistant confined to explicitly selected files — none, here. */
const restrictedAssistant = subject("SELECTED_ONLY");

const page = (over: Partial<Parameters<typeof listParties>[0]> = {}) =>
  listParties({ page: 1, pageSize: 25, ...over });

beforeEach(() => resetPartyStore());

describe("party search and pagination", () => {
  it("returns a bounded page rather than the whole table", () => {
    const first = page({ pageSize: 3 });
    expect(first.items).toHaveLength(3);
    expect(first.total).toBeGreaterThan(3);
    expect(first.pages).toBeGreaterThan(1);
  });

  it("walks pages without repeating a party", () => {
    const first = page({ pageSize: 4, page: 1 });
    const second = page({ pageSize: 4, page: 2 });
    const overlap = first.items.filter((p) => second.items.some((q) => q.id === p.id));
    expect(overlap).toEqual([]);
  });

  it("clamps a page past the end instead of returning nothing usable", () => {
    const result = page({ pageSize: 5, page: 99 });
    expect(result.page).toBe(result.pages);
    expect(result.items.length).toBeGreaterThan(0);
  });

  it("searches by name, tolerating Arabic spelling variation", () => {
    // Stored as فاطمة; a clerk types فاطمه.
    const found = page({ search: "فاطمه الزهراء" });
    expect(found.items.map((p) => p.displayName)).toContain("فاطمة الزهراء العمراني");
  });

  it("searches by CIN, commercial registration, and phone", () => {
    expect(page({ search: "CD778213" }).items[0]?.displayName).toBe("محمد العلوي");
    expect(page({ search: "RC 112340" }).items[0]?.displayName).toBe("شركة أطلس للاستيراد");
    // Digits are matched as a substring of the stored number, spacing ignored —
    // the same behaviour as the API's `phone contains` filter.
    expect(page({ search: "661223344" }).total).toBeGreaterThan(0);
  });

  it("filters by party type", () => {
    const people = page({ type: "PERSON" });
    expect(people.items.every((p) => p.type === "PERSON")).toBe(true);
    const admins = page({ type: "ADMINISTRATION" });
    expect(admins.items.every((p) => p.type === "ADMINISTRATION")).toBe(true);
    expect(admins.total).toBeGreaterThan(0);
  });

  it("reports no results for an unmatched search", () => {
    const result = page({ search: "لا-يوجد-هذا-الطرف" });
    expect(result.items).toEqual([]);
    expect(result.total).toBe(0);
  });
});

describe("party creation and editing", () => {
  it("creates a person and a legal entity", () => {
    const person = validatePartyForm({
      ...emptyPartyForm,
      type: "PERSON",
      displayName: "سعاد بنعمر",
      nationalId: "XY998877",
    });
    expect(person.input).not.toBeNull();
    const created = createParty(person.input!);
    expect(created.party.type).toBe("PERSON");
    expect(page({ search: "سعاد بنعمر" }).total).toBe(1);

    const company = validatePartyForm({
      ...emptyPartyForm,
      type: "COMPANY",
      displayName: "شركة النخيل",
      registrationNumber: "RC 55010",
      legalRepresentative: "ياسين الحداد",
    });
    expect(company.input).not.toBeNull();
    expect(createParty(company.input!).party.registrationNumber).toBe("RC 55010");
  });

  it("rejects a name-less party and an identifier that does not fit the type", () => {
    expect(
      validatePartyForm({ ...emptyPartyForm, displayName: "   " }).errors.displayName,
    ).toBeDefined();

    const badEmail = validatePartyForm({
      ...emptyPartyForm,
      displayName: "طرف",
      email: "not-an-email",
    });
    expect(badEmail.input).toBeNull();
    expect(badEmail.errors.email).toBeDefined();
  });

  it("chooses the identifier that matches the party type", () => {
    expect(identifierFor({ type: "PERSON", nationalId: "AB1", registrationNumber: "RC1" })).toBe(
      "AB1",
    );
    expect(identifierFor({ type: "COMPANY", nationalId: "AB1", registrationNumber: "RC1" })).toBe(
      "RC1",
    );
  });

  it("updates global identity without touching any case role", () => {
    const before = casePartiesForDossier("CIV-2026-0135").find((cp) => cp.partyId === "pt1")!;
    updateParty("pt1", { city: "الرباط", phone: "+212 6 00 00 00 00" });

    const after = casePartiesForDossier("CIV-2026-0135").find((cp) => cp.partyId === "pt1")!;
    expect(after.party.city).toBe("الرباط");
    expect(after.role).toBe(before.role);
    expect(after.isFirmClient).toBe(before.isFirmClient);
  });

  it("flags a likely duplicate without blocking the record", () => {
    const signals = duplicateCandidates({
      displayName: "محمد العلوي",
      nationalId: "CD778213",
    });
    expect(signals[0]).toEqual({ partyId: "pt5", reason: "NATIONAL_ID" });

    // A same-name party is still creatable — names are not unique.
    const created = createParty({ type: "PERSON", displayName: "محمد العلوي" });
    expect(created.party.id).toBeDefined();
    expect(created.duplicates.map((d) => d.reason)).toContain("NORMALIZED_NAME");
  });
});

describe("linking parties to a file", () => {
  it("lists a file's parties with the firm's own client first", () => {
    const links = casePartiesForDossier("CIV-2026-0135");
    expect(links).toHaveLength(3);
    expect(links[0].isFirmClient).toBe(true);
    expect(links.map((l) => l.role)).toContain("DEFENDANT");
  });

  it("supports many parties and many roles in one file", () => {
    // Two plaintiffs, an intervening administration: an ordinary file.
    linkPartyToDossier("CON-2026-0188", {
      partyId: "pt1",
      role: "PLAINTIFF",
      isFirmClient: true,
    });
    linkPartyToDossier("CON-2026-0188", {
      partyId: "pt5",
      role: "PLAINTIFF",
      isFirmClient: true,
    });
    linkPartyToDossier("CON-2026-0188", {
      partyId: "pt8",
      role: "INTERVENING_PARTY",
      isFirmClient: false,
    });

    const links = casePartiesForDossier("CON-2026-0188");
    expect(links).toHaveLength(3);
    expect(links.filter((l) => l.role === "PLAINTIFF")).toHaveLength(2);
  });

  it("lets one party hold two different roles in the same file", () => {
    linkPartyToDossier("CON-2026-0188", {
      partyId: "pt5",
      role: "PLAINTIFF",
      isFirmClient: false,
    });
    linkPartyToDossier("CON-2026-0188", {
      partyId: "pt5",
      role: "CIVIL_RESPONSIBLE_PARTY",
      isFirmClient: false,
    });
    expect(casePartiesForDossier("CON-2026-0188")).toHaveLength(2);
  });

  it("re-linking the same role updates the link instead of duplicating it", () => {
    const first = linkPartyToDossier("CON-2026-0188", {
      partyId: "pt5",
      role: "DEFENDANT",
      isFirmClient: false,
    });
    const again = linkPartyToDossier("CON-2026-0188", {
      partyId: "pt5",
      role: "DEFENDANT",
      isFirmClient: true,
    });
    expect(again.id).toBe(first.id);
    expect(casePartiesForDossier("CON-2026-0188")).toHaveLength(1);
    expect(again.isFirmClient).toBe(true);
  });

  it("marks موكل المكتب independently of the legal role", () => {
    // The firm's client is the plaintiff in one file...
    expect(casePartiesForDossier("CIV-2026-0135").find((l) => l.isFirmClient)?.role).toBe(
      "PLAINTIFF",
    );
    // ...and the accused in another.
    expect(casePartiesForDossier("PEN-2026-0023").find((l) => l.isFirmClient)?.role).toBe(
      "ACCUSED",
    );
  });

  it("changes a role and the firm-client flag on the link only", () => {
    const link = casePartiesForDossier("CIV-2026-0135").find((l) => l.role === "DEFENDANT")!;
    const updated = updateCaseParty(link.id, { role: "RESPONDENT", isFirmClient: true })!;

    expect(updated.role).toBe("RESPONDENT");
    expect(updated.isFirmClient).toBe(true);
    // The party's identity is untouched by a role change.
    expect(updated.party.displayName).toBe(link.party.displayName);
  });

  it("keeps a free-text role label only while the role is OTHER", () => {
    const link = linkPartyToDossier("CON-2026-0188", {
      partyId: "pt5",
      role: "OTHER",
      roleLabel: "الخبير المنتدب",
      isFirmClient: false,
    });
    expect(link.roleLabel).toBe("الخبير المنتدب");

    const renamed = updateCaseParty(link.id, { role: "DEFENDANT" })!;
    expect(renamed.roleLabel).toBeUndefined();
  });

  it("unlinking removes the party from the file but never deletes the party", () => {
    const link = casePartiesForDossier("CIV-2026-0135").find((l) => l.role === "DEFENDANT")!;
    expect(unlinkPartyFromDossier(link.id)).toBe(true);

    expect(casePartiesForDossier("CIV-2026-0135").some((l) => l.id === link.id)).toBe(false);
    // The party record survives and is still searchable.
    expect(page({ search: link.party.displayName }).total).toBe(1);
    expect(partyDetail(link.partyId)).not.toBeNull();
  });
});

describe("per-file disclosure", () => {
  const confidential = dossiers.filter((d) => d.confidential).map((d) => d.ref);

  it("hides a confidential file's involvement from a lawyer without an explicit allow", () => {
    // pt5 is in COM-2026-0219 (ordinary) and FAM-2026-0051 (confidential).
    const detail = partyDetail("pt5", lawyer)!;
    const refs = detail.dossiers.map((d) => d.dossier.ref);

    expect(refs).toContain("COM-2026-0219");
    for (const ref of confidential) expect(refs).not.toContain(ref);
  });

  it("counts only the files the viewer may open", () => {
    // A count that included the hidden file would disclose it just as surely.
    expect(accessibleDossierCount("pt5", lawyer)).toBe(1);
    // pt10 appears ONLY in a confidential file: nothing at all, not "1 hidden".
    expect(accessibleDossierCount("pt10", lawyer)).toBe(0);
    expect(partyDetail("pt10", lawyer)!.dossiers).toEqual([]);
  });

  it("shows nothing to a member whose access mode selects no file", () => {
    const detail = partyDetail("pt5", restrictedAssistant)!;
    expect(detail.dossiers).toEqual([]);
    expect(accessibleDossierCount("pt5", restrictedAssistant)).toBe(0);
    // The party itself is still readable — only its involvements are filtered.
    expect(detail.party.displayName).toBe("محمد العلوي");
  });

  it("still resolves the party record for an unknown id as absent", () => {
    expect(partyDetail("does-not-exist")).toBeNull();
  });
});
