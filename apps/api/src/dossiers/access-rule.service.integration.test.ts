import { randomUUID } from "node:crypto";

import {
  EMERGENCY_ACCESS_REASON_PREFIX,
  ROLE_PRESET_PERMISSIONS,
  type AuthzSubject,
  type DossierAccessMode,
  type FunctionalPermission,
} from "@dossier-calm/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";
import { DossierAccessRuleService } from "./access-rule.service.js";
import { DossierAssignmentService } from "./assignment.service.js";
import { DossierService, type DossierContext } from "./dossier.service.js";

// Per-dossier ALLOW/DENY administration against real Postgres: who may write a
// rule, what a written rule does to the evaluator, the validity window, the
// restriction self-access guarantee, and the audit trail. DB-gated like the
// sibling integration suites.

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("dossier access rules", () => {
  const prisma = new PrismaService();
  const audit = new AuditService(prisma);
  const resolver = new DossierAccessResolver();
  const dossiers = new DossierService(prisma, audit, resolver);
  const assignments = new DossierAssignmentService(prisma, audit, resolver);
  const accessRules = new DossierAccessRuleService(prisma, audit, resolver);

  const cabinetA = randomUUID();
  const cabinetB = randomUUID();
  const lawyerA = randomUUID();
  const assistantA = randomUUID();
  const otherA = randomUUID();
  const lawyerB = randomUUID();

  let lawyerMembershipA = "";
  let assistantMembershipA = "";
  let otherMembershipA = "";
  let lawyerMembershipB = "";
  /** Every dossier is opened for a client, so cabinet A carries one. */
  let clientA = "";

  const lawyerPreset = [...ROLE_PRESET_PERMISSIONS.LAWYER] as FunctionalPermission[];
  const assistantPreset = [...ROLE_PRESET_PERMISSIONS.LEGAL_ASSISTANT] as FunctionalPermission[];

  function subject(
    permissions: FunctionalPermission[],
    accessMode: DossierAccessMode = "ALL_NON_RESTRICTED",
  ): AuthzSubject {
    return { membershipStatus: "ACTIVE", accessMode, permissions: new Set(permissions) };
  }

  /** The lawyer, with the real LAWYER preset unless a case overrides it. */
  function lawyerContext(permissions = lawyerPreset): DossierContext {
    return {
      cabinetId: cabinetA,
      actorUserId: lawyerA,
      actorMembershipId: lawyerMembershipA,
      actorSubject: subject(permissions),
      requestId: "req-access-rule",
    };
  }

  function assistantContext(
    permissions = assistantPreset,
    accessMode: DossierAccessMode = "ALL_NON_RESTRICTED",
  ): DossierContext {
    return {
      cabinetId: cabinetA,
      actorUserId: assistantA,
      actorMembershipId: assistantMembershipA,
      actorSubject: subject(permissions, accessMode),
      requestId: "req-access-rule",
    };
  }

  function lawyerContextB(): DossierContext {
    return {
      cabinetId: cabinetB,
      actorUserId: lawyerB,
      actorMembershipId: lawyerMembershipB,
      actorSubject: subject(lawyerPreset),
      requestId: "req-access-rule",
    };
  }

  let reference = 0;
  const nextReference = () => `AR/${(reference += 1)}/${randomUUID().slice(0, 6)}`;

  async function createDossier(overrides: Record<string, unknown> = {}): Promise<string> {
    const outcome = await dossiers.create(lawyerContext(), {
      internalReference: nextReference(),
      title: "ملف قواعد الوصول",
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

  const listQuery = { effectiveOnly: false } as const;

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.cabinet.createMany({
      data: [
        { id: cabinetA, name: "Cabinet A" },
        { id: cabinetB, name: "Cabinet B" },
      ],
    });
    await prisma.user.createMany({
      data: [lawyerA, assistantA, otherA, lawyerB].map((id) => ({
        id,
        oidcSubject: `s-${id}`,
        email: `${id}@x.test`,
        displayName: "U",
      })),
    });
    const [la, aa, oa, lb] = await prisma.$transaction([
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
          cabinetId: cabinetA,
          userId: otherA,
          status: "ACTIVE",
          rolePreset: "SECRETARY",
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
    otherMembershipA = oa.id;
    lawyerMembershipB = lb.id;

    const party = await prisma.party.create({
      data: {
        cabinetId: cabinetA,
        type: "PERSON",
        displayName: "موكل قواعد الوصول",
        searchName: "موكل قواعد الوصول",
      },
      select: { id: true },
    });
    const client = await prisma.client.create({
      data: { cabinetId: cabinetA, partyId: party.id, status: "ACTIVE" },
      select: { id: true },
    });
    clientA = client.id;
  });

  afterAll(async () => {
    const cabinetIds = [cabinetA, cabinetB];
    await prisma.dossierAssignment.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.dossierAccessRule.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.caseParty.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.dossier.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.client.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.party.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.auditEvent.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.permissionGrant.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.membership.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.user.deleteMany({
      where: { id: { in: [lawyerA, assistantA, otherA, lawyerB] } },
    });
    await prisma.cabinet.deleteMany({ where: { id: { in: cabinetIds } } });
    await prisma.$disconnect();
  });

  // --- Authorization --------------------------------------------------------

  it("the LAWYER preset carries dossier.manage_access and no team administration", () => {
    // The whole point: a lawyer opens their own confidential file to a colleague
    // without cabinet-wide team administration.
    expect(lawyerPreset).toContain("dossier.manage_access");
    expect(lawyerPreset.some((p) => p.startsWith("team.manage"))).toBe(false);
    expect(assistantPreset).not.toContain("dossier.manage_access");
  });

  it("an authorized lawyer can list, create ALLOW, and create DENY", async () => {
    const dossierId = await createDossier();

    const allow = await accessRules.create(lawyerContext(), dossierId, {
      membershipId: assistantMembershipA,
      effect: "ALLOW",
      reason: "covering the hearing",
    });
    expect(allow.status).toBe("OK");

    const deny = await accessRules.create(lawyerContext(), dossierId, {
      membershipId: otherMembershipA,
      effect: "DENY",
      reason: "conflict of interest",
    });
    expect(deny.status).toBe("OK");

    const listed = await accessRules.listForDossier(lawyerContext(), dossierId, listQuery);
    expect(listed.status).toBe("OK");
    if (listed.status === "OK") {
      expect(listed.rules).toHaveLength(2);
      expect(listed.rules.map((r) => r.effect).sort()).toEqual(["ALLOW", "DENY"]);
      expect(listed.rules.every((r) => r.isEffective)).toBe(true);
    }
  });

  it("an assistant without the permission is denied, not 404", async () => {
    // They can reach the file, so the denial reveals nothing new about it.
    const dossierId = await createDossier();
    await assignments.assign(lawyerContext(), dossierId, assistantMembershipA);

    const outcome = await accessRules.create(assistantContext(), dossierId, {
      membershipId: otherMembershipA,
      effect: "ALLOW",
      reason: "trying it on",
    });

    expect(outcome.status).toBe("DENIED");
    if (outcome.status === "DENIED") {
      expect(outcome.decision.reason).toBe("MISSING_PERMISSION");
      expect(outcome.decision.missingPermission).toBe("dossier.manage_access");
    }
  });

  it("an assistant granted dossier.manage_access explicitly can manage rules", async () => {
    const dossierId = await createDossier();
    const withGrant = assistantContext([...assistantPreset, "dossier.manage_access"]);

    const created = await accessRules.create(withGrant, dossierId, {
      membershipId: otherMembershipA,
      effect: "ALLOW",
      reason: "delegated by the lawyer",
    });
    expect(created.status).toBe("OK");

    if (created.status === "OK") {
      const revoked = await accessRules.revoke(withGrant, dossierId, created.rule.id);
      expect(revoked.status).toBe("OK");
    }
  });

  it("nobody can write a rule for their own membership", async () => {
    // No self-granting into a confidential file, and no lifting a deny placed
    // on yourself.
    const dossierId = await createDossier();

    const outcome = await accessRules.create(lawyerContext(), dossierId, {
      membershipId: lawyerMembershipA,
      effect: "ALLOW",
      reason: "self",
    });

    expect(outcome.status).toBe("DENIED");
    if (outcome.status === "DENIED") expect(outcome.decision.reason).toBe("SELF_ACCESS_FORBIDDEN");
  });

  it("an inactive membership cannot write rules", async () => {
    const dossierId = await createDossier();
    const suspended: DossierContext = {
      ...lawyerContext(),
      actorSubject: {
        membershipStatus: "SUSPENDED",
        accessMode: "ALL_NON_RESTRICTED",
        permissions: new Set(lawyerPreset),
      },
    };

    const outcome = await accessRules.create(suspended, dossierId, {
      membershipId: assistantMembershipA,
      effect: "ALLOW",
      reason: "should not happen",
    });
    // The dossier gate runs first and an inactive membership reaches nothing.
    expect(outcome.status).toBe("DOSSIER_NOT_ACCESSIBLE");
  });

  it("cannot write a rule about a membership in another cabinet", async () => {
    const dossierId = await createDossier();

    const outcome = await accessRules.create(lawyerContext(), dossierId, {
      membershipId: lawyerMembershipB,
      effect: "ALLOW",
      reason: "outsider",
    });
    expect(outcome.status).toBe("MEMBERSHIP_NOT_FOUND");
  });

  // --- Tenancy --------------------------------------------------------------

  it("a dossier in another cabinet is invisible on every rule operation", async () => {
    const inA = await createDossier();
    const allow = await accessRules.create(lawyerContext(), inA, {
      membershipId: assistantMembershipA,
      effect: "ALLOW",
      reason: "for the cross-cabinet check",
    });
    if (allow.status !== "OK") throw new Error("setup failed");

    expect((await accessRules.listForDossier(lawyerContextB(), inA, listQuery)).status).toBe(
      "DOSSIER_NOT_ACCESSIBLE",
    );
    expect(
      (
        await accessRules.create(lawyerContextB(), inA, {
          membershipId: lawyerMembershipB,
          effect: "ALLOW",
          reason: "reaching in",
        })
      ).status,
    ).toBe("DOSSIER_NOT_ACCESSIBLE");
    expect(
      (await accessRules.update(lawyerContextB(), inA, allow.rule.id, { effect: "DENY" })).status,
    ).toBe("DOSSIER_NOT_ACCESSIBLE");
    expect((await accessRules.revoke(lawyerContextB(), inA, allow.rule.id)).status).toBe(
      "DOSSIER_NOT_ACCESSIBLE",
    );

    // And the rule is untouched.
    const row = await prisma.dossierAccessRule.findUniqueOrThrow({
      where: { id: allow.rule.id },
      select: { effect: true },
    });
    expect(row.effect).toBe("ALLOW");
  });

  it("a caller who cannot reach a dossier cannot hand it to someone else", async () => {
    // The dossier gate runs before the policy check precisely to stop this.
    const dossierId = await createDossier();
    const unassigned = assistantContext(
      [...assistantPreset, "dossier.manage_access"],
      "ASSIGNED_ONLY",
    );

    const outcome = await accessRules.create(unassigned, dossierId, {
      membershipId: otherMembershipA,
      effect: "ALLOW",
      reason: "granting a file I cannot open",
    });
    expect(outcome.status).toBe("DOSSIER_NOT_ACCESSIBLE");
  });

  // --- Duplicates, updates, revocation --------------------------------------

  it("a second rule for the same membership is a conflict, never an overwrite", async () => {
    const dossierId = await createDossier();
    const first = await accessRules.create(lawyerContext(), dossierId, {
      membershipId: assistantMembershipA,
      effect: "DENY",
      reason: "excluded from this matter",
    });
    expect(first.status).toBe("OK");

    const second = await accessRules.create(lawyerContext(), dossierId, {
      membershipId: assistantMembershipA,
      effect: "ALLOW",
      reason: "quietly reversing the deny",
    });
    expect(second.status).toBe("CONFLICT");

    // The original decision stands.
    if (first.status === "OK") {
      const row = await prisma.dossierAccessRule.findUniqueOrThrow({
        where: { id: first.rule.id },
        select: { effect: true },
      });
      expect(row.effect).toBe("DENY");
    }
  });

  it("updates an existing rule, and rejects an inverted merged window", async () => {
    const dossierId = await createDossier();
    const created = await accessRules.create(lawyerContext(), dossierId, {
      membershipId: assistantMembershipA,
      effect: "ALLOW",
      reason: "initial",
      validFrom: new Date("2026-01-01T00:00:00.000Z"),
    });
    if (created.status !== "OK") throw new Error("setup failed");

    const updated = await accessRules.update(lawyerContext(), dossierId, created.rule.id, {
      effect: "DENY",
      reason: "changed after review",
    });
    expect(updated.status).toBe("OK");
    if (updated.status === "OK") expect(updated.rule.effect).toBe("DENY");

    // validUntil alone, judged against the stored validFrom.
    const inverted = await accessRules.update(lawyerContext(), dossierId, created.rule.id, {
      validUntil: new Date("2025-01-01T00:00:00.000Z"),
    });
    expect(inverted.status).toBe("INVALID");
  });

  it("a rule id from another dossier is not reachable", async () => {
    const first = await createDossier();
    const second = await createDossier();
    const created = await accessRules.create(lawyerContext(), first, {
      membershipId: assistantMembershipA,
      effect: "ALLOW",
      reason: "belongs to the first file",
    });
    if (created.status !== "OK") throw new Error("setup failed");

    expect(
      (await accessRules.update(lawyerContext(), second, created.rule.id, { effect: "DENY" }))
        .status,
    ).toBe("NOT_FOUND");
    expect((await accessRules.revoke(lawyerContext(), second, created.rule.id)).status).toBe(
      "NOT_FOUND",
    );
  });

  it("revoking removes the rule and restores the underlying access mode", async () => {
    const dossierId = await createDossier();
    const created = await accessRules.create(lawyerContext(), dossierId, {
      membershipId: assistantMembershipA,
      effect: "DENY",
      reason: "temporarily excluded",
    });
    if (created.status !== "OK") throw new Error("setup failed");

    const assistantAllMode = assistantContext(assistantPreset, "ALL_NON_RESTRICTED");
    expect(await dossiers.findById(assistantAllMode, dossierId)).toBeNull();

    expect((await accessRules.revoke(lawyerContext(), dossierId, created.rule.id)).status).toBe(
      "OK",
    );
    expect(await dossiers.findById(assistantAllMode, dossierId)).not.toBeNull();
    expect((await accessRules.revoke(lawyerContext(), dossierId, created.rule.id)).status).toBe(
      "NOT_FOUND",
    );
  });

  // --- Effect on the evaluator ----------------------------------------------

  it("an explicit DENY overrides both an assignment and an ALLOW-granting mode", async () => {
    const dossierId = await createDossier();
    await assignments.assign(lawyerContext(), dossierId, assistantMembershipA);
    await accessRules.create(lawyerContext(), dossierId, {
      membershipId: assistantMembershipA,
      effect: "DENY",
      reason: "removed from this matter",
    });

    for (const mode of [
      "ASSIGNED_ONLY",
      "ALL_NON_RESTRICTED",
      "ALL_EXCEPT_DENIED",
      "SELECTED_ONLY",
    ] as const) {
      expect(
        await dossiers.findById(assistantContext(assistantPreset, mode), dossierId),
        mode,
      ).toBeNull();
    }
  });

  it("an ALLOW opens a confidential file to a colleague", async () => {
    const dossierId = await createDossier();
    const assistantAllMode = assistantContext(assistantPreset, "ALL_NON_RESTRICTED");

    await dossiers.update(lawyerContext(), dossierId, { isRestricted: true });
    expect(await dossiers.findById(assistantAllMode, dossierId)).toBeNull();

    await accessRules.create(lawyerContext(), dossierId, {
      membershipId: assistantMembershipA,
      effect: "ALLOW",
      reason: "second chair on this matter",
    });
    expect(await dossiers.findById(assistantAllMode, dossierId)).not.toBeNull();
  });

  it("an expired ALLOW stops allowing and an expired DENY stops blocking", async () => {
    const past = new Date("2020-01-01T00:00:00.000Z");
    const assistantAllMode = assistantContext(assistantPreset, "ALL_NON_RESTRICTED");

    const restricted = await createDossier();
    await dossiers.update(lawyerContext(), restricted, { isRestricted: true });
    await accessRules.create(lawyerContext(), restricted, {
      membershipId: assistantMembershipA,
      effect: "ALLOW",
      reason: "temporary cover, long over",
      validUntil: past,
    });
    expect(await dossiers.findById(assistantAllMode, restricted)).toBeNull();

    const ordinary = await createDossier();
    await accessRules.create(lawyerContext(), ordinary, {
      membershipId: assistantMembershipA,
      effect: "DENY",
      reason: "conflict that has since lapsed",
      validUntil: past,
    });
    expect(await dossiers.findById(assistantAllMode, ordinary)).not.toBeNull();
  });

  it("a not-yet-active ALLOW does not open a file early", async () => {
    const future = new Date("2099-01-01T00:00:00.000Z");
    const dossierId = await createDossier();
    await dossiers.update(lawyerContext(), dossierId, { isRestricted: true });
    await accessRules.create(lawyerContext(), dossierId, {
      membershipId: assistantMembershipA,
      effect: "ALLOW",
      reason: "starts next year",
      validFrom: future,
    });

    expect(
      await dossiers.findById(assistantContext(assistantPreset, "ALL_NON_RESTRICTED"), dossierId),
    ).toBeNull();
  });

  it("effectiveOnly hides a lapsed rule that the default listing shows", async () => {
    const dossierId = await createDossier();
    await accessRules.create(lawyerContext(), dossierId, {
      membershipId: assistantMembershipA,
      effect: "DENY",
      reason: "lapsed",
      validUntil: new Date("2020-01-01T00:00:00.000Z"),
    });

    const all = await accessRules.listForDossier(lawyerContext(), dossierId, listQuery);
    expect(all.status).toBe("OK");
    if (all.status === "OK") {
      expect(all.rules).toHaveLength(1);
      expect(all.rules[0]?.isEffective).toBe(false);
    }

    const effective = await accessRules.listForDossier(lawyerContext(), dossierId, {
      effectiveOnly: true,
    });
    if (effective.status === "OK") expect(effective.rules).toEqual([]);
  });

  // --- Restriction self-access (ADR 0011) -----------------------------------

  it("restricting a dossier preserves the caller's own access", async () => {
    const dossierId = await createDossier();

    const updated = await dossiers.update(lawyerContext(), dossierId, { isRestricted: true });
    expect(updated.status).toBe("OK");

    // Still reachable by the person who restricted it.
    expect(await dossiers.findById(lawyerContext(), dossierId)).not.toBeNull();

    const own = await prisma.dossierAccessRule.findFirstOrThrow({
      where: { dossierId, membershipId: lawyerMembershipA },
      select: { effect: true, reason: true, validFrom: true, validUntil: true, createdBy: true },
    });
    expect(own.effect).toBe("ALLOW");
    expect(own.validFrom).toBeNull();
    expect(own.validUntil).toBeNull();
    expect(own.createdBy).toBe(lawyerA);
    expect(own.reason).toContain("Automatic");
  });

  it("creating a dossier already confidential preserves the author's access", async () => {
    // Same hazard through a different door: without this the author could not
    // reopen the file they just created.
    const dossierId = await createDossier({ isRestricted: true });

    expect(await dossiers.findById(lawyerContext(), dossierId)).not.toBeNull();
    const own = await prisma.dossierAccessRule.findFirstOrThrow({
      where: { dossierId, membershipId: lawyerMembershipA },
      select: { effect: true, reason: true },
    });
    expect(own.effect).toBe("ALLOW");
    expect(own.reason).toContain("Automatic");
  });

  it("does not write a second rule when the caller already holds an effective ALLOW", async () => {
    const dossierId = await createDossier();
    // Someone else grants the lawyer an ALLOW first.
    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        dossierId,
        membershipId: lawyerMembershipA,
        effect: "ALLOW",
        reason: "granted by an administrator",
      },
    });

    expect((await dossiers.update(lawyerContext(), dossierId, { isRestricted: true })).status).toBe(
      "OK",
    );

    const rules = await prisma.dossierAccessRule.findMany({
      where: { dossierId, membershipId: lawyerMembershipA },
      select: { reason: true },
    });
    expect(rules).toHaveLength(1);
    // The administrator's justification survives; nothing was rewritten.
    expect(rules[0]?.reason).toBe("granted by an administrator");
  });

  it("restriction fails safely when an explicit DENY names the caller", async () => {
    const dossierId = await createDossier();
    // A lapsed DENY: still reachable now, but it must not be silently replaced.
    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        dossierId,
        membershipId: lawyerMembershipA,
        effect: "DENY",
        reason: "excluded by the managing partner",
        validUntil: new Date("2020-01-01T00:00:00.000Z"),
      },
    });

    const outcome = await dossiers.update(lawyerContext(), dossierId, { isRestricted: true });
    expect(outcome.status).toBe("RESTRICTION_BLOCKED");
    if (outcome.status === "RESTRICTION_BLOCKED") expect(outcome.reason).toBe("EXPLICIT_DENY");

    // Nothing changed: not the dossier, not the deny.
    const dossier = await prisma.dossier.findUniqueOrThrow({
      where: { id: dossierId },
      select: { isRestricted: true },
    });
    expect(dossier.isRestricted).toBe(false);
    const rule = await prisma.dossierAccessRule.findFirstOrThrow({
      where: { dossierId, membershipId: lawyerMembershipA },
      select: { effect: true, reason: true },
    });
    expect(rule.effect).toBe("DENY");
    expect(rule.reason).toBe("excluded by the managing partner");
  });

  it("restriction fails safely when the caller's own ALLOW is not in effect", async () => {
    const dossierId = await createDossier();
    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        dossierId,
        membershipId: lawyerMembershipA,
        effect: "ALLOW",
        reason: "lapsed cover",
        validUntil: new Date("2020-01-01T00:00:00.000Z"),
      },
    });

    const outcome = await dossiers.update(lawyerContext(), dossierId, { isRestricted: true });
    expect(outcome.status).toBe("RESTRICTION_BLOCKED");
    if (outcome.status === "RESTRICTION_BLOCKED") expect(outcome.reason).toBe("INEFFECTIVE_RULE");

    const dossier = await prisma.dossier.findUniqueOrThrow({
      where: { id: dossierId },
      select: { isRestricted: true },
    });
    expect(dossier.isRestricted).toBe(false);
  });

  it("the restriction and its ALLOW are one transaction", async () => {
    // Forcing the dossier update to fail must leave no self-access rule behind:
    // a reference collision aborts after the rule insert in the same
    // transaction.
    const taken = nextReference();
    await createDossier({ internalReference: taken });
    const dossierId = await createDossier();

    const outcome = await dossiers.update(lawyerContext(), dossierId, {
      internalReference: taken,
      isRestricted: true,
    });
    expect(outcome.status).toBe("CONFLICT");

    const rules = await prisma.dossierAccessRule.count({
      where: { dossierId, membershipId: lawyerMembershipA },
    });
    expect(rules).toBe(0);
    const dossier = await prisma.dossier.findUniqueOrThrow({
      where: { id: dossierId },
      select: { isRestricted: true },
    });
    expect(dossier.isRestricted).toBe(false);
  });

  it("un-restricting leaves the rule in place for a human to review", async () => {
    // Removing it automatically would silently revoke an access decision that is
    // now visible and auditable.
    const dossierId = await createDossier();
    await dossiers.update(lawyerContext(), dossierId, { isRestricted: true });
    await dossiers.update(lawyerContext(), dossierId, { isRestricted: false });

    const rules = await prisma.dossierAccessRule.count({
      where: { dossierId, membershipId: lawyerMembershipA },
    });
    expect(rules).toBe(1);
  });

  // --- Emergency access recovery (ADR 0012) ---------------------------------

  describe("emergency access recovery", () => {
    const justification = "الملف الوحيد المصرح به أُلغي بالخطأ";

    /** An owner: `cabinet.manage` is held by the OWNER and ADMINISTRATOR presets. */
    function ownerContext(preset: "OWNER" | "ADMINISTRATOR" = "OWNER"): DossierContext {
      return {
        ...lawyerContext(),
        actorSubject: subject([...ROLE_PRESET_PERMISSIONS[preset]] as FunctionalPermission[]),
      };
    }

    /**
     * The failure this repairs: a restricted dossier whose only ALLOW is gone.
     * Built through the real API — restrict (which self-preserves), then revoke
     * that rule with a second authorized member.
     */
    async function strandedDossier(): Promise<string> {
      const dossierId = await createDossier();
      expect(
        (await dossiers.update(ownerContext(), dossierId, { isRestricted: true })).status,
      ).toBe("OK");

      const own = await prisma.dossierAccessRule.findFirstOrThrow({
        where: { dossierId, membershipId: lawyerMembershipA },
        select: { id: true },
      });
      // Revoked by someone else: nobody may revoke a rule on their own membership.
      await prisma.dossierAccessRule.delete({ where: { id: own.id } });

      // Confirm the dossier really is unreachable before recovering it.
      expect(await dossiers.findById(ownerContext(), dossierId)).toBeNull();
      return dossierId;
    }

    it("an owner recovers a stranded dossier and access persists", async () => {
      const dossierId = await strandedDossier();

      const outcome = await accessRules.recoverEmergencyAccess(ownerContext(), dossierId, {
        justification,
      });

      expect(outcome.status).toBe("OK");
      if (outcome.status === "OK") {
        expect(outcome.created).toBe(true);
        expect(outcome.decisionReason).toBe("OWNER_EMERGENCY");
        expect(outcome.rule.effect).toBe("ALLOW");
        expect(outcome.rule.isEffective).toBe(true);
      }

      // Durable, not a one-shot evaluation: an ordinary read now succeeds.
      expect(await dossiers.findById(ownerContext(), dossierId)).not.toBeNull();

      const rule = await prisma.dossierAccessRule.findFirstOrThrow({
        where: { dossierId, membershipId: lawyerMembershipA },
        select: { effect: true, reason: true, validFrom: true, validUntil: true, createdBy: true },
      });
      expect(rule.effect).toBe("ALLOW");
      expect(rule.validFrom).toBeNull();
      expect(rule.validUntil).toBeNull();
      expect(rule.createdBy).toBe(lawyerA);
      // The justification is stored where a reviewer sees it beside the access.
      expect(rule.reason).toBe(`${EMERGENCY_ACCESS_REASON_PREFIX}${justification}`);
    });

    it("an administrator can recover too", async () => {
      const dossierId = await strandedDossier();

      const outcome = await accessRules.recoverEmergencyAccess(
        ownerContext("ADMINISTRATOR"),
        dossierId,
        { justification },
      );
      expect(outcome.status).toBe("OK");
    });

    it("grants exactly one dossier — nothing cabinet-wide, no new permissions", async () => {
      const stranded = await strandedDossier();
      const otherStranded = await strandedDossier();

      await accessRules.recoverEmergencyAccess(ownerContext(), stranded, { justification });

      // The second restricted file stays shut.
      expect(await dossiers.findById(ownerContext(), otherStranded)).toBeNull();
      // One rule, on one dossier, for one membership.
      const rules = await prisma.dossierAccessRule.findMany({
        where: { membershipId: lawyerMembershipA, dossierId: { in: [stranded, otherStranded] } },
        select: { dossierId: true },
      });
      expect(rules.map((r) => r.dossierId)).toEqual([stranded]);
      // No functional permission was granted anywhere.
      expect(
        await prisma.permissionGrant.count({ where: { membershipId: lawyerMembershipA } }),
      ).toBe(0);
    });

    it("is safely repeatable and writes no second rule", async () => {
      const dossierId = await strandedDossier();

      const first = await accessRules.recoverEmergencyAccess(ownerContext(), dossierId, {
        justification,
      });
      const second = await accessRules.recoverEmergencyAccess(ownerContext(), dossierId, {
        justification: "second attempt",
      });

      expect(first.status).toBe("OK");
      expect(second.status).toBe("OK");
      if (first.status === "OK" && second.status === "OK") {
        expect(first.created).toBe(true);
        expect(second.created).toBe(false);
        expect(second.rule.id).toBe(first.rule.id);
        // Once reachable, the ordinary evaluator grants it — no break-glass needed.
        expect(second.decisionReason).toBe("ALLOWED");
      }

      expect(
        await prisma.dossierAccessRule.count({
          where: { dossierId, membershipId: lawyerMembershipA },
        }),
      ).toBe(1);
      // The original justification is not overwritten by the repeat.
      const rule = await prisma.dossierAccessRule.findFirstOrThrow({
        where: { dossierId, membershipId: lawyerMembershipA },
        select: { reason: true },
      });
      expect(rule.reason).toContain(justification);
    });

    // Four contenders rather than two, so at least one of them reliably loses
    // the unique constraint and takes the recovery branch. Which ordering the
    // scheduler picks does not matter: the invariant is the same either way.
    // PostgreSQL aborts a transaction on the violation, so that branch only
    // works behind a savepoint — see the savepoint test in
    // `prisma.service.integration.test.ts`.
    it("concurrent recovery still yields exactly one rule", async () => {
      const dossierId = await strandedDossier();

      const outcomes = await Promise.all(
        Array.from({ length: 4 }, () =>
          accessRules.recoverEmergencyAccess(ownerContext(), dossierId, { justification }),
        ),
      );

      expect(outcomes.map((outcome) => outcome.status)).toEqual(["OK", "OK", "OK", "OK"]);
      expect(
        await prisma.dossierAccessRule.count({
          where: { dossierId, membershipId: lawyerMembershipA },
        }),
      ).toBe(1);
      // Exactly one of them wrote it; the rest reported the rule they found.
      expect(outcomes.filter((outcome) => outcome.status === "OK" && outcome.created)).toHaveLength(
        1,
      );
    });

    /**
     * The branch above only runs when the other administrator's insert commits
     * inside the window between this call's read and its own insert, and the
     * scheduler will not reproduce that on demand — it did not, on the machine
     * this was written on, while failing in CI.
     *
     * So the window is opened deliberately: the service is handed a transaction
     * client whose `dossierAccessRule.create` commits the competing rule on
     * another connection first. What that pins is the recovery itself. Postgres
     * aborts a transaction on the constraint violation, so without the savepoint
     * around the insert, the read that recovers from it answers
     * `25P02 current transaction is aborted` and break-glass fails outright — at
     * the one moment two administrators are both trying to reach a stranded
     * confidential file.
     */
    it("reports the rule another administrator committed inside the write window", async () => {
      const dossierId = await strandedDossier();
      const competingReason = `${EMERGENCY_ACCESS_REASON_PREFIX}the other managing partner`;

      // Only `withTenant`: it is all `recoverEmergencyAccess` reaches for, and
      // the real client must not be touched — it is shared with every other
      // test in this file.
      const racing = {
        withTenant: (cabinetId: string, work: (tx: never) => Promise<unknown>) =>
          prisma.withTenant(cabinetId, (tx) => {
            const rules = tx.dossierAccessRule;
            const intercepted = new Proxy(rules, {
              get(target, key) {
                if (key !== "create") return Reflect.get(target, key);
                return async (args: Parameters<typeof rules.create>[0]) => {
                  // Superuser client, separate connection, committed before the
                  // service's own insert is attempted.
                  await prisma.dossierAccessRule.create({
                    data: {
                      cabinetId: cabinetA,
                      dossierId,
                      membershipId: lawyerMembershipA,
                      effect: "ALLOW",
                      reason: competingReason,
                    },
                  });
                  return rules.create(args);
                };
              },
            });
            const client = new Proxy(tx, {
              get: (target, key) =>
                key === "dossierAccessRule" ? intercepted : Reflect.get(target, key),
            });
            return work(client as never);
          }),
      } as unknown as PrismaService;

      const outcome = await new DossierAccessRuleService(
        racing,
        audit,
        resolver,
      ).recoverEmergencyAccess(ownerContext(), dossierId, { justification });

      expect(outcome.status).toBe("OK");
      if (outcome.status !== "OK") return;
      // It lost the race and says so, reporting the rule that exists.
      expect(outcome.created).toBe(false);
      expect(outcome.rule.reason).toBe(competingReason);
      expect(
        await prisma.dossierAccessRule.count({
          where: { dossierId, membershipId: lawyerMembershipA },
        }),
      ).toBe(1);
    });

    it("an explicit DENY is not overridden, and nothing is written", async () => {
      const dossierId = await createDossier();
      await dossiers.update(ownerContext(), dossierId, { isRestricted: true });
      // Replace the self-preserved ALLOW with a deliberate DENY.
      await prisma.dossierAccessRule.deleteMany({
        where: { dossierId, membershipId: lawyerMembershipA },
      });
      await prisma.dossierAccessRule.create({
        data: {
          cabinetId: cabinetA,
          dossierId,
          membershipId: lawyerMembershipA,
          effect: "DENY",
          reason: "excluded by the managing partner",
        },
      });

      const outcome = await accessRules.recoverEmergencyAccess(ownerContext(), dossierId, {
        justification,
      });
      expect(outcome.status).toBe("BLOCKED_BY_DENY");

      // The deny stands, unrewritten, and no ALLOW appeared beside it.
      const rules = await prisma.dossierAccessRule.findMany({
        where: { dossierId, membershipId: lawyerMembershipA },
        select: { effect: true, reason: true },
      });
      expect(rules).toHaveLength(1);
      expect(rules[0]?.effect).toBe("DENY");
      expect(rules[0]?.reason).toBe("excluded by the managing partner");
      expect(await dossiers.findById(ownerContext(), dossierId)).toBeNull();
    });

    it("a lapsed rule is refused rather than rewritten", async () => {
      const dossierId = await createDossier();
      await dossiers.update(ownerContext(), dossierId, { isRestricted: true });
      await prisma.dossierAccessRule.deleteMany({
        where: { dossierId, membershipId: lawyerMembershipA },
      });
      await prisma.dossierAccessRule.create({
        data: {
          cabinetId: cabinetA,
          dossierId,
          membershipId: lawyerMembershipA,
          effect: "ALLOW",
          reason: "lapsed cover",
          validUntil: new Date("2020-01-01T00:00:00.000Z"),
        },
      });

      const outcome = await accessRules.recoverEmergencyAccess(ownerContext(), dossierId, {
        justification,
      });
      expect(outcome.status).toBe("BLOCKED_BY_INEFFECTIVE_RULE");

      const rule = await prisma.dossierAccessRule.findFirstOrThrow({
        where: { dossierId, membershipId: lawyerMembershipA },
        select: { reason: true, validUntil: true },
      });
      expect(rule.reason).toBe("lapsed cover");
      expect(rule.validUntil).not.toBeNull();
    });

    it("a member without cabinet.manage is refused and writes nothing", async () => {
      const dossierId = await strandedDossier();

      // The LAWYER preset holds dossier.manage_access but not cabinet.manage.
      expect(lawyerPreset).not.toContain("cabinet.manage");
      const asLawyer = await accessRules.recoverEmergencyAccess(lawyerContext(), dossierId, {
        justification,
      });
      expect(asLawyer.status).toBe("DENIED");

      const asAssistant = await accessRules.recoverEmergencyAccess(assistantContext(), dossierId, {
        justification,
      });
      expect(asAssistant.status).toBe("DENIED");

      expect(await prisma.dossierAccessRule.count({ where: { dossierId } })).toBe(0);
      expect(await dossiers.findById(ownerContext(), dossierId)).toBeNull();
    });

    it("an inactive membership cannot recover", async () => {
      const dossierId = await strandedDossier();
      const suspended: DossierContext = {
        ...ownerContext(),
        actorSubject: {
          membershipStatus: "SUSPENDED",
          accessMode: "ALL_NON_RESTRICTED",
          permissions: new Set([...ROLE_PRESET_PERMISSIONS.OWNER] as FunctionalPermission[]),
        },
      };

      const outcome = await accessRules.recoverEmergencyAccess(suspended, dossierId, {
        justification,
      });
      // hasPermission refuses an inactive membership before anything else.
      expect(outcome.status).toBe("DENIED");
      expect(await prisma.dossierAccessRule.count({ where: { dossierId } })).toBe(0);
    });

    it("an access mode of NONE still refuses", async () => {
      // Break-glass speaks only to the restricted-without-ALLOW case; it does not
      // undo a membership deliberately given no dossier access at all.
      const dossierId = await strandedDossier();
      const noAccess: DossierContext = {
        ...ownerContext(),
        actorSubject: subject([...ROLE_PRESET_PERMISSIONS.OWNER] as FunctionalPermission[], "NONE"),
      };

      const outcome = await accessRules.recoverEmergencyAccess(noAccess, dossierId, {
        justification,
      });
      expect(outcome.status).toBe("BLOCKED_BY_ACCESS_MODE");
      if (outcome.status === "BLOCKED_BY_ACCESS_MODE") {
        expect(outcome.reason).toBe("ACCESS_MODE_NONE");
      }
      expect(await prisma.dossierAccessRule.count({ where: { dossierId } })).toBe(0);
    });

    it("another cabinet's dossier is not found, and RLS writes nothing into it", async () => {
      const inA = await strandedDossier();
      const ownerB: DossierContext = {
        ...lawyerContextB(),
        actorSubject: subject([...ROLE_PRESET_PERMISSIONS.OWNER] as FunctionalPermission[]),
      };

      const outcome = await accessRules.recoverEmergencyAccess(ownerB, inA, { justification });
      expect(outcome.status).toBe("NOT_FOUND");

      // No rule for cabinet B's owner, and none created in cabinet A at all.
      expect(
        await prisma.dossierAccessRule.count({ where: { membershipId: lawyerMembershipB } }),
      ).toBe(0);
      expect(await prisma.dossierAccessRule.count({ where: { dossierId: inA } })).toBe(0);
    });

    it("a nonexistent dossier is the same 404 as another cabinet's", async () => {
      const outcome = await accessRules.recoverEmergencyAccess(ownerContext(), randomUUID(), {
        justification,
      });
      expect(outcome.status).toBe("NOT_FOUND");
    });

    it("recovers a dossier restricted with no rule at all", async () => {
      // The self-preserve guarantee covers the API path; a row restricted by an
      // administrator working directly in the database has no rule to inherit.
      const dossierId = await createDossier();
      await prisma.dossier.update({
        where: { id: dossierId },
        data: { isRestricted: true },
      });
      expect(await dossiers.findById(ownerContext(), dossierId)).toBeNull();

      const outcome = await accessRules.recoverEmergencyAccess(ownerContext(), dossierId, {
        justification,
      });
      expect(outcome.status).toBe("OK");
      expect(await dossiers.findById(ownerContext(), dossierId)).not.toBeNull();
    });

    describe("audit", () => {
      let dossierId = "";

      beforeEach(async () => {
        dossierId = await strandedDossier();
        await prisma.auditEvent.deleteMany({ where: { cabinetId: cabinetA } });
      });

      it("records the recovery at CRITICAL with ids only", async () => {
        await accessRules.recoverEmergencyAccess(ownerContext(), dossierId, { justification });

        const events = await prisma.auditEvent.findMany({
          where: { cabinetId: cabinetA },
          select: { action: true, severity: true, actorUserId: true, metadata: true },
        });
        const recovery = events.find((e) => e.action === "dossier.emergency_access_recovered");

        expect(recovery).toBeDefined();
        expect(recovery?.severity).toBe("CRITICAL");
        expect(recovery?.actorUserId).toBe(lawyerA);
        const metadata = recovery?.metadata as Record<string, unknown>;
        expect(metadata.dossierId).toBe(dossierId);
        expect(metadata.membershipId).toBe(lawyerMembershipA);
        expect(metadata.created).toBe(true);
        expect(metadata.decisionReason).toBe("OWNER_EMERGENCY");

        // No justification, title, notes, or party data in the trail.
        const serialised = JSON.stringify(events);
        expect(serialised).not.toContain(justification);
        expect(serialised).not.toContain("ملف قواعد الوصول");
      });

      it("records a refused attempt at WARNING", async () => {
        await prisma.dossierAccessRule.create({
          data: {
            cabinetId: cabinetA,
            dossierId,
            membershipId: lawyerMembershipA,
            effect: "DENY",
            reason: "deliberately excluded",
          },
        });
        await prisma.auditEvent.deleteMany({ where: { cabinetId: cabinetA } });

        const outcome = await accessRules.recoverEmergencyAccess(ownerContext(), dossierId, {
          justification,
        });
        expect(outcome.status).toBe("BLOCKED_BY_DENY");

        const refusal = await prisma.auditEvent.findFirstOrThrow({
          where: { cabinetId: cabinetA, action: "dossier.emergency_access_refused" },
          select: { severity: true, metadata: true },
        });
        expect(refusal.severity).toBe("WARNING");
        expect((refusal.metadata as Record<string, unknown>).reason).toBe("BLOCKED_BY_DENY");
      });

      it("writes no audit event when the caller lacks the permission", async () => {
        // A denial that never reached the tenant transaction has no dossier to
        // reference, and logging it would let probing fill the trail.
        await accessRules.recoverEmergencyAccess(lawyerContext(), dossierId, { justification });
        expect(await prisma.auditEvent.count({ where: { cabinetId: cabinetA } })).toBe(0);
      });
    });
  });

  // --- Audit ----------------------------------------------------------------

  describe("audit trail", () => {
    let dossierId = "";

    beforeEach(async () => {
      await prisma.auditEvent.deleteMany({ where: { cabinetId: cabinetA } });
      dossierId = await createDossier({ title: "ملف سري للتدقيق", notes: "ملاحظات حساسة" });
    });

    it("records every rule write with ids only, at WARNING severity", async () => {
      const secretReason = "زميل في نزاع مع الموكل";
      const created = await accessRules.create(lawyerContext(), dossierId, {
        membershipId: assistantMembershipA,
        effect: "DENY",
        reason: secretReason,
      });
      if (created.status !== "OK") throw new Error("setup failed");

      await accessRules.update(lawyerContext(), dossierId, created.rule.id, { effect: "ALLOW" });
      await accessRules.revoke(lawyerContext(), dossierId, created.rule.id);

      const events = await prisma.auditEvent.findMany({
        where: { cabinetId: cabinetA },
        select: { action: true, severity: true, metadata: true },
      });
      const actions = events.map((e) => e.action);

      expect(actions).toContain("dossier.access_rule.created");
      expect(actions).toContain("dossier.access_rule.updated");
      expect(actions).toContain("dossier.access_rule.revoked");

      for (const event of events.filter((e) => e.action.startsWith("dossier.access_rule."))) {
        expect(event.severity).toBe("WARNING");
        const metadata = event.metadata as Record<string, unknown>;
        expect(metadata.dossierId).toBe(dossierId);
        expect(metadata.accessRuleId).toBe(created.rule.id);
        expect(metadata.membershipId).toBe(assistantMembershipA);
      }

      // The reason is free text written by a human about a colleague. It is
      // stored on the rule for review and must never be copied into the trail,
      // along with the dossier's own title and notes.
      const serialised = JSON.stringify(events);
      expect(serialised).not.toContain(secretReason);
      expect(serialised).not.toContain("ملف سري للتدقيق");
      expect(serialised).not.toContain("ملاحظات حساسة");
    });

    it("records the automatic self-access ALLOW created when restricting", async () => {
      await dossiers.update(lawyerContext(), dossierId, { isRestricted: true });

      const events = await prisma.auditEvent.findMany({
        where: { cabinetId: cabinetA },
        select: { action: true, severity: true, metadata: true },
      });
      const selfPreserved = events.find((e) => e.action === "dossier.access_rule.self_preserved");

      expect(selfPreserved).toBeDefined();
      expect(selfPreserved?.severity).toBe("WARNING");
      const metadata = selfPreserved?.metadata as Record<string, unknown>;
      expect(metadata.membershipId).toBe(lawyerMembershipA);
      expect(metadata.effect).toBe("ALLOW");
      expect(JSON.stringify(events)).not.toContain("ملف سري للتدقيق");
    });

    it("writes no audit event when a restriction is blocked", async () => {
      await prisma.dossierAccessRule.create({
        data: {
          cabinetId: cabinetA,
          dossierId,
          membershipId: lawyerMembershipA,
          effect: "DENY",
          reason: "blocked",
          validUntil: new Date("2020-01-01T00:00:00.000Z"),
        },
      });
      await prisma.auditEvent.deleteMany({ where: { cabinetId: cabinetA } });

      await dossiers.update(lawyerContext(), dossierId, { isRestricted: true });

      expect(await prisma.auditEvent.count({ where: { cabinetId: cabinetA } })).toBe(0);
    });
  });
});
