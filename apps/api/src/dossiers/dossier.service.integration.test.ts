import { randomUUID } from "node:crypto";

import {
  ROLE_PRESET_PERMISSIONS,
  type AuthzSubject,
  type DossierAccessMode,
  type FunctionalPermission,
  normalizePartyName,
} from "@defaa/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditService } from "../audit/audit.service.js";
import { CasePartyService } from "../parties/case-party.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PartyService } from "../parties/party.service.js";
import { PrismaService } from "../prisma.service.js";
import { DossierAssignmentService } from "./assignment.service.js";
import { DossierService, type DossierContext } from "./dossier.service.js";

// الملفات backend: tenant isolation, the five access modes against real dossier
// rows, assignment behaviour, archiving, and the foreign keys that now bind
// case_parties and dossier_access_rules to a dossier that exists. Every
// read/write flows through PrismaService.withTenant, so these exercise the real
// RLS boundary rather than application filtering alone. DB-gated like the
// sibling integration suites.

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("dossiers", () => {
  const prisma = new PrismaService();
  const audit = new AuditService(prisma);
  const resolver = new DossierAccessResolver();
  const dossiers = new DossierService(prisma, audit, resolver);
  const assignments = new DossierAssignmentService(prisma, audit, resolver);
  const parties = new PartyService(prisma, audit, resolver);
  const caseParties = new CasePartyService(prisma, audit, resolver);

  const cabinetA = randomUUID();
  const cabinetB = randomUUID();
  const lawyerA = randomUUID();
  const assistantA = randomUUID();
  const lawyerB = randomUUID();

  let lawyerMembershipA = "";
  let assistantMembershipA = "";
  let lawyerMembershipB = "";

  const fullDossierPermissions: FunctionalPermission[] = [
    "dossier.view",
    "dossier.create",
    "dossier.update",
    "dossier.archive",
    "dossier.restrict",
    "dossier.assign",
    "party.view",
    "party.manage",
  ];

  /** What the LEGAL_ASSISTANT preset actually grants on dossiers. */
  const assistantPresetPermissions: FunctionalPermission[] = [
    ...ROLE_PRESET_PERMISSIONS.LEGAL_ASSISTANT,
  ];

  function subject(
    permissions: FunctionalPermission[],
    accessMode: DossierAccessMode = "ALL_NON_RESTRICTED",
  ): AuthzSubject {
    return { membershipStatus: "ACTIVE", accessMode, permissions: new Set(permissions) };
  }

  function lawyerContextA(permissions = fullDossierPermissions): DossierContext {
    return {
      cabinetId: cabinetA,
      actorUserId: lawyerA,
      actorMembershipId: lawyerMembershipA,
      actorSubject: subject(permissions),
      requestId: "req-dossier",
    };
  }

  /** The assistant, in whichever access mode a case is exercising. */
  function assistantContextA(accessMode: DossierAccessMode): DossierContext {
    return {
      cabinetId: cabinetA,
      actorUserId: assistantA,
      actorMembershipId: assistantMembershipA,
      actorSubject: subject(["dossier.view", "party.view", "party.manage"], accessMode),
      requestId: "req-dossier",
    };
  }

  function lawyerContextB(): DossierContext {
    return {
      cabinetId: cabinetB,
      actorUserId: lawyerB,
      actorMembershipId: lawyerMembershipB,
      actorSubject: subject(fullDossierPermissions),
      requestId: "req-dossier",
    };
  }

  // Every dossier is opened for a client, so cabinet A and cabinet B each carry
  // one fictional client to open test files for.
  let clientA = "";
  let clientB = "";
  let archivedClientA = "";

  let reference = 0;
  const nextReference = () => `T/${(reference += 1)}/${randomUUID().slice(0, 6)}`;

  /** Creates a dossier in cabinet A as the lawyer and returns its id. */
  async function createDossier(overrides: Record<string, unknown> = {}): Promise<string> {
    const outcome = await dossiers.create(lawyerContextA(), {
      internalReference: nextReference(),
      title: "ملف اختبار",
      category: "CIVIL",
      stage: "PLEADING",
      status: "ACTIVE",
      isRestricted: false,
      client: { clientId: clientA, role: "PLAINTIFF" },
      ...overrides,
    } as never);
    if (outcome.status !== "OK") throw new Error(`create failed: ${outcome.status}`);
    return outcome.dossier.id;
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
          accessMode: "ASSIGNED_ONLY",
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

    const [partyA, partyB, partyArchived] = await prisma.$transaction([
      prisma.party.create({
        data: { cabinetId: cabinetA, type: "PERSON", displayName: "موكل أ", searchName: "موكل أ" },
        select: { id: true },
      }),
      prisma.party.create({
        data: { cabinetId: cabinetB, type: "PERSON", displayName: "موكل ب", searchName: "موكل ب" },
        select: { id: true },
      }),
      prisma.party.create({
        data: {
          cabinetId: cabinetA,
          type: "PERSON",
          displayName: "موكل سابق",
          searchName: "موكل سابق",
        },
        select: { id: true },
      }),
    ]);
    const [ca, cb, archived] = await prisma.$transaction([
      prisma.client.create({
        data: { cabinetId: cabinetA, partyId: partyA.id, status: "ACTIVE" },
        select: { id: true },
      }),
      prisma.client.create({
        data: { cabinetId: cabinetB, partyId: partyB.id, status: "ACTIVE" },
        select: { id: true },
      }),
      prisma.client.create({
        data: {
          cabinetId: cabinetA,
          partyId: partyArchived.id,
          status: "ARCHIVED",
          archivedAt: new Date(),
        },
        select: { id: true },
      }),
    ]);
    clientA = ca.id;
    clientB = cb.id;
    archivedClientA = archived.id;
  });

  afterAll(async () => {
    const cabinetIds = [cabinetA, cabinetB];
    await prisma.caseParty.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.client.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.party.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.dossierAssignment.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.dossierAccessRule.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.dossier.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.auditEvent.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.permissionGrant.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.membership.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.user.deleteMany({ where: { id: { in: [lawyerA, assistantA, lawyerB] } } });
    await prisma.cabinet.deleteMany({ where: { id: { in: cabinetIds } } });
    await prisma.$disconnect();
  });

  // --- CRUD -----------------------------------------------------------------

  it("creates a dossier under the caller's cabinet, never the payload's", async () => {
    const id = await createDossier({ title: "نزاع كراء" });

    const row = await prisma.dossier.findUniqueOrThrow({
      where: { id },
      select: { cabinetId: true, status: true, stage: true, archivedAt: true, createdBy: true },
    });
    expect(row.cabinetId).toBe(cabinetA);
    expect(row.status).toBe("ACTIVE");
    expect(row.stage).toBe("PLEADING");
    expect(row.archivedAt).toBeNull();
    expect(row.createdBy).toBe(lawyerA);
  });

  it("records the named client as the file's firm client, in the same write", async () => {
    const id = await createDossier({ client: { clientId: clientA, role: "DEFENDANT" } });

    const link = await prisma.caseParty.findFirstOrThrow({
      where: { dossierId: id },
      select: { partyId: true, role: true, isFirmClient: true, cabinetId: true },
    });
    const client = await prisma.client.findUniqueOrThrow({
      where: { id: clientA },
      select: { partyId: true },
    });
    expect(link.partyId).toBe(client.partyId);
    expect(link.role).toBe("DEFENDANT");
    expect(link.isFirmClient).toBe(true);
    expect(link.cabinetId).toBe(cabinetA);
  });

  it("opens no dossier at all when the named client does not exist", async () => {
    const internalReference = nextReference();
    const outcome = await dossiers.create(lawyerContextA(), {
      internalReference,
      title: "بلا موكل",
      client: { clientId: randomUUID(), role: "PLAINTIFF" },
    } as never);

    expect(outcome.status).toBe("CLIENT_NOT_FOUND");
    // The whole point of the invariant: no client-less file was left behind.
    expect(
      await prisma.dossier.findFirst({ where: { cabinetId: cabinetA, internalReference } }),
    ).toBeNull();
  });

  it("refuses another cabinet's client and writes nothing", async () => {
    const internalReference = nextReference();
    const outcome = await dossiers.create(lawyerContextA(), {
      internalReference,
      title: "موكل من مكتب آخر",
      client: { clientId: clientB, role: "PLAINTIFF" },
    } as never);

    expect(outcome.status).toBe("CLIENT_NOT_FOUND");
    expect(
      await prisma.dossier.findFirst({ where: { cabinetId: cabinetA, internalReference } }),
    ).toBeNull();
  });

  it("refuses to open a file for an archived client", async () => {
    const internalReference = nextReference();
    const outcome = await dossiers.create(lawyerContextA(), {
      internalReference,
      title: "موكل مؤرشف",
      client: { clientId: archivedClientA, role: "PLAINTIFF" },
    } as never);

    expect(outcome.status).toBe("CLIENT_ARCHIVED");
    expect(
      await prisma.dossier.findFirst({ where: { cabinetId: cabinetA, internalReference } }),
    ).toBeNull();
  });

  // --- Intake with parties ----------------------------------------------------

  /** Everything intake may need: the dossier, party, and client permissions. */
  const intakePermissions: FunctionalPermission[] = [...fullDossierPermissions, "client.create"];

  /** A fictional party in cabinet A with no client row. */
  async function createPartyA(displayName: string): Promise<string> {
    const party = await prisma.party.create({
      data: { cabinetId: cabinetA, type: "PERSON", displayName, searchName: displayName },
      select: { id: true },
    });
    return party.id;
  }

  /** Parties carrying `marker` in their name — how a refusal is shown to write none. */
  const partiesNamed = (marker: string) =>
    prisma.party.count({ where: { displayName: { contains: marker } } });

  it("opens a file with a new client identity, a new opponent, and an existing one in one write", async () => {
    const marker = `intake-${randomUUID().slice(0, 8)}`;
    const existingOpponent = await createPartyA(`خصم قائم ${marker}`);
    const openedAt = new Date("2026-02-01T00:00:00.000Z");

    const outcome = await dossiers.create(lawyerContextA(intakePermissions), {
      internalReference: nextReference(),
      title: "ملف بأطرافه",
      openedAt,
      client: {
        party: { type: "PERSON", displayName: `موكل جديد ${marker}` },
        role: "PLAINTIFF",
      },
      parties: [
        {
          party: {
            type: "COMPANY",
            displayName: `شركة خصم ${marker}`,
            registrationNumber: "RC-TEST-1",
          },
          role: "DEFENDANT",
          notes: "ملاحظة",
        },
        { partyId: existingOpponent, role: "OTHER", roleLabel: "مسؤول مدني" },
      ],
    } as never);
    expect(outcome.status).toBe("OK");
    if (outcome.status !== "OK") return;

    const links = await prisma.caseParty.findMany({
      where: { dossierId: outcome.dossier.id },
      select: {
        partyId: true,
        role: true,
        roleLabel: true,
        isFirmClient: true,
        notes: true,
        cabinetId: true,
        party: {
          select: { displayName: true, searchName: true, type: true, cabinetId: true },
        },
      },
    });
    expect(links).toHaveLength(3);
    for (const link of links) {
      expect(link.cabinetId).toBe(cabinetA);
      expect(link.party.cabinetId).toBe(cabinetA);
    }

    const clientLink = links.find((link) => link.isFirmClient)!;
    expect(clientLink.role).toBe("PLAINTIFF");
    expect(clientLink.party.displayName).toBe(`موكل جديد ${marker}`);
    // The same search key PartyService.create writes.
    expect(clientLink.party.searchName).toBe(normalizePartyName(`موكل جديد ${marker}`));
    const client = await prisma.client.findFirstOrThrow({
      where: { partyId: clientLink.partyId },
      select: { cabinetId: true, status: true, clientSince: true, archivedAt: true },
    });
    expect(client).toMatchObject({ cabinetId: cabinetA, status: "ACTIVE", archivedAt: null });
    expect(client.clientSince?.toISOString()).toBe(openedAt.toISOString());

    const opponents = links.filter((link) => !link.isFirmClient);
    const company = opponents.find((link) => link.party.type === "COMPANY")!;
    expect(company).toMatchObject({ role: "DEFENDANT", notes: "ملاحظة", roleLabel: null });
    const existing = opponents.find((link) => link.partyId === existingOpponent)!;
    expect(existing).toMatchObject({ role: "OTHER", roleLabel: "مسؤول مدني" });

    // Opponents are never registered as clients.
    expect(
      await prisma.client.count({
        where: { partyId: { in: opponents.map((link) => link.partyId) } },
      }),
    ).toBe(0);
  });

  it("reuses the client row of a party that is already a client", async () => {
    const before = await prisma.client.count({ where: { cabinetId: cabinetA } });
    const { partyId } = await prisma.client.findUniqueOrThrow({
      where: { id: clientA },
      select: { partyId: true },
    });

    // No client.create: reusing an existing client registers nobody.
    const outcome = await dossiers.create(lawyerContextA(), {
      internalReference: nextReference(),
      title: "موكل قائم عبر الطرف",
      client: { partyId, role: "DEFENDANT" },
    } as never);
    expect(outcome.status).toBe("OK");
    if (outcome.status !== "OK") return;

    expect(await prisma.client.count({ where: { cabinetId: cabinetA } })).toBe(before);
    const link = await prisma.caseParty.findFirstOrThrow({
      where: { dossierId: outcome.dossier.id, isFirmClient: true },
      select: { partyId: true },
    });
    expect(link.partyId).toBe(partyId);

    const linked = await prisma.auditEvent.findFirstOrThrow({
      where: { cabinetId: cabinetA, action: "dossier.client_linked" },
      orderBy: { createdAt: "desc" },
      select: { metadata: true },
    });
    expect(linked.metadata).toMatchObject({ dossierId: outcome.dossier.id, clientId: clientA });
  });

  it("registers an existing party as a client only with client.create", async () => {
    const partyId = await createPartyA(`طرف بلا موكل ${randomUUID().slice(0, 8)}`);
    const input = {
      title: "تسجيل موكل عند فتح الملف",
      client: { partyId, role: "PLAINTIFF" },
    };

    const internalReference = nextReference();
    const denied = await dossiers.create(lawyerContextA(), {
      ...input,
      internalReference,
    } as never);
    expect(denied.status).toBe("PERMISSION_DENIED");
    expect(await prisma.client.count({ where: { partyId } })).toBe(0);
    expect(
      await prisma.dossier.findFirst({ where: { cabinetId: cabinetA, internalReference } }),
    ).toBeNull();

    const allowed = await dossiers.create(lawyerContextA(intakePermissions), {
      ...input,
      internalReference: nextReference(),
    } as never);
    expect(allowed.status).toBe("OK");
    expect(await prisma.client.count({ where: { partyId, archivedAt: null } })).toBe(1);
  });

  it("refuses a party whose client relationship is archived", async () => {
    const { partyId } = await prisma.client.findUniqueOrThrow({
      where: { id: archivedClientA },
      select: { partyId: true },
    });
    const internalReference = nextReference();
    const outcome = await dossiers.create(lawyerContextA(intakePermissions), {
      internalReference,
      title: "موكل مؤرشف عبر الطرف",
      client: { partyId, role: "PLAINTIFF" },
    } as never);

    expect(outcome.status).toBe("CLIENT_ARCHIVED");
    expect(
      await prisma.dossier.findFirst({ where: { cabinetId: cabinetA, internalReference } }),
    ).toBeNull();
  });

  it("refuses further parties without party.manage and writes nothing", async () => {
    const marker = `deny-${randomUUID().slice(0, 8)}`;
    const internalReference = nextReference();
    const withoutPartyManage = lawyerContextA(
      intakePermissions.filter((permission) => permission !== "party.manage"),
    );

    const outcome = await dossiers.create(withoutPartyManage, {
      internalReference,
      title: "بلا صلاحية الأطراف",
      client: { clientId: clientA, role: "PLAINTIFF" },
      parties: [{ party: { type: "PERSON", displayName: `خصم ${marker}` }, role: "DEFENDANT" }],
    } as never);

    expect(outcome.status).toBe("PERMISSION_DENIED");
    expect(
      await prisma.dossier.findFirst({ where: { cabinetId: cabinetA, internalReference } }),
    ).toBeNull();
    expect(await partiesNamed(marker)).toBe(0);
  });

  it("refuses a new client identity without party.manage and client.create", async () => {
    const marker = `deny-client-${randomUUID().slice(0, 8)}`;
    for (const permissions of [
      fullDossierPermissions, // party.manage, no client.create
      intakePermissions.filter((permission) => permission !== "party.manage"),
    ]) {
      const internalReference = nextReference();
      const outcome = await dossiers.create(lawyerContextA(permissions), {
        internalReference,
        title: "موكل جديد بلا صلاحية",
        client: { party: { type: "PERSON", displayName: `موكل ${marker}` }, role: "PLAINTIFF" },
      } as never);

      expect(outcome.status).toBe("PERMISSION_DENIED");
      expect(
        await prisma.dossier.findFirst({ where: { cabinetId: cabinetA, internalReference } }),
      ).toBeNull();
    }
    expect(await partiesNamed(marker)).toBe(0);
  });

  it("refuses an unknown party id and writes nothing — not even the new identities", async () => {
    const marker = `unknown-${randomUUID().slice(0, 8)}`;
    const internalReference = nextReference();

    const outcome = await dossiers.create(lawyerContextA(intakePermissions), {
      internalReference,
      title: "طرف مجهول",
      client: { party: { type: "PERSON", displayName: `موكل ${marker}` }, role: "PLAINTIFF" },
      parties: [
        { party: { type: "PERSON", displayName: `خصم ${marker}` }, role: "DEFENDANT" },
        { partyId: randomUUID(), role: "DEFENDANT" },
      ],
    } as never);

    expect(outcome).toEqual({ status: "PARTY_NOT_FOUND", field: "parties.1.partyId" });
    expect(
      await prisma.dossier.findFirst({ where: { cabinetId: cabinetA, internalReference } }),
    ).toBeNull();
    expect(await partiesNamed(marker)).toBe(0);
  });

  it("treats another cabinet's party as unknown, for the client and for an opponent", async () => {
    const { partyId: foreignParty } = await prisma.client.findUniqueOrThrow({
      where: { id: clientB },
      select: { partyId: true },
    });

    const asClientRef = nextReference();
    const asClient = await dossiers.create(lawyerContextA(intakePermissions), {
      internalReference: asClientRef,
      title: "موكل من مكتب آخر",
      client: { partyId: foreignParty, role: "PLAINTIFF" },
    } as never);
    expect(asClient).toEqual({ status: "PARTY_NOT_FOUND", field: "client.partyId" });

    const asOpponentRef = nextReference();
    const asOpponent = await dossiers.create(lawyerContextA(intakePermissions), {
      internalReference: asOpponentRef,
      title: "خصم من مكتب آخر",
      client: { clientId: clientA, role: "PLAINTIFF" },
      parties: [{ partyId: foreignParty, role: "DEFENDANT" }],
    } as never);
    expect(asOpponent).toEqual({ status: "PARTY_NOT_FOUND", field: "parties.0.partyId" });

    expect(
      await prisma.dossier.count({
        where: { internalReference: { in: [asClientRef, asOpponentRef] } },
      }),
    ).toBe(0);
    expect(await prisma.caseParty.count({ where: { partyId: foreignParty } })).toBe(0);
  });

  it("refuses an archived party as an opponent", async () => {
    const partyId = await createPartyA(`طرف مؤرشف ${randomUUID().slice(0, 8)}`);
    await prisma.party.update({ where: { id: partyId }, data: { deletedAt: new Date() } });

    const outcome = await dossiers.create(lawyerContextA(intakePermissions), {
      internalReference: nextReference(),
      title: "خصم مؤرشف",
      client: { clientId: clientA, role: "PLAINTIFF" },
      parties: [{ partyId, role: "DEFENDANT" }],
    } as never);
    expect(outcome).toEqual({ status: "PARTY_NOT_FOUND", field: "parties.0.partyId" });
  });

  it("refuses the client's own party again as an opponent", async () => {
    // The schema cannot see this: it only knows the client by its client id.
    const { partyId } = await prisma.client.findUniqueOrThrow({
      where: { id: clientA },
      select: { partyId: true },
    });
    const internalReference = nextReference();
    const outcome = await dossiers.create(lawyerContextA(intakePermissions), {
      internalReference,
      title: "الموكل خصماً",
      client: { clientId: clientA, role: "PLAINTIFF" },
      parties: [{ partyId, role: "DEFENDANT" }],
    } as never);

    expect(outcome).toEqual({ status: "DUPLICATE_PARTY", field: "parties.0.partyId" });
    expect(
      await prisma.dossier.findFirst({ where: { cabinetId: cabinetA, internalReference } }),
    ).toBeNull();
  });

  it("rolls back the new identities when the internal reference collides", async () => {
    const marker = `rollback-${randomUUID().slice(0, 8)}`;
    const internalReference = nextReference();
    await createDossier({ internalReference });

    const outcome = await dossiers.create(lawyerContextA(intakePermissions), {
      internalReference,
      title: "رقم مكرر",
      client: { party: { type: "PERSON", displayName: `موكل ${marker}` }, role: "PLAINTIFF" },
      parties: [{ party: { type: "PERSON", displayName: `خصم ${marker}` }, role: "DEFENDANT" }],
    } as never);

    expect(outcome.status).toBe("CONFLICT");
    expect(await partiesNamed(marker)).toBe(0);
  });

  it("audits every intake row with ids and closed vocabulary only", async () => {
    const marker = `audit-${randomUUID().slice(0, 8)}`;
    const outcome = await dossiers.create(lawyerContextA(intakePermissions), {
      internalReference: nextReference(),
      title: "تدقيق الأطراف",
      client: { party: { type: "PERSON", displayName: `موكل ${marker}` }, role: "PLAINTIFF" },
      parties: [{ party: { type: "PERSON", displayName: `خصم ${marker}` }, role: "DEFENDANT" }],
    } as never);
    expect(outcome.status).toBe("OK");
    if (outcome.status !== "OK") return;

    const links = await prisma.caseParty.findMany({
      where: { dossierId: outcome.dossier.id },
      select: { id: true, partyId: true, isFirmClient: true },
    });
    const partyIds = links.map((link) => link.partyId);
    const opponent = links.find((link) => !link.isFirmClient)!;

    const events = await prisma.auditEvent.findMany({
      where: {
        cabinetId: cabinetA,
        OR: [
          { metadata: { path: ["dossierId"], equals: outcome.dossier.id } },
          { action: { in: ["party.created", "client.created"] } },
        ],
      },
      select: { action: true, metadata: true },
    });
    const forThisIntake = events.filter((event) => {
      const metadata = event.metadata as Record<string, unknown>;
      return (
        metadata.dossierId === outcome.dossier.id || partyIds.includes(metadata.partyId as string)
      );
    });

    expect(forThisIntake.map((event) => event.action).sort()).toEqual(
      [
        "client.created",
        "dossier.client_linked",
        "dossier.created",
        "party.created",
        "party.created",
        "party.linked_to_dossier",
      ].sort(),
    );
    expect(
      forThisIntake.find((event) => event.action === "party.linked_to_dossier")?.metadata,
    ).toMatchObject({ casePartyId: opponent.id, isFirmClient: false, role: "DEFENDANT" });
    // §6: no name ever reaches the audit trail.
    expect(JSON.stringify(forThisIntake)).not.toContain(marker);
  });

  it("clears optional details with null and keeps the rest", async () => {
    const id = await createDossier({
      courtReference: "123/2026",
      court: "المحكمة الابتدائية",
      city: "الرباط",
      chamber: "الغرفة المدنية",
      notes: "ملاحظة",
      openedAt: new Date("2026-01-01T00:00:00.000Z"),
    });

    const outcome = await dossiers.update(lawyerContextA(), id, {
      courtReference: null,
      court: null,
      city: null,
      chamber: null,
      notes: null,
      openedAt: null,
    });
    expect(outcome.status).toBe("OK");

    const row = await prisma.dossier.findUniqueOrThrow({
      where: { id },
      select: {
        courtReference: true,
        court: true,
        city: true,
        chamber: true,
        notes: true,
        openedAt: true,
        title: true,
      },
    });
    expect(row).toEqual({
      courtReference: null,
      court: null,
      city: null,
      chamber: null,
      notes: null,
      openedAt: null,
      title: "ملف اختبار",
    });
  });

  it("refuses a duplicate internal reference inside one cabinet", async () => {
    const internalReference = nextReference();
    await dossiers.create(lawyerContextA(), {
      internalReference,
      title: "الأول",
      client: { clientId: clientA, role: "PLAINTIFF" },
    } as never);

    const second = await dossiers.create(lawyerContextA(), {
      internalReference,
      title: "الثاني",
      client: { clientId: clientA, role: "PLAINTIFF" },
    } as never);

    expect(second.status).toBe("CONFLICT");
  });

  it("allows another cabinet to use the same file number", async () => {
    // 2026/001 in two firms is ordinary; the reference is unique per cabinet.
    const internalReference = nextReference();
    await dossiers.create(lawyerContextA(), {
      internalReference,
      title: "أ",
      client: { clientId: clientA, role: "PLAINTIFF" },
    } as never);
    const inB = await dossiers.create(lawyerContextB(), {
      internalReference,
      title: "ب",
      client: { clientId: clientB, role: "PLAINTIFF" },
    } as never);

    expect(inB.status).toBe("OK");
  });

  it("updates the matter and bumps the version", async () => {
    const id = await createDossier();
    const updated = await dossiers.update(lawyerContextA(), id, {
      stage: "APPEAL",
      nextActionText: "إيداع المقال الاستئنافي",
      nextActionAt: new Date("2026-09-01T00:00:00.000Z"),
    });

    expect(updated.status).toBe("OK");
    const row = await prisma.dossier.findUniqueOrThrow({
      where: { id },
      select: { stage: true, version: true, updatedBy: true },
    });
    expect(row.stage).toBe("APPEAL");
    expect(row.version).toBe(2);
    expect(row.updatedBy).toBe(lawyerA);
  });

  it("archives instead of deleting, and keeps the file out of the default list", async () => {
    const id = await createDossier();
    expect((await dossiers.archive(lawyerContextA(), id)).status).toBe("OK");

    const row = await prisma.dossier.findUniqueOrThrow({
      where: { id },
      select: { status: true, archivedAt: true, archivedBy: true },
    });
    expect(row.status).toBe("ARCHIVED");
    expect(row.archivedAt).not.toBeNull();
    expect(row.archivedBy).toBe(lawyerA);

    const listed = await dossiers.list(lawyerContextA(), {
      includeArchived: false,
      page: 1,
      pageSize: 100,
    } as never);
    expect(listed.items.map((d) => d.id)).not.toContain(id);

    const withArchived = await dossiers.list(lawyerContextA(), {
      includeArchived: true,
      page: 1,
      pageSize: 100,
    } as never);
    expect(withArchived.items.map((d) => d.id)).toContain(id);
  });

  it("archiving twice is not an error", async () => {
    const id = await createDossier();
    expect((await dossiers.archive(lawyerContextA(), id)).status).toBe("OK");
    expect((await dossiers.archive(lawyerContextA(), id)).status).toBe("OK");
  });

  // --- Confidentiality ------------------------------------------------------

  it("requires dossier.restrict to mark a file confidential", async () => {
    const withoutRestrict = lawyerContextA(["dossier.view", "dossier.create", "dossier.update"]);

    const created = await dossiers.create(withoutRestrict, {
      client: { clientId: clientA, role: "PLAINTIFF" },
      internalReference: nextReference(),
      title: "سري",
      isRestricted: true,
    } as never);
    expect(created.status).toBe("RESTRICTION_DENIED");

    const id = await createDossier();
    const updated = await dossiers.update(withoutRestrict, id, { isRestricted: true });
    expect(updated.status).toBe("RESTRICTION_DENIED");
  });

  // --- Access modes ---------------------------------------------------------

  it("ALL_NON_RESTRICTED sees ordinary files but not a confidential one", async () => {
    const ordinary = await createDossier();
    const confidential = await createDossier({ isRestricted: true });

    const visible = await dossiers.list(assistantContextA("ALL_NON_RESTRICTED"), {
      includeArchived: false,
      page: 1,
      pageSize: 100,
    } as never);
    const ids = visible.items.map((d) => d.id);

    expect(ids).toContain(ordinary);
    expect(ids).not.toContain(confidential);
    expect(
      await dossiers.findById(assistantContextA("ALL_NON_RESTRICTED"), confidential),
    ).toBeNull();
  });

  it("ASSIGNED_ONLY sees exactly the files it is assigned to", async () => {
    const assigned = await createDossier();
    const unassigned = await createDossier();

    expect(
      (await assignments.assign(lawyerContextA(), assigned, assistantMembershipA)).status,
    ).toBe("OK");

    const context = assistantContextA("ASSIGNED_ONLY");
    expect(await dossiers.findById(context, assigned)).not.toBeNull();
    expect(await dossiers.findById(context, unassigned)).toBeNull();

    const listed = await dossiers.list(context, {
      includeArchived: false,
      page: 1,
      pageSize: 100,
    } as never);
    const ids = listed.items.map((d) => d.id);
    expect(ids).toContain(assigned);
    expect(ids).not.toContain(unassigned);
    // The count must agree with the rows: a total that includes an invisible
    // file discloses that it exists.
    expect(listed.total).toBe(listed.items.length);
  });

  it("SELECTED_ONLY sees only explicit ALLOW rules, not assignments", async () => {
    const allowedDossier = await createDossier();
    const assignedDossier = await createDossier();

    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        membershipId: assistantMembershipA,
        dossierId: allowedDossier,
        effect: "ALLOW",
        reason: "selected for this matter",
      },
    });
    await assignments.assign(lawyerContextA(), assignedDossier, assistantMembershipA);

    const context = assistantContextA("SELECTED_ONLY");
    expect(await dossiers.findById(context, allowedDossier)).not.toBeNull();
    expect(await dossiers.findById(context, assignedDossier)).toBeNull();
  });

  it("ALL_EXCEPT_DENIED sees everything except a denied file — and still not a confidential one", async () => {
    const ordinary = await createDossier();
    const deniedDossier = await createDossier();
    const confidential = await createDossier({ isRestricted: true });

    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        membershipId: assistantMembershipA,
        dossierId: deniedDossier,
        effect: "DENY",
        reason: "conflict of interest",
      },
    });

    const context = assistantContextA("ALL_EXCEPT_DENIED");
    expect(await dossiers.findById(context, ordinary)).not.toBeNull();
    expect(await dossiers.findById(context, deniedDossier)).toBeNull();
    expect(await dossiers.findById(context, confidential)).toBeNull();
  });

  it("NONE sees nothing at all", async () => {
    const dossierId = await createDossier();
    const context = assistantContextA("NONE");

    expect(await dossiers.findById(context, dossierId)).toBeNull();
    const listed = await dossiers.list(context, {
      includeArchived: true,
      page: 1,
      pageSize: 100,
    } as never);
    expect(listed.items).toEqual([]);
    expect(listed.total).toBe(0);
  });

  it("an explicit DENY overrides an assignment", async () => {
    const dossierId = await createDossier();
    await assignments.assign(lawyerContextA(), dossierId, assistantMembershipA);
    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        membershipId: assistantMembershipA,
        dossierId,
        effect: "DENY",
        reason: "explicitly removed from this matter",
      },
    });

    expect(await dossiers.findById(assistantContextA("ASSIGNED_ONLY"), dossierId)).toBeNull();
  });

  it("an explicit ALLOW opens a confidential file, an expired one does not", async () => {
    const confidential = await createDossier({ isRestricted: true });
    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        membershipId: assistantMembershipA,
        dossierId: confidential,
        effect: "ALLOW",
        reason: "temporary cover",
        validUntil: new Date("2020-01-01T00:00:00.000Z"),
      },
    });

    // The window closed years ago, so the ALLOW no longer allows.
    expect(
      await dossiers.findById(assistantContextA("ALL_NON_RESTRICTED"), confidential),
    ).toBeNull();
  });

  // --- Tenancy --------------------------------------------------------------

  it("a dossier in another cabinet is invisible, not forbidden", async () => {
    const inA = await createDossier();

    expect(await dossiers.findById(lawyerContextB(), inA)).toBeNull();
    const listed = await dossiers.list(lawyerContextB(), {
      includeArchived: true,
      page: 1,
      pageSize: 100,
    } as never);
    expect(listed.items.map((d) => d.id)).not.toContain(inA);
  });

  it("RLS blocks a cross-cabinet write even when the id is known", async () => {
    const inA = await createDossier();

    const updated = await dossiers.update(lawyerContextB(), inA, { title: "اختطاف" });
    expect(updated.status).toBe("NOT_FOUND");

    const row = await prisma.dossier.findUniqueOrThrow({
      where: { id: inA },
      select: { title: true },
    });
    expect(row.title).not.toBe("اختطاف");
  });

  // --- Assignments ----------------------------------------------------------

  it("lists assignments and refuses a duplicate", async () => {
    const dossierId = await createDossier();

    const first = await assignments.assign(lawyerContextA(), dossierId, assistantMembershipA);
    expect(first.status).toBe("OK");

    const again = await assignments.assign(lawyerContextA(), dossierId, assistantMembershipA);
    expect(again.status).toBe("CONFLICT");

    const listed = await assignments.listForDossier(lawyerContextA(), dossierId);
    expect(listed.status).toBe("OK");
    if (listed.status === "OK") {
      expect(listed.assignments.map((a) => a.membershipId)).toEqual([assistantMembershipA]);
    }
  });

  it("a lawyer can staff their own file with an assistant", async () => {
    // The product requirement: no team administrator needed to put an assistant
    // on a matter. The LAWYER preset holds dossier.assign and no team.manage_*.
    const lawyerPreset = [...ROLE_PRESET_PERMISSIONS.LAWYER];
    expect(lawyerPreset).toContain("dossier.assign");
    expect(lawyerPreset.some((p) => p.startsWith("team.manage"))).toBe(false);

    const dossierId = await createDossier();
    const asPreset: DossierContext = {
      ...lawyerContextA(),
      actorSubject: subject(lawyerPreset as FunctionalPermission[]),
    };

    expect((await assignments.assign(asPreset, dossierId, assistantMembershipA)).status).toBe("OK");
    expect((await assignments.unassign(asPreset, dossierId, assistantMembershipA)).status).toBe(
      "OK",
    );
  });

  it("an assistant who may edit a file still cannot staff it", async () => {
    // dossier.update is not dossier.assign: editing a matter must not let an
    // assistant hand a colleague access to it.
    expect(assistantPresetPermissions).toContain("dossier.update");
    expect(assistantPresetPermissions).not.toContain("dossier.assign");

    const dossierId = await createDossier();
    await assignments.assign(lawyerContextA(), dossierId, assistantMembershipA);

    const asAssistant: DossierContext = {
      cabinetId: cabinetA,
      actorUserId: assistantA,
      actorMembershipId: assistantMembershipA,
      actorSubject: subject(assistantPresetPermissions, "ASSIGNED_ONLY"),
      requestId: "req-dossier",
    };

    // They can open the file they are assigned to...
    expect(await dossiers.findById(asAssistant, dossierId)).not.toBeNull();
    // ...and still cannot add or remove anyone on it.
    expect((await assignments.assign(asAssistant, dossierId, lawyerMembershipA)).status).toBe(
      "PERMISSION_DENIED",
    );
    expect((await assignments.unassign(asAssistant, dossierId, assistantMembershipA)).status).toBe(
      "PERMISSION_DENIED",
    );
  });

  it("an assistant granted dossier.assign explicitly can staff a file", async () => {
    // A custom grant on the membership is the supported escape hatch.
    const dossierId = await createDossier();
    await assignments.assign(lawyerContextA(), dossierId, assistantMembershipA);

    const withGrant: DossierContext = {
      cabinetId: cabinetA,
      actorUserId: assistantA,
      actorMembershipId: assistantMembershipA,
      actorSubject: subject([...assistantPresetPermissions, "dossier.assign"], "ASSIGNED_ONLY"),
      requestId: "req-dossier",
    };

    expect((await assignments.assign(withGrant, dossierId, lawyerMembershipA)).status).toBe("OK");
  });

  it("being assigned grants no dossier action by itself", async () => {
    // Assignment satisfies isAssigned and nothing else: the assignee still needs
    // their own functional permissions, and the evaluator stays authoritative.
    const dossierId = await createDossier();
    await assignments.assign(lawyerContextA(), dossierId, assistantMembershipA);

    const viewOnly: DossierContext = {
      cabinetId: cabinetA,
      actorUserId: assistantA,
      actorMembershipId: assistantMembershipA,
      actorSubject: subject(["dossier.view"], "ASSIGNED_ONLY"),
      requestId: "req-dossier",
    };

    expect(await dossiers.findById(viewOnly, dossierId)).not.toBeNull();
    expect((await dossiers.update(viewOnly, dossierId, { isRestricted: true })).status).toBe(
      "RESTRICTION_DENIED",
    );
    expect((await assignments.assign(viewOnly, dossierId, lawyerMembershipA)).status).toBe(
      "PERMISSION_DENIED",
    );
  });

  it("refuses to assign a membership from another cabinet", async () => {
    const dossierId = await createDossier();

    const outcome = await assignments.assign(lawyerContextA(), dossierId, lawyerMembershipB);
    expect(outcome.status).toBe("MEMBERSHIP_NOT_FOUND");
  });

  it("refuses to assign a suspended membership", async () => {
    const dossierId = await createDossier();
    const suspendedUser = randomUUID();
    await prisma.user.create({
      data: {
        id: suspendedUser,
        oidcSubject: `s-${suspendedUser}`,
        email: `${suspendedUser}@x.test`,
        displayName: "SU",
      },
    });
    const suspended = await prisma.membership.create({
      data: {
        cabinetId: cabinetA,
        userId: suspendedUser,
        status: "SUSPENDED",
        rolePreset: "SECRETARY",
        accessMode: "ASSIGNED_ONLY",
      },
      select: { id: true },
    });

    const outcome = await assignments.assign(lawyerContextA(), dossierId, suspended.id);
    expect(outcome.status).toBe("MEMBERSHIP_NOT_FOUND");

    await prisma.membership.delete({ where: { id: suspended.id } });
    await prisma.user.delete({ where: { id: suspendedUser } });
  });

  it("unassigning actually removes access", async () => {
    const dossierId = await createDossier();
    await assignments.assign(lawyerContextA(), dossierId, assistantMembershipA);

    const context = assistantContextA("ASSIGNED_ONLY");
    expect(await dossiers.findById(context, dossierId)).not.toBeNull();

    expect(
      (await assignments.unassign(lawyerContextA(), dossierId, assistantMembershipA)).status,
    ).toBe("OK");
    expect(await dossiers.findById(context, dossierId)).toBeNull();

    expect(
      (await assignments.unassign(lawyerContextA(), dossierId, assistantMembershipA)).status,
    ).toBe("NOT_FOUND");
  });

  it("assignment routes on an inaccessible dossier report it as missing", async () => {
    const inA = await createDossier();

    expect((await assignments.listForDossier(lawyerContextB(), inA)).status).toBe(
      "DOSSIER_NOT_ACCESSIBLE",
    );
    expect((await assignments.assign(lawyerContextB(), inA, lawyerMembershipB)).status).toBe(
      "DOSSIER_NOT_ACCESSIBLE",
    );
  });

  // --- Parties against a real dossier ---------------------------------------

  it("links a party to a real dossier and filters by the dossier's access", async () => {
    const dossierId = await createDossier();
    const partyContext = { ...lawyerContextA(), requestId: "req-party" };
    const created = await parties.create(partyContext, {
      type: "PERSON",
      displayName: "خديجة الفاسي",
    });
    expect(created.status).toBe("OK");

    const link = await caseParties.linkToDossier(partyContext, dossierId, {
      partyId: created.party.id,
      role: "PLAINTIFF",
      isFirmClient: true,
    });
    expect(link.status).toBe("OK");

    // The assistant is not assigned, so the party's involvement in this file is
    // absent from their view of the party — not reported as denied.
    const seen = await parties.findById(
      { ...assistantContextA("ASSIGNED_ONLY"), requestId: "req-party" },
      created.party.id,
    );
    expect(seen?.caseParties).toEqual([]);
  });

  it("a case party cannot reference a dossier that does not exist", async () => {
    // The foreign key added in 20260813000000_dossier is the guarantee; without
    // it a link could point at nothing forever.
    const created = await parties.create(
      { ...lawyerContextA(), requestId: "req-party" },
      { type: "COMPANY", displayName: "شركة الوهم" },
    );

    await expect(
      prisma.caseParty.create({
        data: {
          cabinetId: cabinetA,
          dossierId: randomUUID(),
          partyId: created.party.id,
          role: "DEFENDANT",
        },
      }),
    ).rejects.toThrow();
  });

  it("an access rule cannot reference a dossier that does not exist", async () => {
    await expect(
      prisma.dossierAccessRule.create({
        data: {
          cabinetId: cabinetA,
          membershipId: assistantMembershipA,
          dossierId: randomUUID(),
          effect: "ALLOW",
          reason: "ghost",
        },
      }),
    ).rejects.toThrow();
  });

  it("archiving a dossier keeps its parties", async () => {
    const dossierId = await createDossier();
    const partyContext = { ...lawyerContextA(), requestId: "req-party" };
    const created = await parties.create(partyContext, {
      type: "PERSON",
      displayName: "عمر الطيب",
    });
    await caseParties.linkToDossier(partyContext, dossierId, {
      partyId: created.party.id,
      role: "DEFENDANT",
      isFirmClient: false,
    });

    await dossiers.archive(lawyerContextA(), dossierId);

    // Two links survive, and they stay distinguishable: the موكل the file was
    // opened for (written by `create`) and the الطرف it is against. Archiving a
    // file removes neither, and never conflates the two.
    const links = await prisma.caseParty.findMany({
      where: { dossierId, deletedAt: null },
      select: { partyId: true, isFirmClient: true, role: true },
    });
    expect(links).toHaveLength(2);
    expect(links.filter((link) => link.isFirmClient)).toHaveLength(1);
    expect(links.find((link) => link.partyId === created.party.id)).toMatchObject({
      isFirmClient: false,
      role: "DEFENDANT",
    });
  });

  // --- Audit ----------------------------------------------------------------

  it("audits every write with ids only", async () => {
    const dossierId = await createDossier({ title: "ملف يخضع للتدقيق" });
    await assignments.assign(lawyerContextA(), dossierId, assistantMembershipA);
    await assignments.unassign(lawyerContextA(), dossierId, assistantMembershipA);
    // Restriction goes last on purpose. `canAccessDossier` requires an explicit
    // ALLOW on a restricted file for EVERY access mode, so once this flag is set
    // even the ALL_NON_RESTRICTED lawyer who set it can no longer reach the
    // dossier without one. Archiving is therefore done before it too.
    await dossiers.archive(lawyerContextA(), dossierId);
    await dossiers.update(lawyerContextA(), dossierId, { isRestricted: true });

    const events = await prisma.auditEvent.findMany({
      where: { cabinetId: cabinetA },
      select: { action: true, severity: true, metadata: true },
    });
    const forDossier = events.filter(
      (event) => (event.metadata as { dossierId?: string } | null)?.dossierId === dossierId,
    );
    const actions = forDossier.map((event) => event.action);

    expect(actions).toContain("dossier.created");
    expect(actions).toContain("dossier.restriction_changed");
    expect(actions).toContain("dossier.assigned");
    expect(actions).toContain("dossier.unassigned");
    expect(actions).toContain("dossier.archived");

    // Access-widening and confidentiality changes are security-relevant.
    const restriction = forDossier.find((e) => e.action === "dossier.restriction_changed");
    expect(restriction?.severity).toBe("WARNING");

    // No legal content in the trail — the title never leaves the dossier row.
    expect(JSON.stringify(forDossier)).not.toContain("ملف يخضع للتدقيق");
  });

  // --- Pagination -----------------------------------------------------------

  it("paginates and never exceeds the requested page size", async () => {
    await createDossier();
    await createDossier();
    await createDossier();

    const page = await dossiers.list(lawyerContextA(), {
      includeArchived: true,
      page: 1,
      pageSize: 2,
    } as never);

    expect(page.items.length).toBeLessThanOrEqual(2);
    expect(page.total).toBeGreaterThanOrEqual(3);
  });
});
