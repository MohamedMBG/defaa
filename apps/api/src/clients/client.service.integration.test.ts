import { randomUUID } from "node:crypto";

import type { AuthzSubject, FunctionalPermission } from "@dossier-calm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditService } from "../audit/audit.service.js";
import { CasePartyService } from "../parties/case-party.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PartyService, type PartyContext } from "../parties/party.service.js";
import { PrismaService } from "../prisma.service.js";
import { ClientService, type ClientContext } from "./client.service.js";

// الموكل backend: tenant isolation, the party reference, per-dossier access
// filtering, and the fact that `CaseParty.isFirmClient` stays the single source
// of truth for موكل المكتب. Every read/write flows through
// PrismaService.withTenant, so these exercise the real RLS boundary rather than
// application filtering alone. DB-gated like the sibling integration suites.

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("clients", () => {
  const prisma = new PrismaService();
  const audit = new AuditService(prisma);
  const resolver = new DossierAccessResolver();
  const clients = new ClientService(prisma, audit, resolver);
  const parties = new PartyService(prisma, audit, resolver);
  const caseParties = new CasePartyService(prisma, audit, resolver);

  const cabinetA = randomUUID();
  const cabinetB = randomUUID();
  const lawyerA = randomUUID();
  const assistantA = randomUUID();
  const lawyerB = randomUUID();

  // Two dossiers in cabinet A. The assistant is explicitly allowed onto
  // dossierOpen only, under SELECTED_ONLY.
  const dossierOpen = randomUUID();
  const dossierClosed = randomUUID();
  const dossierB = randomUUID();

  let lawyerMembershipA = "";
  let assistantMembershipA = "";
  let lawyerMembershipB = "";

  function subject(
    permissions: FunctionalPermission[],
    accessMode: AuthzSubject["accessMode"] = "ALL_NON_RESTRICTED",
  ): AuthzSubject {
    return { membershipStatus: "ACTIVE", accessMode, permissions: new Set(permissions) };
  }

  const clientPermissions: FunctionalPermission[] = [
    "client.view",
    "client.create",
    "client.update",
    "client.archive",
  ];

  function lawyerContextA(): ClientContext {
    return {
      cabinetId: cabinetA,
      actorUserId: lawyerA,
      actorMembershipId: lawyerMembershipA,
      actorSubject: subject(clientPermissions),
      requestId: "req-client",
    };
  }

  function lawyerContextB(): ClientContext {
    return {
      cabinetId: cabinetB,
      actorUserId: lawyerB,
      actorMembershipId: lawyerMembershipB,
      actorSubject: subject(clientPermissions),
      requestId: "req-client",
    };
  }

  /** An assistant restricted to explicitly selected dossiers. */
  function assistantContextA(permissions: FunctionalPermission[]): ClientContext {
    return {
      cabinetId: cabinetA,
      actorUserId: assistantA,
      actorMembershipId: assistantMembershipA,
      actorSubject: subject(permissions, "SELECTED_ONLY"),
      requestId: "req-client",
    };
  }

  function partyContext(context: ClientContext): PartyContext {
    return {
      ...context,
      actorSubject: subject(
        [...context.actorSubject.permissions, "party.view", "party.manage"],
        context.actorSubject.accessMode,
      ),
    };
  }

  /** Records a fictional party and returns its id. */
  async function newParty(context: ClientContext, name: string): Promise<string> {
    const created = await parties.create(partyContext(context), {
      type: "PERSON",
      displayName: `${name} ${randomUUID().slice(0, 6)}`,
    });
    return created.party.id;
  }

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.cabinet.createMany({
      data: [
        { id: cabinetA, name: "Cabinet A" },
        { id: cabinetB, name: "Cabinet B" },
      ],
    });
    await prisma.user.createMany({
      data: [
        { id: lawyerA, oidcSubject: `s-${lawyerA}`, email: `${lawyerA}@x.test`, displayName: "LA" },
        {
          id: assistantA,
          oidcSubject: `s-${assistantA}`,
          email: `${assistantA}@x.test`,
          displayName: "AA",
        },
        { id: lawyerB, oidcSubject: `s-${lawyerB}`, email: `${lawyerB}@x.test`, displayName: "LB" },
      ],
    });
    const [la, aa, lb] = await prisma.$transaction([
      prisma.membership.create({
        data: {
          cabinetId: cabinetA,
          userId: lawyerA,
          status: "ACTIVE",
          rolePreset: "LAWYER",
          accessMode: "ALL_NON_RESTRICTED",
        },
        select: { id: true },
      }),
      prisma.membership.create({
        data: {
          cabinetId: cabinetA,
          userId: assistantA,
          status: "ACTIVE",
          rolePreset: "LEGAL_ASSISTANT",
          accessMode: "SELECTED_ONLY",
        },
        select: { id: true },
      }),
      prisma.membership.create({
        data: {
          cabinetId: cabinetB,
          userId: lawyerB,
          status: "ACTIVE",
          rolePreset: "LAWYER",
          accessMode: "ALL_NON_RESTRICTED",
        },
        select: { id: true },
      }),
    ]);
    lawyerMembershipA = la.id;
    assistantMembershipA = aa.id;
    lawyerMembershipB = lb.id;

    await prisma.dossier.createMany({
      data: [
        { id: dossierOpen, cabinetId: cabinetA, internalReference: "A/001", title: "ملف مفتوح" },
        { id: dossierClosed, cabinetId: cabinetA, internalReference: "A/002", title: "ملف آخر" },
        { id: dossierB, cabinetId: cabinetB, internalReference: "B/001", title: "ملف مكتب آخر" },
      ],
    });

    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        membershipId: assistantMembershipA,
        dossierId: dossierOpen,
        effect: "ALLOW",
        reason: "assigned to this matter",
      },
    });
  });

  afterAll(async () => {
    const cabinetIds = [cabinetA, cabinetB];
    await prisma.caseParty.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.client.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.party.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.auditEvent.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.dossierAccessRule.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.dossier.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.permissionGrant.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.membership.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.user.deleteMany({ where: { id: { in: [lawyerA, assistantA, lawyerB] } } });
    await prisma.cabinet.deleteMany({ where: { id: { in: cabinetIds } } });
    await prisma.$disconnect();
  });

  // --- Registration ---------------------------------------------------------

  it("registers a party as a client without copying its identity", async () => {
    const partyId = await newParty(lawyerContextA(), "شركة الأمل");
    const created = await clients.create(lawyerContextA(), {
      partyId,
      reference: `M/${randomUUID().slice(0, 8)}`,
      status: "ACTIVE",
    });
    expect(created.status).toBe("OK");
    if (created.status !== "OK") return;

    // The name is read from the party, never stored on the client.
    expect(created.client.displayName).toContain("شركة الأمل");

    const row = await prisma.client.findUniqueOrThrow({
      where: { id: created.client.id },
      select: { cabinetId: true, partyId: true, archivedAt: true, status: true },
    });
    // The cabinet comes from the session, never the payload.
    expect(row.cabinetId).toBe(cabinetA);
    expect(row.partyId).toBe(partyId);
    expect(row.archivedAt).toBeNull();
    expect(row.status).toBe("ACTIVE");
  });

  it("a client exists before any dossier does", async () => {
    const partyId = await newParty(lawyerContextA(), "موكل بلا ملف");
    const created = await clients.create(lawyerContextA(), { partyId, status: "PROSPECT" });
    if (created.status !== "OK") throw new Error("create failed");

    const detail = await clients.findById(lawyerContextA(), created.client.id);
    expect(detail).not.toBeNull();
    expect(detail!.dossiers).toEqual([]);
    expect(detail!.status).toBe("PROSPECT");
  });

  it("refuses to register the same party twice", async () => {
    const partyId = await newParty(lawyerContextA(), "موكل مكرر");
    expect((await clients.create(lawyerContextA(), { partyId, status: "ACTIVE" })).status).toBe(
      "OK",
    );

    const second = await clients.create(lawyerContextA(), { partyId, status: "ACTIVE" });
    expect(second.status).toBe("CONFLICT");

    const rows = await prisma.client.findMany({ where: { partyId } });
    expect(rows).toHaveLength(1);
  });

  it("refuses a client reference already used in the cabinet", async () => {
    const reference = `M/${randomUUID().slice(0, 8)}`;
    const first = await clients.create(lawyerContextA(), {
      partyId: await newParty(lawyerContextA(), "موكل أ"),
      reference,
      status: "ACTIVE",
    });
    expect(first.status).toBe("OK");

    const clash = await clients.create(lawyerContextA(), {
      partyId: await newParty(lawyerContextA(), "موكل ب"),
      reference,
      status: "ACTIVE",
    });
    expect(clash.status).toBe("REFERENCE_CONFLICT");

    // The same reference in ANOTHER cabinet is perfectly ordinary.
    const otherCabinet = await clients.create(lawyerContextB(), {
      partyId: await newParty(lawyerContextB(), "موكل مكتب ب"),
      reference,
      status: "ACTIVE",
    });
    expect(otherCabinet.status).toBe("OK");
  });

  it("refuses a party that does not exist in the caller's cabinet", async () => {
    const foreign = await newParty(lawyerContextB(), "طرف مكتب آخر");
    expect(await clients.create(lawyerContextA(), { partyId: foreign, status: "ACTIVE" })).toEqual({
      status: "PARTY_NOT_FOUND",
    });
    expect(
      await clients.create(lawyerContextA(), { partyId: randomUUID(), status: "ACTIVE" }),
    ).toEqual({ status: "PARTY_NOT_FOUND" });

    expect(await prisma.client.findMany({ where: { partyId: foreign } })).toHaveLength(0);
  });

  it("the database itself refuses a client pointing at another cabinet's party", async () => {
    // The composite foreign key binds a superuser too — RLS alone would not
    // cover migrations, seeds, or admin tooling.
    const foreign = await newParty(lawyerContextB(), "طرف مكتب ب");
    await expect(
      prisma.client.create({
        data: { cabinetId: cabinetA, partyId: foreign, status: "ACTIVE" },
      }),
    ).rejects.toThrow();
  });

  // --- Dossier relationships -----------------------------------------------

  it("links one client to several dossiers and reads them back", async () => {
    const partyId = await newParty(lawyerContextA(), "موكل متعدد الملفات");
    const created = await clients.create(lawyerContextA(), { partyId, status: "ACTIVE" });
    if (created.status !== "OK") throw new Error("create failed");

    const first = await clients.linkDossier(lawyerContextA(), created.client.id, {
      dossierId: dossierOpen,
      role: "PLAINTIFF",
    });
    const second = await clients.linkDossier(lawyerContextA(), created.client.id, {
      dossierId: dossierClosed,
      role: "DEFENDANT",
    });
    expect(first.status).toBe("OK");
    expect(second.status).toBe("OK");

    const listed = await clients.listDossiers(lawyerContextA(), created.client.id);
    expect(listed.status).toBe("OK");
    if (listed.status !== "OK") return;
    expect(listed.dossiers.map((d) => d.dossierId).sort()).toEqual(
      [dossierOpen, dossierClosed].sort(),
    );

    // The relationship is `CaseParty.isFirmClient` and nothing else.
    const links = await prisma.caseParty.findMany({
      where: { partyId, deletedAt: null },
      select: { dossierId: true, isFirmClient: true, role: true },
    });
    expect(links).toHaveLength(2);
    expect(links.every((link) => link.isFirmClient)).toBe(true);
  });

  it("links several clients to one dossier", async () => {
    // Two plaintiffs the firm acts for in the same matter is ordinary practice.
    const ids: string[] = [];
    for (const [index, name] of ["موكل أول", "موكل ثان"].entries()) {
      const created = await clients.create(lawyerContextA(), {
        partyId: await newParty(lawyerContextA(), name),
        status: "ACTIVE",
      });
      if (created.status !== "OK") throw new Error("create failed");
      const linked = await clients.linkDossier(lawyerContextA(), created.client.id, {
        dossierId: dossierClosed,
        role: index === 0 ? "PLAINTIFF" : "APPLICANT",
      });
      expect(linked.status).toBe("OK");
      ids.push(created.client.id);
    }

    const forDossier = await clients.listForDossier(lawyerContextA(), dossierClosed);
    expect(forDossier.status).toBe("OK");
    if (forDossier.status !== "OK") return;
    expect(forDossier.clients.map((c) => c.clientId)).toEqual(expect.arrayContaining(ids));
  });

  it("refuses to record the same client twice in one dossier", async () => {
    const created = await clients.create(lawyerContextA(), {
      partyId: await newParty(lawyerContextA(), "موكل مكرر في ملف"),
      status: "ACTIVE",
    });
    if (created.status !== "OK") throw new Error("create failed");

    expect(
      (
        await clients.linkDossier(lawyerContextA(), created.client.id, {
          dossierId: dossierOpen,
          role: "PLAINTIFF",
        })
      ).status,
    ).toBe("OK");

    // Same role, and a different role: both are the same claim about the same
    // file, so both are a conflict rather than a silent no-op.
    expect(
      (
        await clients.linkDossier(lawyerContextA(), created.client.id, {
          dossierId: dossierOpen,
          role: "PLAINTIFF",
        })
      ).status,
    ).toBe("CONFLICT");
    expect(
      (
        await clients.linkDossier(lawyerContextA(), created.client.id, {
          dossierId: dossierOpen,
          role: "APPELLANT",
        })
      ).status,
    ).toBe("CONFLICT");
  });

  it("unlinking ends the representation without removing the party from the file", async () => {
    const partyId = await newParty(lawyerContextA(), "موكل سينفصل");
    const created = await clients.create(lawyerContextA(), { partyId, status: "ACTIVE" });
    if (created.status !== "OK") throw new Error("create failed");
    const linked = await clients.linkDossier(lawyerContextA(), created.client.id, {
      dossierId: dossierOpen,
      role: "DEFENDANT",
    });
    if (linked.status !== "OK") throw new Error("link failed");

    expect(await clients.unlinkDossier(lawyerContextA(), created.client.id, dossierOpen)).toEqual({
      status: "OK",
    });

    // The party is still in the file, with the same role — that is legal
    // history. Only موكل المكتب changed.
    const link = await prisma.caseParty.findUniqueOrThrow({
      where: { id: linked.dossier.casePartyId },
      select: { isFirmClient: true, deletedAt: true, role: true },
    });
    expect(link.isFirmClient).toBe(false);
    expect(link.deletedAt).toBeNull();
    expect(link.role).toBe("DEFENDANT");

    const listed = await clients.listDossiers(lawyerContextA(), created.client.id);
    if (listed.status !== "OK") throw new Error("list failed");
    expect(listed.dossiers).toEqual([]);

    // Nothing left to unlink is reported as missing.
    expect(await clients.unlinkDossier(lawyerContextA(), created.client.id, dossierOpen)).toEqual({
      status: "NOT_FOUND",
    });
  });

  // --- Compatibility with the existing party model --------------------------

  it("a party flagged through the party API is still the dossier's client", async () => {
    // Data that predates this model: an isFirmClient CaseParty with no client
    // registration. It must keep working and be reported honestly, not hidden.
    const partyId = await newParty(lawyerContextA(), "موكل قديم");
    const link = await caseParties.linkToDossier(partyContext(lawyerContextA()), dossierOpen, {
      partyId,
      role: "COMPLAINANT",
      isFirmClient: true,
    });
    expect(link.status).toBe("OK");

    const forDossier = await clients.listForDossier(lawyerContextA(), dossierOpen);
    if (forDossier.status !== "OK") throw new Error("list failed");
    const row = forDossier.clients.find((c) => c.partyId === partyId);
    expect(row).toBeDefined();
    expect(row!.clientId).toBeNull();
    expect(row!.role).toBe("COMPLAINANT");

    // Registering them afterwards adopts the existing link — no second row and
    // no second source of truth.
    const created = await clients.create(lawyerContextA(), { partyId, status: "ACTIVE" });
    if (created.status !== "OK") throw new Error("create failed");
    const listed = await clients.listDossiers(lawyerContextA(), created.client.id);
    if (listed.status !== "OK") throw new Error("list failed");
    expect(listed.dossiers.map((d) => d.dossierId)).toContain(dossierOpen);

    const links = await prisma.caseParty.findMany({ where: { partyId, dossierId: dossierOpen } });
    expect(links).toHaveLength(1);
  });

  it("the party API remains the way a party joins a file as a non-client", async () => {
    const partyId = await newParty(lawyerContextA(), "خصم");
    const link = await caseParties.linkToDossier(partyContext(lawyerContextA()), dossierClosed, {
      partyId,
      role: "DEFENDANT",
      isFirmClient: false,
    });
    expect(link.status).toBe("OK");

    const forDossier = await clients.listForDossier(lawyerContextA(), dossierClosed);
    if (forDossier.status !== "OK") throw new Error("list failed");
    expect(forDossier.clients.map((c) => c.partyId)).not.toContain(partyId);
  });

  it("linking a party to a file never registers them as a client of the cabinet", async () => {
    // الطرف ≠ الموكل. Being involved in a matter is not a representation
    // relationship, so no Client row may appear as a side effect of the link.
    const partyId = await newParty(lawyerContextA(), "شركة بيتا");
    const link = await caseParties.linkToDossier(partyContext(lawyerContextA()), dossierOpen, {
      partyId,
      role: "DEFENDANT",
      isFirmClient: false,
    });
    expect(link.status).toBe("OK");

    expect(await prisma.client.count({ where: { partyId } })).toBe(0);

    const page = await clients.list(lawyerContextA(), {
      page: 1,
      pageSize: 100,
      includeArchived: true,
    });
    expect(page.items.map((c) => c.partyId)).not.toContain(partyId);
  });

  it("reports one dossier's client and its opposing parties as two separate answers", async () => {
    const clientPartyId = await newParty(lawyerContextA(), "شركة أطلس");
    const opponentPartyId = await newParty(lawyerContextA(), "شركة بيتا للتجارة");

    const registered = await clients.create(lawyerContextA(), {
      partyId: clientPartyId,
      status: "ACTIVE",
    });
    if (registered.status !== "OK") throw new Error("create failed");
    await clients.linkDossier(lawyerContextA(), registered.client.id, {
      dossierId: dossierOpen,
      role: "PLAINTIFF",
    });
    await caseParties.linkToDossier(partyContext(lawyerContextA()), dossierOpen, {
      partyId: opponentPartyId,
      role: "DEFENDANT",
      isFirmClient: false,
    });

    // الموكل — only the party the firm represents.
    const asClients = await clients.listForDossier(lawyerContextA(), dossierOpen);
    if (asClients.status !== "OK") throw new Error("list failed");
    const clientRow = asClients.clients.find((c) => c.partyId === clientPartyId);
    expect(clientRow?.clientId).toBe(registered.client.id);
    expect(asClients.clients.map((c) => c.partyId)).not.toContain(opponentPartyId);

    // الأطراف — the involvement rows, with the firm-client flag telling the two
    // apart so the UI can show them in separate sections.
    const asParties = await caseParties.listForDossier(partyContext(lawyerContextA()), dossierOpen);
    if (asParties.status !== "OK") throw new Error("list failed");
    const opponent = asParties.caseParties.find((p) => p.partyId === opponentPartyId);
    expect(opponent?.isFirmClient).toBe(false);
    expect(opponent?.role).toBe("DEFENDANT");
    expect(asParties.caseParties.find((p) => p.partyId === clientPartyId)?.isFirmClient).toBe(true);
  });

  // --- Authorization --------------------------------------------------------

  it("hides a dossier the caller cannot open from a client's dossier list", async () => {
    const partyId = await newParty(lawyerContextA(), "موكل مشترك");
    const created = await clients.create(lawyerContextA(), { partyId, status: "ACTIVE" });
    if (created.status !== "OK") throw new Error("create failed");
    await clients.linkDossier(lawyerContextA(), created.client.id, {
      dossierId: dossierOpen,
      role: "PLAINTIFF",
    });
    await clients.linkDossier(lawyerContextA(), created.client.id, {
      dossierId: dossierClosed,
      role: "DEFENDANT",
    });

    const seenByLawyer = await clients.findById(lawyerContextA(), created.client.id);
    expect(seenByLawyer!.dossiers).toHaveLength(2);

    // The assistant may read the client, but the file they cannot open must not
    // appear — not as a row, and not as a count they could infer it from.
    const assistant = assistantContextA(["client.view"]);
    const seenByAssistant = await clients.findById(assistant, created.client.id);
    expect(seenByAssistant).not.toBeNull();
    expect(seenByAssistant!.dossiers.map((d) => d.dossierId)).toEqual([dossierOpen]);

    expect(await clients.listForDossier(assistant, dossierClosed)).toEqual({
      status: "DOSSIER_NOT_ACCESSIBLE",
    });
  });

  it("refuses to link into a dossier the caller cannot access", async () => {
    const created = await clients.create(lawyerContextA(), {
      partyId: await newParty(lawyerContextA(), "موكل المساعد"),
      status: "ACTIVE",
    });
    if (created.status !== "OK") throw new Error("create failed");

    const assistant = assistantContextA(["client.view", "client.update"]);
    expect(
      await clients.linkDossier(assistant, created.client.id, {
        dossierId: dossierClosed,
        role: "PLAINTIFF",
      }),
    ).toEqual({ status: "DOSSIER_NOT_ACCESSIBLE" });

    // The file they ARE allowed onto works normally.
    const allowed = await clients.linkDossier(assistant, created.client.id, {
      dossierId: dossierOpen,
      role: "PLAINTIFF",
    });
    expect(allowed.status).toBe("OK");
  });

  it("denies an assistant without the client permission, and allows one with it", async () => {
    const created = await clients.create(lawyerContextA(), {
      partyId: await newParty(lawyerContextA(), "موكل الصلاحيات"),
      status: "ACTIVE",
    });
    if (created.status !== "OK") throw new Error("create failed");

    // The route guard answers first in production; the service re-checks so the
    // rule survives a controller refactor.
    const readOnly = assistantContextA(["client.view"]);
    expect(
      await clients.linkDossier(readOnly, created.client.id, {
        dossierId: dossierOpen,
        role: "PLAINTIFF",
      }),
    ).toEqual({ status: "PERMISSION_DENIED" });
    expect(await clients.unlinkDossier(readOnly, created.client.id, dossierOpen)).toEqual({
      status: "PERMISSION_DENIED",
    });

    // An explicit grant on the membership is all it takes.
    const granted = assistantContextA(["client.view", "client.update"]);
    expect(
      (
        await clients.linkDossier(granted, created.client.id, {
          dossierId: dossierOpen,
          role: "PLAINTIFF",
        })
      ).status,
    ).toBe("OK");
  });

  it("being linked to a client never widens dossier access", async () => {
    // The assistant is the caller here only to read; the link is written by the
    // lawyer. Nothing about a client feeds DossierAccessContext.
    const created = await clients.create(lawyerContextA(), {
      partyId: await newParty(lawyerContextA(), "موكل بلا امتياز"),
      status: "ACTIVE",
    });
    if (created.status !== "OK") throw new Error("create failed");
    await clients.linkDossier(lawyerContextA(), created.client.id, {
      dossierId: dossierClosed,
      role: "PLAINTIFF",
    });

    const assistant = assistantContextA(["client.view", "client.update"]);
    const detail = await clients.findById(assistant, created.client.id);
    expect(detail!.dossiers).toEqual([]);
    expect(await clients.listForDossier(assistant, dossierClosed)).toEqual({
      status: "DOSSIER_NOT_ACCESSIBLE",
    });
  });

  it("does not leak a client across cabinets", async () => {
    const created = await clients.create(lawyerContextA(), {
      partyId: await newParty(lawyerContextA(), "موكل سرّي"),
      status: "ACTIVE",
    });
    if (created.status !== "OK") throw new Error("create failed");

    // Cabinet B holds the id but has no authorization: NOT_FOUND, not denied.
    expect(await clients.findById(lawyerContextB(), created.client.id)).toBeNull();
    expect(await clients.update(lawyerContextB(), created.client.id, { notes: "x" })).toEqual({
      status: "NOT_FOUND",
    });
    expect(await clients.archive(lawyerContextB(), created.client.id)).toEqual({
      status: "NOT_FOUND",
    });
    expect(await clients.listDossiers(lawyerContextB(), created.client.id)).toEqual({
      status: "NOT_FOUND",
    });

    const listB = await clients.list(lawyerContextB(), {
      page: 1,
      pageSize: 100,
      includeArchived: true,
    });
    expect(listB.items.map((c) => c.id)).not.toContain(created.client.id);

    // And the row in cabinet A is untouched.
    const row = await prisma.client.findUniqueOrThrow({
      where: { id: created.client.id },
      select: { notes: true, archivedAt: true },
    });
    expect(row.notes).toBeNull();
    expect(row.archivedAt).toBeNull();
  });

  it("keeps cabinet B's dossier unreachable from cabinet A", async () => {
    const created = await clients.create(lawyerContextA(), {
      partyId: await newParty(lawyerContextA(), "موكل عابر"),
      status: "ACTIVE",
    });
    if (created.status !== "OK") throw new Error("create failed");

    expect(
      await clients.linkDossier(lawyerContextA(), created.client.id, {
        dossierId: dossierB,
        role: "PLAINTIFF",
      }),
    ).toEqual({ status: "DOSSIER_NOT_ACCESSIBLE" });
    expect(await clients.listForDossier(lawyerContextA(), dossierB)).toEqual({
      status: "DOSSIER_NOT_ACCESSIBLE",
    });
  });

  // --- Lifecycle ------------------------------------------------------------

  it("archiving keeps the party and the case history intact", async () => {
    const partyId = await newParty(lawyerContextA(), "موكل للأرشفة");
    const created = await clients.create(lawyerContextA(), { partyId, status: "ACTIVE" });
    if (created.status !== "OK") throw new Error("create failed");
    const linked = await clients.linkDossier(lawyerContextA(), created.client.id, {
      dossierId: dossierOpen,
      role: "PLAINTIFF",
    });
    if (linked.status !== "OK") throw new Error("link failed");

    expect(await clients.archive(lawyerContextA(), created.client.id)).toEqual({ status: "OK" });

    const row = await prisma.client.findUniqueOrThrow({
      where: { id: created.client.id },
      select: { status: true, archivedAt: true, archivedBy: true },
    });
    expect(row.status).toBe("ARCHIVED");
    expect(row.archivedAt).not.toBeNull();
    expect(row.archivedBy).toBe(lawyerA);

    // The party survives, and so does the record that the firm acted for them.
    expect(
      await prisma.party.findUniqueOrThrow({ where: { id: partyId }, select: { deletedAt: true } }),
    ).toEqual({ deletedAt: null });
    const link = await prisma.caseParty.findUniqueOrThrow({
      where: { id: linked.dossier.casePartyId },
      select: { isFirmClient: true, deletedAt: true },
    });
    expect(link).toEqual({ isFirmClient: true, deletedAt: null });

    // Archived clients leave the default list but stay readable.
    const defaultList = await clients.list(lawyerContextA(), {
      page: 1,
      pageSize: 100,
      includeArchived: false,
    });
    expect(defaultList.items.map((c) => c.id)).not.toContain(created.client.id);
    const withArchived = await clients.list(lawyerContextA(), {
      page: 1,
      pageSize: 100,
      includeArchived: true,
    });
    expect(withArchived.items.map((c) => c.id)).toContain(created.client.id);
    expect(await clients.findById(lawyerContextA(), created.client.id)).not.toBeNull();

    // An archived client cannot take on new matters.
    expect(
      await clients.linkDossier(lawyerContextA(), created.client.id, {
        dossierId: dossierClosed,
        role: "PLAINTIFF",
      }),
    ).toEqual({ status: "CLIENT_ARCHIVED" });

    // Archiving twice is the state the caller asked for, not an error.
    expect(await clients.archive(lawyerContextA(), created.client.id)).toEqual({ status: "OK" });
  });

  it("re-registering an archived client revives the same row", async () => {
    const partyId = await newParty(lawyerContextA(), "موكل عائد");
    const first = await clients.create(lawyerContextA(), { partyId, status: "ACTIVE" });
    if (first.status !== "OK") throw new Error("create failed");
    await clients.archive(lawyerContextA(), first.client.id);

    const again = await clients.create(lawyerContextA(), { partyId, status: "ACTIVE" });
    expect(again.status).toBe("OK");
    if (again.status !== "OK") return;
    expect(again.restored).toBe(true);
    expect(again.client.id).toBe(first.client.id);
    expect(again.client.archivedAt).toBeNull();

    // One continuous relationship, not a stack of tombstones.
    expect(await prisma.client.findMany({ where: { partyId } })).toHaveLength(1);
  });

  it("updates the relationship without touching the party's identity", async () => {
    const partyId = await newParty(lawyerContextA(), "موكل للتعديل");
    const created = await clients.create(lawyerContextA(), { partyId, status: "ACTIVE" });
    if (created.status !== "OK") throw new Error("create failed");

    const updated = await clients.update(lawyerContextA(), created.client.id, {
      status: "INACTIVE",
      notes: "توقف التعامل مؤقتا",
    });
    expect(updated.status).toBe("OK");
    if (updated.status !== "OK") return;
    expect(updated.client.status).toBe("INACTIVE");

    const party = await prisma.party.findUniqueOrThrow({
      where: { id: partyId },
      select: { displayName: true, notes: true },
    });
    expect(party.notes).toBeNull();
    expect(updated.client.displayName).toBe(party.displayName);
  });

  it("paginates and searches by the party's folded name", async () => {
    const marker = randomUUID().slice(0, 8);
    for (let i = 0; i < 3; i += 1) {
      const created = await parties.create(partyContext(lawyerContextA()), {
        type: "PERSON",
        displayName: `فاطمة ${marker} ${i}`,
      });
      await clients.create(lawyerContextA(), { partyId: created.party.id, status: "ACTIVE" });
    }

    // Searched with ه for ة — the same person to a Moroccan clerk.
    const firstPage = await clients.list(lawyerContextA(), {
      search: `فاطمه ${marker}`,
      page: 1,
      pageSize: 2,
      includeArchived: false,
    });
    expect(firstPage.total).toBe(3);
    expect(firstPage.items).toHaveLength(2);

    const secondPage = await clients.list(lawyerContextA(), {
      search: `فاطمه ${marker}`,
      page: 2,
      pageSize: 2,
      includeArchived: false,
    });
    expect(secondPage.items).toHaveLength(1);
  });

  // --- Audit ----------------------------------------------------------------

  it("audits every write with ids and closed vocabulary only", async () => {
    const secretNote = `سرّي-${randomUUID()}`;
    const secretReference = `REF-${randomUUID().slice(0, 8)}`;
    const partyName = `موكل مدقق ${randomUUID().slice(0, 6)}`;
    const party = await parties.create(partyContext(lawyerContextA()), {
      type: "PERSON",
      displayName: partyName,
    });

    const created = await clients.create(lawyerContextA(), {
      partyId: party.party.id,
      reference: secretReference,
      notes: secretNote,
      status: "ACTIVE",
    });
    if (created.status !== "OK") throw new Error("create failed");
    await clients.update(lawyerContextA(), created.client.id, { notes: `${secretNote}-محدث` });
    await clients.linkDossier(lawyerContextA(), created.client.id, {
      dossierId: dossierOpen,
      role: "PLAINTIFF",
    });
    await clients.unlinkDossier(lawyerContextA(), created.client.id, dossierOpen);
    await clients.archive(lawyerContextA(), created.client.id);

    const events = await prisma.auditEvent.findMany({
      where: { cabinetId: cabinetA, action: { startsWith: "client." } },
      select: { action: true, metadata: true },
    });
    const actions = new Set(events.map((event) => event.action));
    for (const action of [
      "client.created",
      "client.updated",
      "client.linked_to_dossier",
      "client.unlinked_from_dossier",
      "client.archived",
    ]) {
      expect(actions, action).toContain(action);
    }

    // No name, reference, or note ever reaches the trail (§6).
    const serialized = JSON.stringify(events.map((event) => event.metadata));
    expect(serialized).not.toContain(secretNote);
    expect(serialized).not.toContain(secretReference);
    expect(serialized).not.toContain(partyName);
    // Field names are recorded; their values are not.
    expect(serialized).toContain("notes");
  });
});
