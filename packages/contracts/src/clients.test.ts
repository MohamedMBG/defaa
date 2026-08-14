import { describe, expect, it } from "vitest";

import {
  CLIENT_PAGE_SIZE_DEFAULT,
  CLIENT_PAGE_SIZE_MAX,
  CLIENT_STATUSES,
  clientCreateSchema,
  clientDossierLinkSchema,
  clientListQuerySchema,
  clientStatusSchema,
  clientUpdateSchema,
  clientWritableStatusSchema,
} from "./clients.js";

// الموكل contracts: what the API accepts before a client ever reaches the
// database. Every case here is a request a client can actually send.

const PARTY_ID = "3f2b8c1e-4a6d-4f7b-9c1e-2a5d7b8f0c31";
const DOSSIER_ID = "9c1e2a5d-7b8f-4c31-8f7b-3f2b8c1e4a6d";

describe("clientStatusSchema", () => {
  it("carries the documented vocabulary", () => {
    expect([...CLIENT_STATUSES]).toEqual(["PROSPECT", "ACTIVE", "INACTIVE", "ARCHIVED"]);
    expect(clientStatusSchema.parse("ARCHIVED")).toBe("ARCHIVED");
  });

  it("does not let a caller set ARCHIVED directly", () => {
    // Archiving also stamps archivedAt, and a CHECK constraint refuses to let
    // the two disagree — so it is DELETE /clients/:id, never a status write.
    expect(clientWritableStatusSchema.safeParse("ARCHIVED").success).toBe(false);
    expect(clientWritableStatusSchema.parse("INACTIVE")).toBe("INACTIVE");
  });
});

describe("clientCreateSchema", () => {
  it("accepts a minimal client and defaults the status", () => {
    const parsed = clientCreateSchema.parse({ partyId: PARTY_ID });
    expect(parsed.partyId).toBe(PARTY_ID);
    expect(parsed.status).toBe("ACTIVE");
  });

  it("accepts a fully specified client", () => {
    const parsed = clientCreateSchema.parse({
      partyId: PARTY_ID,
      reference: "M/2026/014",
      status: "PROSPECT",
      clientSince: "2026-01-15T00:00:00.000Z",
      notes: "أتعاب متفق عليها على أساس المرحلة.",
    });
    expect(parsed.reference).toBe("M/2026/014");
    expect(parsed.clientSince).toBeInstanceOf(Date);
  });

  it("requires a party — a client is a relationship, never a standalone identity", () => {
    expect(clientCreateSchema.safeParse({}).success).toBe(false);
    expect(clientCreateSchema.safeParse({ partyId: "not-a-uuid" }).success).toBe(false);
  });

  it("rejects identity fields: they belong to the party, not to the client", () => {
    for (const field of ["displayName", "nationalId", "phone", "email", "city"]) {
      const parsed = clientCreateSchema.safeParse({ partyId: PARTY_ID, [field]: "x" });
      expect(parsed.success, field).toBe(false);
    }
  });

  it("rejects cabinet, id, version, and archive fields", () => {
    for (const field of ["cabinetId", "id", "version", "archivedAt", "createdBy"]) {
      const parsed = clientCreateSchema.safeParse({ partyId: PARTY_ID, [field]: "x" });
      expect(parsed.success, field).toBe(false);
    }
  });

  it("bounds the reference and the notes", () => {
    expect(
      clientCreateSchema.safeParse({ partyId: PARTY_ID, reference: "r".repeat(65) }).success,
    ).toBe(false);
    expect(
      clientCreateSchema.safeParse({ partyId: PARTY_ID, notes: "n".repeat(2001) }).success,
    ).toBe(false);
    expect(clientCreateSchema.safeParse({ partyId: PARTY_ID, reference: "  " }).success).toBe(
      false,
    );
  });
});

