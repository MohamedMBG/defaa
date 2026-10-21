import { randomUUID } from "node:crypto";

import type { AuthzSubject, FunctionalPermission, PartyListQuery } from "@defaa/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditService } from "../audit/audit.service.js";
import { PrismaService } from "../prisma.service.js";
import { ProblemDetailsException } from "../problem-details.js";
import { ReportsService } from "../reports/reports.service.js";
import type { TenantRequest } from "../request-context.js";
import { CasePartyService } from "./case-party.service.js";
import { DossierAccessResolver } from "./dossier-access.resolver.js";
import { PartyController } from "./party.controller.js";
import { PartyService, type PartyContext } from "./party.service.js";

// الأطراف backend: tenant isolation, per-dossier access filtering, case-specific
// roles, and non-destructive unlinking. Every read/write flows through
// PrismaService.withTenant, so these exercise the real RLS boundary rather than
// application filtering alone. DB-gated like the sibling integration suites.

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("parties and case parties", () => {
  const prisma = new PrismaService();
  const audit = new AuditService(prisma);
  const resolver = new DossierAccessResolver();
  const parties = new PartyService(prisma, audit, resolver);
  const caseParties = new CasePartyService(prisma, audit, resolver);

  const cabinetA = randomUUID();
  const cabinetB = randomUUID();
  const lawyerA = randomUUID();
  const assistantA = randomUUID();
  const lawyerB = randomUUID();

  // Two dossiers in cabinet A. The assistant may reach dossierOpen only.
  // `dossierRestricted` is restricted *to the assistant* by their SELECTED_ONLY
  // access mode, not by the dossier's own `isRestricted` flag — the lawyer works
  // in it normally. Confidential-file behaviour is covered in the dossier suite.
  const dossierOpen = randomUUID();
  const dossierRestricted = randomUUID();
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

  const managePermissions: FunctionalPermission[] = ["party.view", "party.manage"];

  function lawyerContextA(): PartyContext {
    return {
      cabinetId: cabinetA,
      actorUserId: lawyerA,
      actorMembershipId: lawyerMembershipA,
      actorSubject: subject(managePermissions),
      requestId: "req-party",
    };
  }

  /** An assistant restricted to explicitly selected dossiers. */
  function assistantContextA(): PartyContext {
    return {
      cabinetId: cabinetA,
      actorUserId: assistantA,
      actorMembershipId: assistantMembershipA,
      actorSubject: subject(managePermissions, "SELECTED_ONLY"),
      requestId: "req-party",
    };
  }

  function lawyerContextB(): PartyContext {
    return {
      cabinetId: cabinetB,
      actorUserId: lawyerB,
      actorMembershipId: lawyerMembershipB,
      actorSubject: subject(managePermissions),
      requestId: "req-party",
    };
  }

  /** The same members, additionally holding client.view (الموكلون). */
  function withClientView(context: PartyContext): PartyContext {
    const permissions = new Set(context.actorSubject.permissions);
    permissions.add("client.view");
    return { ...context, actorSubject: { ...context.actorSubject, permissions } };
  }

  async function listPage(context: PartyContext, query: PartyListQuery) {
    const outcome = await parties.list(context, query);
    if (outcome.status !== "OK") throw new Error(`list refused: ${outcome.status}`);
    return outcome.page;
  }

  /** A party the cabinet represents, recorded the way the client service does. */
  async function registerClient(
    cabinetId: string,
    partyId: string,
    options: { reference?: string; archived?: boolean; status?: "PROSPECT" | "INACTIVE" } = {},
  ) {
    return prisma.client.create({
      data: {
        cabinetId,
        partyId,
        reference: options.reference ?? null,
        // archivedAt and status ARCHIVED are always written together.
        status: options.archived ? "ARCHIVED" : (options.status ?? "ACTIVE"),
        archivedAt: options.archived ? new Date() : null,
      },
      select: { id: true },
    });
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

    // Real dossier rows: since migration 20260813000000_dossier, case_parties
    // and dossier_access_rules carry a foreign key, so a link can only ever
    // point at a file that exists.
    await prisma.dossier.createMany({
      data: [
        { id: dossierOpen, cabinetId: cabinetA, internalReference: "A/001", title: "ملف مفتوح" },
        {
          id: dossierRestricted,
          cabinetId: cabinetA,
          internalReference: "A/002",
          title: "ملف غير مخصص للمساعد",
        },
        { id: dossierB, cabinetId: cabinetB, internalReference: "B/001", title: "ملف مكتب آخر" },
      ],
    });

    // The assistant is explicitly allowed onto dossierOpen and nothing else.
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
    // Clients RESTRICT party deletion, so they go first.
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

  it("reports only dossiers visible in the caller's cabinet", async () => {
    const reports = new ReportsService(prisma, resolver);
    const reportSubject = (accessMode: AuthzSubject["accessMode"]) =>
      subject(["report.view", "dossier.view"], accessMode);

    const assistant = await reports.overview({
      cabinetId: cabinetA,
      actorMembershipId: assistantMembershipA,
      actorSubject: reportSubject("SELECTED_ONLY"),
    });
    const otherCabinet = await reports.overview({
      cabinetId: cabinetB,
      actorMembershipId: lawyerMembershipB,
      actorSubject: reportSubject("ALL_NON_RESTRICTED"),
    });

    expect(assistant.dossiers?.total).toBe(1);
    expect(otherCabinet.dossiers?.total).toBe(1);
    expect(assistant.clients).toBeNull();
  });

  it("creates a person and a company under the caller's cabinet", async () => {
    const person = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: "محمد العلوي",
      nationalId: `CIN-${randomUUID().slice(0, 8)}`,
    });
    expect(person.status).toBe("OK");

    const company = await parties.create(lawyerContextA(), {
      type: "COMPANY",
      displayName: "شركة الأمل",
      registrationNumber: `RC-${randomUUID().slice(0, 8)}`,
    });
    expect(company.status).toBe("OK");

    // The cabinet comes from the session, never the payload.
    const row = await prisma.party.findUniqueOrThrow({
      where: { id: person.party.id },
      select: { cabinetId: true, searchName: true },
    });
    expect(row.cabinetId).toBe(cabinetA);
    expect(row.searchName).toBe("محمد العلوي");
  });

  it("reports a likely duplicate without refusing the record", async () => {
    const cin = `CIN-${randomUUID().slice(0, 8)}`;
    const first = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: "سعيد بناني",
      nationalId: cin,
    });
    const second = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: "سعيد بناني",
      nationalId: cin,
    });

    // Created anyway — names are not unique and a hard constraint would reject
    // legitimate filings — but the duplicate is surfaced for a human to merge.
    expect(second.status).toBe("OK");
    expect(second.duplicates.map((d) => d.partyId)).toContain(first.party.id);
    expect(second.duplicates[0].reason).toBe("NATIONAL_ID");
  });

  it("does not leak a party across cabinets", async () => {
    const created = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: "طرف سرّي",
    });

    // Cabinet B holds the id but has no authorization: NOT_FOUND, not denied.
    const seenByB = await parties.findById(lawyerContextB(), created.party.id);
    expect(seenByB).toBeNull();

    const updateByB = await parties.update(lawyerContextB(), created.party.id, {
      city: "طنجة",
    });
    expect(updateByB).toEqual({ status: "NOT_FOUND" });

    // And the row in cabinet A is untouched.
    const row = await prisma.party.findUniqueOrThrow({
      where: { id: created.party.id },
      select: { city: true },
    });
    expect(row.city).toBeNull();

    const listB = await listPage(lawyerContextB(), { page: 1, pageSize: 100 });
    expect(listB.items.map((p) => p.id)).not.toContain(created.party.id);
  });

  it("links several parties with different roles to one dossier", async () => {
    // شركة الأمل ضد محمد العلوي — the firm acts for the plaintiff company.
    const client = await parties.create(lawyerContextA(), {
      type: "COMPANY",
      displayName: `شركة الأمل ${randomUUID().slice(0, 6)}`,
    });
    const opponent = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: `محمد العلوي ${randomUUID().slice(0, 6)}`,
    });
    const intervening = await parties.create(lawyerContextA(), {
      type: "ADMINISTRATION",
      displayName: `إدارة الجمارك ${randomUUID().slice(0, 6)}`,
    });

    const linked = await Promise.all([
      caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
        partyId: client.party.id,
        role: "PLAINTIFF",
        isFirmClient: true,
      }),
      caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
        partyId: opponent.party.id,
        role: "DEFENDANT",
        isFirmClient: false,
      }),
      caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
        partyId: intervening.party.id,
        role: "INTERVENING_PARTY",
        isFirmClient: false,
      }),
    ]);
    expect(linked.every((l) => l.status === "OK")).toBe(true);

    const listed = await caseParties.listForDossier(lawyerContextA(), dossierOpen);
    expect(listed.status).toBe("OK");
    if (listed.status !== "OK") return;

    const roles = listed.caseParties.map((cp) => cp.role);
    expect(roles).toEqual(expect.arrayContaining(["PLAINTIFF", "DEFENDANT", "INTERVENING_PARTY"]));

    // موكل المكتب is explicit, not inferred from the role, and sorts first.
    expect(listed.caseParties[0].isFirmClient).toBe(true);
    expect(listed.caseParties.filter((cp) => cp.isFirmClient)).toHaveLength(1);
  });

  it("gives the same party different roles in different dossiers", async () => {
    const party = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: `محمد العلوي ${randomUUID().slice(0, 6)}`,
    });

    // Defendant in one matter, appellant in another — which is exactly why the
    // role lives on the link and not on the party.
    const asDefendant = await caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
      partyId: party.party.id,
      role: "DEFENDANT",
      isFirmClient: false,
    });
    const asAppellant = await caseParties.linkToDossier(lawyerContextA(), dossierRestricted, {
      partyId: party.party.id,
      role: "APPELLANT",
      isFirmClient: true,
    });

    expect(asDefendant.status).toBe("OK");
    expect(asAppellant.status).toBe("OK");

    const rows = await prisma.caseParty.findMany({
      where: { partyId: party.party.id },
      select: { dossierId: true, role: true },
    });
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.role))).toEqual(new Set(["DEFENDANT", "APPELLANT"]));
  });

  it("allows one party two roles in the same dossier but not the same role twice", async () => {
    const party = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: `طرف مزدوج ${randomUUID().slice(0, 6)}`,
    });

    // Plaintiff and civilly responsible party at once is ordinary practice.
    const first = await caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
      partyId: party.party.id,
      role: "PLAINTIFF",
      isFirmClient: false,
    });
    const second = await caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
      partyId: party.party.id,
      role: "CIVIL_RESPONSIBLE_PARTY",
      isFirmClient: false,
    });
    if (first.status !== "OK" || second.status !== "OK") throw new Error("link failed");

    // Re-linking the identical (party, role) updates the existing link instead
    // of stacking a duplicate row.
    const repeat = await caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
      partyId: party.party.id,
      role: "PLAINTIFF",
      isFirmClient: false,
      notes: "مكرر",
    });
    expect(repeat.status).toBe("OK");
    if (repeat.status === "OK") expect(repeat.caseParty.id).toBe(first.caseParty.id);

    const rows = await prisma.caseParty.findMany({
      where: { dossierId: dossierOpen, partyId: party.party.id },
    });
    expect(rows).toHaveLength(2);
  });

  it("refuses to pull a party from another cabinet into a dossier", async () => {
    const foreign = await parties.create(lawyerContextB(), {
      type: "PERSON",
      displayName: "طرف من مكتب آخر",
    });

    const outcome = await caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
      partyId: foreign.party.id,
      role: "DEFENDANT",
      isFirmClient: false,
    });
    expect(outcome).toEqual({ status: "PARTY_NOT_FOUND" });

    const rows = await prisma.caseParty.findMany({ where: { partyId: foreign.party.id } });
    expect(rows).toHaveLength(0);
  });

  it("refuses to link into a dossier the caller cannot access", async () => {
    const party = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: `طرف ${randomUUID().slice(0, 6)}`,
    });

    // The assistant holds party.manage but is only selected onto dossierOpen.
    const denied = await caseParties.linkToDossier(assistantContextA(), dossierRestricted, {
      partyId: party.party.id,
      role: "DEFENDANT",
      isFirmClient: false,
    });
    expect(denied).toEqual({ status: "DOSSIER_NOT_ACCESSIBLE" });

    const allowed = await caseParties.linkToDossier(assistantContextA(), dossierOpen, {
      partyId: party.party.id,
      role: "VICTIM",
      isFirmClient: false,
    });
    expect(allowed.status).toBe("OK");
  });

  it("hides a restricted dossier's involvement when reading a shared party", async () => {
    const party = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: `طرف مشترك ${randomUUID().slice(0, 6)}`,
    });
    await caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
      partyId: party.party.id,
      role: "PLAINTIFF",
      isFirmClient: false,
    });
    await caseParties.linkToDossier(lawyerContextA(), dossierRestricted, {
      partyId: party.party.id,
      role: "DEFENDANT",
      isFirmClient: false,
    });

    const seenByLawyer = await parties.findById(lawyerContextA(), party.party.id);
    expect(seenByLawyer?.caseParties.map((cp) => cp.dossierId).sort()).toEqual(
      [dossierOpen, dossierRestricted].sort(),
    );

    // The assistant may read the party, but the file they cannot open must not
    // appear — not as a row, and not as a count they could infer one from.
    const seenByAssistant = await parties.findById(assistantContextA(), party.party.id);
    expect(seenByAssistant).not.toBeNull();
    expect(seenByAssistant!.caseParties.map((cp) => cp.dossierId)).toEqual([dossierOpen]);
    expect(seenByAssistant!.caseParties).toHaveLength(1);

    // The dossier listing is closed too.
    const listing = await caseParties.listForDossier(assistantContextA(), dossierRestricted);
    expect(listing).toEqual({ status: "DOSSIER_NOT_ACCESSIBLE" });
  });

  it("changes a role on the link without touching the party identity", async () => {
    const party = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: `طرف للتعديل ${randomUUID().slice(0, 6)}`,
      city: "فاس",
    });
    const link = await caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
      partyId: party.party.id,
      role: "DEFENDANT",
      isFirmClient: false,
    });
    if (link.status !== "OK") throw new Error("link failed");

    const updated = await caseParties.updateLink(lawyerContextA(), dossierOpen, link.caseParty.id, {
      role: "APPELLANT",
    });
    expect(updated.status).toBe("OK");
    if (updated.status === "OK") expect(updated.caseParty.role).toBe("APPELLANT");

    // Identity untouched by a role change.
    const row = await prisma.party.findUniqueOrThrow({
      where: { id: party.party.id },
      select: { displayName: true, city: true },
    });
    expect(row.city).toBe("فاس");

    // And a party update cannot reach the role.
    await parties.update(lawyerContextA(), party.party.id, { city: "الرباط" });
    const link2 = await prisma.caseParty.findUniqueOrThrow({
      where: { id: link.caseParty.id },
      select: { role: true },
    });
    expect(link2.role).toBe("APPELLANT");
  });

  it("unlinking removes the party from the case but never deletes the party", async () => {
    const party = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: `طرف للحذف ${randomUUID().slice(0, 6)}`,
    });
    const link = await caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
      partyId: party.party.id,
      role: "OTHER",
      roleLabel: "الشاهد",
      isFirmClient: false,
    });
    if (link.status !== "OK") throw new Error("link failed");

    const removed = await caseParties.unlinkFromDossier(
      lawyerContextA(),
      dossierOpen,
      link.caseParty.id,
    );
    expect(removed).toEqual({ status: "OK" });

    // The global party survives.
    const stillThere = await parties.findById(lawyerContextA(), party.party.id);
    expect(stillThere).not.toBeNull();
    expect(stillThere!.caseParties.map((cp) => cp.id)).not.toContain(link.caseParty.id);

    // Soft delete: the historical involvement is preserved, not erased.
    const row = await prisma.caseParty.findUniqueOrThrow({
      where: { id: link.caseParty.id },
      select: { deletedAt: true, deletedBy: true, role: true },
    });
    expect(row.deletedAt).not.toBeNull();
    expect(row.deletedBy).toBe(lawyerA);

    // Re-adding revives the same row rather than stacking a second one.
    const relinked = await caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
      partyId: party.party.id,
      role: "OTHER",
      roleLabel: "الشاهد",
      isFirmClient: false,
    });
    expect(relinked.status).toBe("OK");
    if (relinked.status === "OK") expect(relinked.caseParty.id).toBe(link.caseParty.id);
  });

  it("archiving a party preserves its case history", async () => {
    const party = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: `طرف للأرشفة ${randomUUID().slice(0, 6)}`,
    });
    const link = await caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
      partyId: party.party.id,
      role: "COMPLAINANT",
      isFirmClient: false,
    });
    if (link.status !== "OK") throw new Error("link failed");

    expect(await parties.archive(lawyerContextA(), party.party.id)).toEqual({ status: "OK" });

    // Archived parties leave search and direct reads...
    expect(await parties.findById(lawyerContextA(), party.party.id)).toBeNull();
    // ...but the party row and its case links both survive.
    const row = await prisma.party.findUniqueOrThrow({
      where: { id: party.party.id },
      select: { deletedAt: true },
    });
    expect(row.deletedAt).not.toBeNull();
    const caseRow = await prisma.caseParty.findUniqueOrThrow({
      where: { id: link.caseParty.id },
      select: { deletedAt: true, role: true },
    });
    expect(caseRow.deletedAt).toBeNull();
    expect(caseRow.role).toBe("COMPLAINANT");
  });

  it("paginates and searches server-side", async () => {
    const marker = randomUUID().slice(0, 8);
    for (let i = 0; i < 3; i += 1) {
      await parties.create(lawyerContextA(), {
        type: "PERSON",
        displayName: `بحث ${marker} ${i}`,
      });
    }

    const firstPage = await listPage(lawyerContextA(), {
      search: marker,
      page: 1,
      pageSize: 2,
    });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.total).toBe(3);

    const secondPage = await listPage(lawyerContextA(), {
      search: marker,
      page: 2,
      pageSize: 2,
    });
    expect(secondPage.items).toHaveLength(1);
  });

  it("search tolerates Arabic spelling variation", async () => {
    const created = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: "فاطمة الزهراء العلمي",
    });

    // Searched with ه for ة — the same person to a Moroccan clerk.
    const found = await listPage(lawyerContextA(), {
      search: "فاطمه الزهراء",
      page: 1,
      pageSize: 25,
    });
    expect(found.items.map((p) => p.id)).toContain(created.party.id);
  });

  it("records an audit event for party and link changes", async () => {
    const party = await parties.create(lawyerContextA(), {
      type: "PERSON",
      displayName: `طرف مدقق ${randomUUID().slice(0, 6)}`,
    });
    const link = await caseParties.linkToDossier(lawyerContextA(), dossierOpen, {
      partyId: party.party.id,
      role: "DEFENDANT",
      isFirmClient: false,
    });
    if (link.status !== "OK") throw new Error("link failed");
    await caseParties.updateLink(lawyerContextA(), dossierOpen, link.caseParty.id, {
      role: "APPELLANT",
    });

    const events = await prisma.auditEvent.findMany({
      where: { cabinetId: cabinetA, action: { startsWith: "party." } },
      select: { action: true },
    });
    const actions = new Set(events.map((e) => e.action));
    expect(actions).toContain("party.created");
    expect(actions).toContain("party.linked_to_dossier");
    expect(actions).toContain("party.case_role_changed");
  });

  it("keeps cabinet B's dossier unreachable from cabinet A", async () => {
    const party = await parties.create(lawyerContextB(), {
      type: "PERSON",
      displayName: "طرف مكتب ب",
    });
    const link = await caseParties.linkToDossier(lawyerContextB(), dossierB, {
      partyId: party.party.id,
      role: "DEFENDANT",
      isFirmClient: false,
    });
    expect(link.status).toBe("OK");

    // Cabinet A's lawyer has ALL_NON_RESTRICTED access — within their own
    // cabinet. Cabinet B's dossier is not merely empty to them, it is
    // unreachable: since the dossier model landed, the access resolver looks the
    // dossier up inside the caller's tenant transaction, so a foreign id finds
    // no row and is indistinguishable from one that never existed. The
    // controller turns this into a 404.
    //
    // Before `Dossier` existed the resolver could not check this and answered OK
    // with an empty list, leaking the difference between "no parties" and "not
    // your file".
    const listed = await caseParties.listForDossier(lawyerContextA(), dossierB);
    expect(listed.status).toBe("DOSSIER_NOT_ACCESSIBLE");
  });

  describe("the client relationship on the party list (ADR 0013)", () => {
    // One marker per describe keeps these parties apart from every other test's
    // rows, so totals below are exact rather than "at least".
    const marker = `موكل-${randomUUID().slice(0, 8)}`;
    let represented = "";
    let prospect = "";
    let former = "";
    let opponent = "";
    let representedClientId = "";
    let prospectClientId = "";
    let foreignRepresented = "";

    beforeAll(async () => {
      const create = async (context: PartyContext, name: string) => {
        const outcome = await parties.create(context, { type: "PERSON", displayName: name });
        return outcome.party.id;
      };
      // Names chosen so ordering (displayName asc) is deterministic: 1 < 2 < 3 < 4.
      represented = await create(lawyerContextA(), `${marker} 1`);
      prospect = await create(lawyerContextA(), `${marker} 2`);
      former = await create(lawyerContextA(), `${marker} 3`);
      opponent = await create(lawyerContextA(), `${marker} 4`);
      foreignRepresented = await create(lawyerContextB(), `${marker} ب`);

      representedClientId = (
        await registerClient(cabinetA, represented, { reference: `M/${marker}` })
      ).id;
      prospectClientId = (await registerClient(cabinetA, prospect, { status: "PROSPECT" })).id;
      await registerClient(cabinetA, former, { archived: true, reference: `OLD/${marker}` });
      await registerClient(cabinetB, foreignRepresented);
    });

    const query = (extra: Partial<PartyListQuery> = {}): PartyListQuery => ({
      search: marker,
      page: 1,
      pageSize: 25,
      ...extra,
    });

    it("attaches the live client relationship to each item, null otherwise", async () => {
      const listed = await listPage(withClientView(lawyerContextA()), query());
      const byId = new Map(listed.items.map((item) => [item.id, item]));

      expect(listed.total).toBe(4);
      expect(byId.get(represented)?.client).toEqual({
        id: representedClientId,
        status: "ACTIVE",
        reference: `M/${marker}`,
      });
      // A prospect is a live relationship too — only archiving ends it.
      expect(byId.get(prospect)?.client).toEqual({
        id: prospectClientId,
        status: "PROSPECT",
        reference: null,
      });
      // A former (archived) client reads exactly like a party never represented.
      expect(byId.get(former)?.client).toBeNull();
      expect(byId.get(opponent)?.client).toBeNull();
    });

    it("attaches the same relationship to a single party read", async () => {
      const context = withClientView(lawyerContextA());

      const detail = await parties.findById(context, represented);
      expect(detail?.client).toEqual({
        id: representedClientId,
        status: "ACTIVE",
        reference: `M/${marker}`,
      });
      expect((await parties.findById(context, former))?.client).toBeNull();
      expect((await parties.findById(context, opponent))?.client).toBeNull();
    });

    it("filters on isClient, and the total counts the filtered set", async () => {
      const context = withClientView(lawyerContextA());

      const clients = await listPage(context, query({ isClient: true }));
      expect(clients.items.map((item) => item.id)).toEqual([represented, prospect]);
      expect(clients.total).toBe(2);

      const others = await listPage(context, query({ isClient: false }));
      // The archived client belongs here: no live representation.
      expect(others.items.map((item) => item.id)).toEqual([former, opponent]);
      expect(others.total).toBe(2);

      // Paging the filtered set keeps the filtered total.
      const firstOfOthers = await listPage(context, query({ isClient: false, pageSize: 1 }));
      expect(firstOfOthers.items.map((item) => item.id)).toEqual([former]);
      expect(firstOfOthers.total).toBe(2);
    });

    it("omits the field entirely for a member without client.view", async () => {
      const listed = await listPage(lawyerContextA(), query());
      expect(listed.total).toBe(4);
      for (const item of listed.items) expect("client" in item).toBe(false);

      const detail = await parties.findById(lawyerContextA(), represented);
      expect(detail).not.toBeNull();
      expect("client" in detail!).toBe(false);
    });

    it("refuses the isClient filter without client.view", async () => {
      for (const isClient of [true, false]) {
        expect(await parties.list(lawyerContextA(), query({ isClient }))).toEqual({
          status: "CLIENT_VIEW_REQUIRED",
        });
      }
    });

    it("answers that refusal with 403 AUTHORIZATION_DENIED at the HTTP boundary", async () => {
      const controller = new PartyController(parties, caseParties);
      const request = (context: PartyContext): TenantRequest => ({
        requestId: "req-party-http",
        cabinetId: context.cabinetId,
        userId: context.actorUserId,
        membershipId: context.actorMembershipId,
        authzSubject: context.actorSubject,
      });

      const refused = await controller
        .list(request(lawyerContextA()), { search: marker, isClient: "true" })
        .then(
          () => null,
          (error: unknown) => error,
        );
      expect(refused).toBeInstanceOf(ProblemDetailsException);
      expect((refused as ProblemDetailsException).problem).toMatchObject({
        status: 403,
        code: "AUTHORIZATION_DENIED",
      });

      // The raw query-string literal is parsed by the contract, not coerced.
      const allowed = await controller.list(request(withClientView(lawyerContextA())), {
        search: marker,
        isClient: "false",
      });
      expect(allowed.items.map((item) => item.id)).toEqual([former, opponent]);
    });

    it("never crosses the cabinet boundary in either direction", async () => {
      const seenByA = await listPage(withClientView(lawyerContextA()), query({ isClient: true }));
      expect(seenByA.items.map((item) => item.id)).not.toContain(foreignRepresented);

      const seenByB = await listPage(withClientView(lawyerContextB()), query({ isClient: true }));
      expect(seenByB.items.map((item) => item.id)).toEqual([foreignRepresented]);
      expect(seenByB.total).toBe(1);

      const othersInB = await listPage(
        withClientView(lawyerContextB()),
        query({ isClient: false }),
      );
      expect(othersInB.total).toBe(0);

      // A's client relationship is unreachable through a direct read from B.
      expect(await parties.findById(withClientView(lawyerContextB()), represented)).toBeNull();
    });
  });
});
