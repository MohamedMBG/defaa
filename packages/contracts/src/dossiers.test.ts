import { describe, expect, it } from "vitest";

import {
  DOSSIER_INTAKE_PARTIES_MAX,
  DOSSIER_PAGE_SIZE_DEFAULT,
  DOSSIER_PAGE_SIZE_MAX,
  dossierAssignmentCreateSchema,
  dossierCreateSchema,
  dossierListQuerySchema,
  dossierStatusSchema,
  dossierUpdateSchema,
  updateChangesRestriction,
} from "./dossiers.js";

// الملف contracts: what the API accepts before a dossier ever reaches the
// database. Every case here is a request a client can actually send.

const CLIENT_ID = "22222222-2222-4222-8222-222222222222";

const PARTY_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_PARTY_ID = "44444444-4444-4444-8444-444444444444";

/**
 * A file is opened FOR a client, so `client` is part of every minimal create.
 * It names الموكل — the party the firm represents — and the legal role they hold
 * in this one matter. The other parties of the matter may be named in the same
 * payload (`parties`) and are optional.
 */
const minimal = {
  internalReference: "2026/001",
  title: "نزاع كراء تجاري",
  client: { clientId: CLIENT_ID, role: "PLAINTIFF" },
};

describe("dossierCreateSchema", () => {
  it("requires the client the file is opened for", () => {
    const { client: _client, ...withoutClient } = minimal;
    const result = dossierCreateSchema.safeParse(withoutClient);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path[0])).toContain("client");
    }
  });

  it("names the client by an existing party id", () => {
    // الطرف ≠ الموكل still holds: the server registers that party as a client
    // (or reuses its client row) in the same transaction as the dossier.
    const parsed = dossierCreateSchema.parse({
      ...minimal,
      client: { partyId: PARTY_ID, role: "PLAINTIFF" },
    });

    expect(parsed.client.partyId).toBe(PARTY_ID);
    expect(parsed.client.clientId).toBeUndefined();
  });

  it("names the client by a brand-new identity typed at intake", () => {
    const parsed = dossierCreateSchema.parse({
      ...minimal,
      client: { party: { type: "PERSON", displayName: "موكل تجريبي" }, role: "DEFENDANT" },
    });

    expect(parsed.client.party?.displayName).toBe("موكل تجريبي");
  });

  it("requires exactly one way of naming the client", () => {
    const none = dossierCreateSchema.safeParse({ ...minimal, client: { role: "PLAINTIFF" } });
    expect(none.success).toBe(false);
    if (!none.success) {
      expect(none.error.issues.map((issue) => issue.path)).toContainEqual(["client", "clientId"]);
    }

    for (const client of [
      { clientId: CLIENT_ID, partyId: PARTY_ID, role: "PLAINTIFF" },
      { clientId: CLIENT_ID, party: { type: "PERSON", displayName: "س" }, role: "PLAINTIFF" },
      { partyId: PARTY_ID, party: { type: "PERSON", displayName: "س" }, role: "PLAINTIFF" },
    ]) {
      const result = dossierCreateSchema.safeParse({ ...minimal, client });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.map((issue) => issue.path)).toContainEqual([
          "client",
          "clientId",
        ]);
      }
    }
  });

  it("validates a new client identity with the party rules", () => {
    // A person carries no RC: the same identifier rule as POST /parties.
    const result = dossierCreateSchema.safeParse({
      ...minimal,
      client: {
        party: { type: "PERSON", displayName: "س", registrationNumber: "RC 1" },
        role: "PLAINTIFF",
      },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path)).toContainEqual([
        "client",
        "party",
        "registrationNumber",
      ]);
    }
  });

  it("keeps the role-label rule on the client", () => {
    expect(
      dossierCreateSchema.safeParse({
        ...minimal,
        client: { clientId: CLIENT_ID, role: "PLAINTIFF", roleLabel: "صفة" },
      }).success,
    ).toBe(false);
    expect(
      dossierCreateSchema.safeParse({
        ...minimal,
        client: { clientId: CLIENT_ID, role: "OTHER", roleLabel: "صفة" },
      }).success,
    ).toBe(true);
  });

  it("requires the client's legal role in this file", () => {
    // The firm acts for the plaintiff in one matter and the defendant in the
    // next, so the role is per file and never inferred.
    const result = dossierCreateSchema.safeParse({
      ...minimal,
      client: { clientId: CLIENT_ID },
    });

    expect(result.success).toBe(false);
  });

  it("names the other parties in the same payload, existing or new", () => {
    const parsed = dossierCreateSchema.parse({
      ...minimal,
      parties: [
        { partyId: PARTY_ID, role: "DEFENDANT" },
        {
          party: { type: "COMPANY", displayName: "شركة تجريبية", registrationNumber: "RC 9" },
          role: "OTHER",
          roleLabel: "مسؤول مدني",
          notes: "ملاحظة",
        },
      ],
    });

    expect(parsed.parties).toHaveLength(2);
    expect(parsed.parties[0]?.partyId).toBe(PARTY_ID);
    expect(parsed.parties[1]?.party?.type).toBe("COMPANY");
  });

  it("requires exactly one way of naming each further party", () => {
    for (const entry of [
      { role: "DEFENDANT" },
      { partyId: PARTY_ID, party: { type: "PERSON", displayName: "س" }, role: "DEFENDANT" },
    ]) {
      const result = dossierCreateSchema.safeParse({ ...minimal, parties: [entry] });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.map((issue) => issue.path)).toContainEqual([
          "parties",
          0,
          "partyId",
        ]);
      }
    }
  });

  it("never lets a further party claim the firm-client flag or a client id", () => {
    // The firm's client is `client`; the party list is written with
    // isFirmClient = false and has no way to say otherwise.
    for (const extra of [{ isFirmClient: true }, { clientId: CLIENT_ID }]) {
      expect(
        dossierCreateSchema.safeParse({
          ...minimal,
          parties: [{ partyId: PARTY_ID, role: "DEFENDANT", ...extra }],
        }).success,
      ).toBe(false);
    }
  });

  it("keeps the role-label rule on each further party", () => {
    const result = dossierCreateSchema.safeParse({
      ...minimal,
      parties: [{ partyId: PARTY_ID, role: "DEFENDANT", roleLabel: "صفة" }],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path)).toContainEqual([
        "parties",
        0,
        "roleLabel",
      ]);
    }
  });

  it("refuses the same existing party twice in one intake", () => {
    const twiceInList = dossierCreateSchema.safeParse({
      ...minimal,
      parties: [
        { partyId: PARTY_ID, role: "DEFENDANT" },
        { partyId: OTHER_PARTY_ID, role: "DEFENDANT" },
        { partyId: PARTY_ID, role: "CIVIL_RESPONSIBLE_PARTY" },
      ],
    });
    expect(twiceInList.success).toBe(false);
    if (!twiceInList.success) {
      expect(twiceInList.error.issues.map((issue) => issue.path)).toEqual([
        ["parties", 2, "partyId"],
      ]);
    }

    const clientAgain = dossierCreateSchema.safeParse({
      ...minimal,
      client: { partyId: PARTY_ID, role: "PLAINTIFF" },
      parties: [{ partyId: PARTY_ID, role: "DEFENDANT" }],
    });
    expect(clientAgain.success).toBe(false);
    if (!clientAgain.success) {
      expect(clientAgain.error.issues.map((issue) => issue.path)).toEqual([
        ["parties", 0, "partyId"],
      ]);
    }
  });

  it("allows two new identities that happen to share a name", () => {
    // Names are not identities; duplicate detection is advisory (parties.ts).
    const result = dossierCreateSchema.safeParse({
      ...minimal,
      parties: [
        { party: { type: "PERSON", displayName: "س" }, role: "DEFENDANT" },
        { party: { type: "PERSON", displayName: "س" }, role: "DEFENDANT" },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("bounds the number of parties named at intake", () => {
    const entry = (i: number) => ({
      party: { type: "PERSON", displayName: `طرف ${i}` },
      role: "DEFENDANT",
    });
    const atMax = Array.from({ length: DOSSIER_INTAKE_PARTIES_MAX }, (_, i) => entry(i));
    expect(dossierCreateSchema.safeParse({ ...minimal, parties: atMax }).success).toBe(true);
    expect(
      dossierCreateSchema.safeParse({ ...minimal, parties: [...atMax, entry(99)] }).success,
    ).toBe(false);
  });

  it("accepts a minimal dossier and applies the documented defaults", () => {
    const parsed = dossierCreateSchema.parse(minimal);

    expect(parsed.category).toBe("OTHER");
    expect(parsed.stage).toBe("INTAKE");
    expect(parsed.status).toBe("DRAFT");
    expect(parsed.isRestricted).toBe(false);
    expect(parsed.parties).toEqual([]);
  });

  it("accepts a fully specified dossier", () => {
    const parsed = dossierCreateSchema.parse({
      ...minimal,
      courtReference: "1234/2026/8",
      category: "COMMERCIAL",
      stage: "PLEADING",
      status: "ACTIVE",
      court: "المحكمة التجارية بالدار البيضاء",
      city: "الدار البيضاء",
      chamber: "الغرفة الأولى",
      openedAt: "2026-02-01T00:00:00.000Z",
      nextActionText: "إيداع المذكرة الجوابية",
      nextActionAt: "2026-03-01T00:00:00.000Z",
      isRestricted: true,
      notes: "ملاحظات داخلية",
    });

    expect(parsed.openedAt).toBeInstanceOf(Date);
    expect(parsed.isRestricted).toBe(true);
  });

  it("rejects an unknown status", () => {
    const result = dossierCreateSchema.safeParse({ ...minimal, status: "PENDING" });
    expect(result.success).toBe(false);
  });

  it("refuses to create a dossier already ARCHIVED", () => {
    // Archiving stamps archivedAt in the same write (DELETE /dossiers/:id); a
    // create that set the status alone would violate the database CHECK.
    const result = dossierCreateSchema.safeParse({ ...minimal, status: "ARCHIVED" });
    expect(result.success).toBe(false);
  });

  it("rejects unknown fields instead of silently dropping them", () => {
    const result = dossierCreateSchema.safeParse({
      ...minimal,
      cabinetId: "11111111-1111-4111-8111-111111111111",
      archivedAt: "2026-01-01T00:00:00.000Z",
      version: 99,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const rejected = result.error.issues.flatMap((issue) =>
        issue.code === "unrecognized_keys" ? issue.keys : [],
      );
      expect(rejected).toEqual(expect.arrayContaining(["cabinetId", "archivedAt", "version"]));
    }
  });

  it("rejects an unparseable date", () => {
    const result = dossierCreateSchema.safeParse({ ...minimal, openedAt: "not-a-date" });
    expect(result.success).toBe(false);
  });

  it("rejects a next-action date with no next action", () => {
    const result = dossierCreateSchema.safeParse({
      ...minimal,
      nextActionAt: "2026-03-01T00:00:00.000Z",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(["nextActionText"]);
    }
  });

  it("rejects a next action scheduled before the dossier was opened", () => {
    const result = dossierCreateSchema.safeParse({
      ...minimal,
      openedAt: "2026-05-01T00:00:00.000Z",
      nextActionText: "إيداع المقال",
      nextActionAt: "2026-04-01T00:00:00.000Z",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(["nextActionAt"]);
    }
  });

  it("rejects an empty or oversized reference", () => {
    expect(dossierCreateSchema.safeParse({ ...minimal, internalReference: "  " }).success).toBe(
      false,
    );
    expect(
      dossierCreateSchema.safeParse({ ...minimal, internalReference: "x".repeat(65) }).success,
    ).toBe(false);
  });

  it("allows both references to be omitted when creating a dossier", () => {
    const withoutReferences = {
      ...minimal,
      internalReference: undefined,
      courtReference: undefined,
    };
    expect(dossierCreateSchema.safeParse(withoutReferences).success).toBe(true);
  });
});

describe("dossierUpdateSchema", () => {
  it("accepts a single-field update", () => {
    expect(dossierUpdateSchema.parse({ stage: "APPEAL" })).toEqual({ stage: "APPEAL" });
  });

  it("rejects an empty update", () => {
    expect(dossierUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("cannot archive through an update", () => {
    expect(dossierUpdateSchema.safeParse({ status: "ARCHIVED" }).success).toBe(false);
  });

  it("cannot reach archive, audit, or tenant columns", () => {
    for (const field of ["cabinetId", "archivedAt", "archivedBy", "version", "createdBy"]) {
      expect(dossierUpdateSchema.safeParse({ [field]: "x" }).success).toBe(false);
    }
  });

  it("cannot reach the parties involved", () => {
    // A party's legal role is only reachable through casePartyUpdateSchema, so
    // correcting a court name can never rewrite who is مدعى عليه.
    expect(dossierUpdateSchema.safeParse({ title: "t", role: "DEFENDANT" }).success).toBe(false);
    expect(dossierUpdateSchema.safeParse({ title: "t", parties: [] }).success).toBe(false);
  });

  it("still requires the action behind a next-action date", () => {
    expect(
      dossierUpdateSchema.safeParse({ nextActionAt: "2026-03-01T00:00:00.000Z" }).success,
    ).toBe(false);
    expect(
      dossierUpdateSchema.safeParse({
        nextActionAt: "2026-03-01T00:00:00.000Z",
        nextActionText: "إيداع المذكرة",
      }).success,
    ).toBe(true);
  });

  it("clears an optional detail with null", () => {
    const cleared = {
      courtReference: null,
      court: null,
      city: null,
      chamber: null,
      notes: null,
      openedAt: null,
    };
    // null must survive parsing as null — a coerced date would turn it into 1970.
    expect(dossierUpdateSchema.parse(cleared)).toEqual(cleared);
  });

  it("never clears the internal reference or the title", () => {
    expect(dossierUpdateSchema.safeParse({ internalReference: null }).success).toBe(false);
    expect(dossierUpdateSchema.safeParse({ title: null }).success).toBe(false);
  });

  it("still rejects an empty string where null is meant", () => {
    expect(dossierUpdateSchema.safeParse({ court: "  " }).success).toBe(false);
  });

  it("flags an update that touches confidentiality", () => {
    expect(updateChangesRestriction(dossierUpdateSchema.parse({ isRestricted: true }))).toBe(true);
    expect(updateChangesRestriction(dossierUpdateSchema.parse({ isRestricted: false }))).toBe(true);
    expect(updateChangesRestriction(dossierUpdateSchema.parse({ title: "t" }))).toBe(false);
  });
});

describe("dossierListQuerySchema", () => {
  it("defaults to a bounded first page that hides archived files", () => {
    const parsed = dossierListQuerySchema.parse({});

    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(DOSSIER_PAGE_SIZE_DEFAULT);
    expect(parsed.includeArchived).toBe(false);
  });

  it("caps the page size so no caller can request the whole cabinet", () => {
    expect(dossierListQuerySchema.safeParse({ pageSize: DOSSIER_PAGE_SIZE_MAX }).success).toBe(
      true,
    );
    expect(dossierListQuerySchema.safeParse({ pageSize: DOSSIER_PAGE_SIZE_MAX + 1 }).success).toBe(
      false,
    );
    expect(dossierListQuerySchema.safeParse({ pageSize: 0 }).success).toBe(false);
    expect(dossierListQuerySchema.safeParse({ page: 0 }).success).toBe(false);
  });

  it("coerces query-string numbers", () => {
    const parsed = dossierListQuerySchema.parse({ page: "3", pageSize: "10" });
    expect(parsed).toMatchObject({ page: 3, pageSize: 10 });
  });

  it("rejects an unknown filter rather than ignoring it", () => {
    expect(dossierListQuerySchema.safeParse({ cabinetId: "x" }).success).toBe(false);
    expect(dossierListQuerySchema.safeParse({ status: "PENDING" }).success).toBe(false);
  });

  it("can ask for archived files explicitly", () => {
    expect(dossierListQuerySchema.parse({ includeArchived: "true" }).includeArchived).toBe(true);
  });
});

describe("dossierAssignmentCreateSchema", () => {
  it("accepts a membership id", () => {
    const membershipId = "22222222-2222-4222-8222-222222222222";
    expect(dossierAssignmentCreateSchema.parse({ membershipId })).toEqual({ membershipId });
  });

  it("rejects a non-uuid membership", () => {
    expect(dossierAssignmentCreateSchema.safeParse({ membershipId: "not-a-uuid" }).success).toBe(
      false,
    );
  });

  it("rejects a client-supplied cabinet or dossier", () => {
    // Both come from the session and the route; accepting them from the body
    // would let a caller assign someone inside another cabinet's file.
    const membershipId = "22222222-2222-4222-8222-222222222222";
    expect(
      dossierAssignmentCreateSchema.safeParse({ membershipId, cabinetId: membershipId }).success,
    ).toBe(false);
    expect(
      dossierAssignmentCreateSchema.safeParse({ membershipId, dossierId: membershipId }).success,
    ).toBe(false);
  });
});

describe("dossierStatusSchema", () => {
  it("keeps the canonical vocabulary the database enum mirrors", () => {
    expect(dossierStatusSchema.options).toEqual([
      "DRAFT",
      "ACTIVE",
      "STAYED",
      "CLOSED",
      "ARCHIVED",
    ]);
  });
});