describe("clientUpdateSchema", () => {
  it("accepts a partial relationship update", () => {
    expect(clientUpdateSchema.parse({ status: "INACTIVE" }).status).toBe("INACTIVE");
    expect(clientUpdateSchema.parse({ notes: "تحديث" }).notes).toBe("تحديث");
  });

  it("refuses an empty update", () => {
    expect(clientUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("cannot repoint the client at a different party", () => {
    // That would silently rewrite who the firm represents, along with every
    // dossier link derived from the party.
    expect(clientUpdateSchema.safeParse({ partyId: PARTY_ID }).success).toBe(false);
  });

  it("cannot archive through an update", () => {
    expect(clientUpdateSchema.safeParse({ status: "ARCHIVED" }).success).toBe(false);
    expect(clientUpdateSchema.safeParse({ archivedAt: new Date() }).success).toBe(false);
  });
});

describe("clientListQuerySchema", () => {
  it("applies bounded pagination defaults", () => {
    const parsed = clientListQuerySchema.parse({});
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(CLIENT_PAGE_SIZE_DEFAULT);
    expect(parsed.includeArchived).toBe(false);
  });

  it("coerces query strings and caps the page size", () => {
    const parsed = clientListQuerySchema.parse({ page: "3", pageSize: "10" });
    expect(parsed.page).toBe(3);
    expect(parsed.pageSize).toBe(10);

    expect(
      clientListQuerySchema.safeParse({ pageSize: String(CLIENT_PAGE_SIZE_MAX + 1) }).success,
    ).toBe(false);
    expect(clientListQuerySchema.safeParse({ page: "0" }).success).toBe(false);
  });

  it("rejects an unknown filter rather than ignoring it", () => {
    expect(clientListQuerySchema.safeParse({ cabinetId: PARTY_ID }).success).toBe(false);
  });

  it("can ask for archived clients explicitly", () => {
    expect(clientListQuerySchema.parse({ includeArchived: "true" }).includeArchived).toBe(true);
  });
});

describe("clientDossierLinkSchema", () => {
  it("requires a dossier and a legal role", () => {
    const parsed = clientDossierLinkSchema.parse({ dossierId: DOSSIER_ID, role: "PLAINTIFF" });
    expect(parsed.dossierId).toBe(DOSSIER_ID);
    expect(parsed.role).toBe("PLAINTIFF");

    // A client is never merely "attached" to a matter: the write lands on
    // CaseParty, whose role column is not nullable.
    expect(clientDossierLinkSchema.safeParse({ dossierId: DOSSIER_ID }).success).toBe(false);
    expect(clientDossierLinkSchema.safeParse({ role: "PLAINTIFF" }).success).toBe(false);
  });

  it("allows a free-text role label only with role OTHER", () => {
    expect(
      clientDossierLinkSchema.safeParse({
        dossierId: DOSSIER_ID,
        role: "OTHER",
        roleLabel: "طالب التنفيذ",
      }).success,
    ).toBe(true);
    expect(
      clientDossierLinkSchema.safeParse({
        dossierId: DOSSIER_ID,
        role: "PLAINTIFF",
        roleLabel: "طالب التنفيذ",
      }).success,
    ).toBe(false);
  });

  it("does not accept isFirmClient, a cabinet, or a party from the body", () => {
    // isFirmClient is not the caller's to choose here: linking a CLIENT to a
    // dossier means exactly that flag is true.
    for (const field of ["isFirmClient", "cabinetId", "partyId", "clientId"]) {
      const parsed = clientDossierLinkSchema.safeParse({
        dossierId: DOSSIER_ID,
        role: "DEFENDANT",
        [field]: field === "isFirmClient" ? false : PARTY_ID,
      });
      expect(parsed.success, field).toBe(false);
    }
  });

  it("rejects a malformed dossier id", () => {
    expect(clientDossierLinkSchema.safeParse({ dossierId: "1", role: "DEFENDANT" }).success).toBe(
      false,
    );
  });
});
