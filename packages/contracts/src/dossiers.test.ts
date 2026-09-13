import { describe, expect, it } from "vitest";

import {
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

/**
 * A file is opened FOR a client, so `client` is part of every minimal create.
 * It names الموكل — the party the firm represents — and the legal role they hold
 * in this one matter; الأطراف are linked afterwards through their own endpoint
 * and are deliberately not part of this payload.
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

  it("names the client by clientId — a party id is not a client", () => {
    // الطرف ≠ الموكل: a dossier is opened for someone the firm represents, and
    // the only way to say who is a registered client of the cabinet.
    const result = dossierCreateSchema.safeParse({
      ...minimal,
      client: { partyId: CLIENT_ID, role: "PLAINTIFF" },
    });

    expect(result.success).toBe(false);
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

  it("carries no party list: الأطراف are linked to the file separately", () => {
    const result = dossierCreateSchema.safeParse({
      ...minimal,
      parties: [{ partyId: CLIENT_ID, role: "DEFENDANT" }],
    });

    expect(result.success).toBe(false);
  });

  it("accepts a minimal dossier and applies the documented defaults", () => {
    const parsed = dossierCreateSchema.parse(minimal);

    expect(parsed.category).toBe("OTHER");
    expect(parsed.stage).toBe("INTAKE");
    expect(parsed.status).toBe("DRAFT");
    expect(parsed.isRestricted).toBe(false);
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
