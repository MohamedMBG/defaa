import { ROLE_PRESET_PERMISSIONS } from "@defaa/contracts";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  DEV_CABINET_ID,
  DEV_OWNER_USER_ID,
  seedDemoWorkForOwnerEmail,
  seedDevelopment,
} from "./dev-seed.js";

// The development bootstrap must be safe to run repeatedly: a developer runs it
// after every database reset, and sometimes twice by accident. DB-gated like the
// sibling integration suites.

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("development seed", () => {
  const prisma = new PrismaClient();
  const inviteEmail = "seed-test-owner@example.invalid";

  async function cleanupCabinet(cabinetId: string): Promise<void> {
    // Hearings, deadlines, and tasks RESTRICT their dossier, so they go first. The
    // postponement self-link is cleared before the delete rather than relying on
    // statement ordering.
    await prisma.hearing.updateMany({
      where: { cabinetId },
      data: { nextHearingId: null },
    });
    await prisma.hearing.deleteMany({ where: { cabinetId } });
    await prisma.deadline.deleteMany({ where: { cabinetId } });
    await prisma.task.deleteMany({ where: { cabinetId } });
    await prisma.dossierAssignment.deleteMany({ where: { cabinetId } });
    await prisma.dossierAccessRule.deleteMany({ where: { cabinetId } });
    // `case_parties.dossier_id` is RESTRICT too, so a party link must go before
    // the dossier it names — the sample work writes one per file, naming موكل
    // المكتب.
    await prisma.caseParty.deleteMany({ where: { cabinetId } });
    await prisma.dossier.deleteMany({ where: { cabinetId } });
    // `clients` RESTRICTs its party for the same reason, and the relationship is
    // the thing being cleared here — not the identity behind it.
    await prisma.client.deleteMany({ where: { cabinetId } });
    await prisma.party.deleteMany({ where: { cabinetId } });
    await prisma.invitation.deleteMany({ where: { cabinetId } });
    await prisma.permissionGrant.deleteMany({ where: { cabinetId } });
    await prisma.auditEvent.deleteMany({ where: { cabinetId } });
    await prisma.session.deleteMany({ where: { cabinetId } });
    await prisma.membership.deleteMany({ where: { cabinetId } });
    await prisma.cabinet.deleteMany({ where: { id: cabinetId } });
  }

  async function cleanup(): Promise<void> {
    await cleanupCabinet(DEV_CABINET_ID);
    await prisma.user.deleteMany({ where: { id: DEV_OWNER_USER_ID } });
  }

  beforeAll(async () => {
    await prisma.$connect();
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
    await prisma.$disconnect();
  });

  it("creates one cabinet, one ACTIVE OWNER membership, and the owner's grants", async () => {
    const result = await seedDevelopment(prisma, { inviteEmail });

    expect(result.cabinetId).toBe(DEV_CABINET_ID);
    expect(result.newGrants).toBe(ROLE_PRESET_PERMISSIONS.OWNER.length);

    const membership = await prisma.membership.findUniqueOrThrow({
      where: { id: result.membershipId },
      select: { status: true, rolePreset: true, accessMode: true, cabinetId: true },
    });
    expect(membership).toMatchObject({
      status: "ACTIVE",
      rolePreset: "OWNER",
      accessMode: "ALL_NON_RESTRICTED",
      cabinetId: DEV_CABINET_ID,
    });

    const grants = await prisma.permissionGrant.findMany({
      where: { membershipId: result.membershipId },
      select: { permission: true },
    });
    expect(grants.map((g) => g.permission).sort()).toEqual(
      [...ROLE_PRESET_PERMISSIONS.OWNER].sort(),
    );
  });

  it("leaves a PENDING OWNER invitation for the address a real login will use", async () => {
    await seedDevelopment(prisma, { inviteEmail });

    const invitation = await prisma.invitation.findUniqueOrThrow({
      where: { cabinetId_email: { cabinetId: DEV_CABINET_ID, email: inviteEmail } },
      select: { status: true, rolePreset: true, permissions: true },
    });
    expect(invitation.status).toBe("PENDING");
    expect(invitation.rolePreset).toBe("OWNER");
    expect(invitation.permissions.length).toBe(ROLE_PRESET_PERMISSIONS.OWNER.length);
  });

  it("is idempotent: a second run changes nothing and duplicates nothing", async () => {
    const first = await seedDevelopment(prisma, { inviteEmail });
    const second = await seedDevelopment(prisma, { inviteEmail });

    expect(second.cabinetId).toBe(first.cabinetId);
    expect(second.membershipId).toBe(first.membershipId);
    // Every grant already exists, so the second run inserts none.
    expect(second.newGrants).toBe(0);

    expect(await prisma.cabinet.count({ where: { id: DEV_CABINET_ID } })).toBe(1);
    expect(await prisma.membership.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(1);
    expect(await prisma.invitation.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(1);
    expect(
      await prisma.permissionGrant.count({ where: { membershipId: first.membershipId } }),
    ).toBe(ROLE_PRESET_PERMISSIONS.OWNER.length);
  });

  it("writes fictional sample work the dashboard and calendar can render", async () => {
    const result = await seedDevelopment(prisma, { inviteEmail, sampleWork: true });
    const now = new Date();

    expect(result.dossierCount).toBeGreaterThan(0);
    expect(await prisma.dossier.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(
      result.dossierCount,
    );
    expect(await prisma.hearing.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(
      result.hearingCount,
    );
    expect(await prisma.deadline.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(
      result.deadlineCount,
    );
    expect(await prisma.task.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(
      result.taskCount,
    );

    // The states the screens exist to show: something overdue, something due
    // today, something critical, and a postponement that links to its follow-up.
    expect(
      await prisma.deadline.count({
        where: { cabinetId: DEV_CABINET_ID, status: "PENDING", dueAt: { lt: now } },
      }),
    ).toBeGreaterThan(0);
    expect(
      await prisma.task.count({
        where: { cabinetId: DEV_CABINET_ID, status: "PENDING", dueAt: { lt: now } },
      }),
    ).toBeGreaterThan(0);
    expect(
      await prisma.deadline.count({
        where: { cabinetId: DEV_CABINET_ID, status: "PENDING", isCritical: true },
      }),
    ).toBeGreaterThan(0);

    const postponed = await prisma.hearing.findFirst({
      where: { cabinetId: DEV_CABINET_ID, status: "POSTPONED" },
      select: { nextHearingId: true, result: true },
    });
    expect(postponed?.nextHearingId).not.toBeNull();
    expect(postponed?.result).toBeTruthy();
  });

  it("gives every sample dossier a registered client, as the create path requires", async () => {
    const result = await seedDevelopment(prisma, { inviteEmail, sampleWork: true });

    expect(result.clientCount).toBe(result.dossierCount);
    expect(await prisma.client.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(
      result.clientCount,
    );

    // No file without موكل المكتب: every dossier carries a live `isFirmClient`
    // link, and the party it names is registered as a client of the cabinet.
    const dossiers = await prisma.dossier.findMany({
      where: { cabinetId: DEV_CABINET_ID },
      select: {
        id: true,
        caseParties: {
          where: { isFirmClient: true, deletedAt: null },
          select: { partyId: true },
        },
      },
    });

    expect(dossiers).toHaveLength(result.dossierCount);
    for (const dossier of dossiers) {
      expect(dossier.caseParties).toHaveLength(1);
      expect(
        await prisma.client.count({
          where: { cabinetId: DEV_CABINET_ID, partyId: dossier.caseParties[0]!.partyId },
        }),
      ).toBe(1);
    }
  });

  it("seeds the selected owner's cabinet with report dimensions and stays idempotent", async () => {
    const email = "seed-demo-owner@example.invalid";
    const defaultCabinetDossierCount = await prisma.dossier.count({
      where: { cabinetId: DEV_CABINET_ID },
    });
    const cabinet = await prisma.cabinet.create({ data: { name: "Seed demo cabinet" } });
    const user = await prisma.user.create({ data: { email, displayName: "Seed demo owner" } });
    await prisma.membership.create({
      data: {
        cabinetId: cabinet.id,
        userId: user.id,
        status: "ACTIVE",
        rolePreset: "OWNER",
        accessMode: "ALL_NON_RESTRICTED",
        activatedAt: new Date(),
      },
    });

    try {
      const first = await seedDemoWorkForOwnerEmail(prisma, email);
      const second = await seedDemoWorkForOwnerEmail(prisma, email);
      const dossiers = await prisma.dossier.findMany({
        where: { cabinetId: cabinet.id },
        select: { category: true, city: true },
      });
      const clients = await prisma.client.findMany({
        where: { cabinetId: cabinet.id },
        select: { party: { select: { type: true } } },
      });

      expect(first).toMatchObject({
        cabinetId: cabinet.id,
        clientCount: 3,
        dossierCount: 3,
      });
      expect(second).toMatchObject(first);
      expect(dossiers.map(({ category }) => category).sort()).toEqual([
        "CIVIL",
        "COMMERCIAL",
        "LABOR",
      ]);
      expect(dossiers.map(({ city }) => city).sort()).toEqual(["الدار البيضاء", "الرباط", "فاس"]);
      expect(clients.map(({ party }) => party.type).sort()).toEqual([
        "COMPANY",
        "ORGANIZATION",
        "PERSON",
      ]);
      expect(await prisma.dossier.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(
        defaultCabinetDossierCount,
      );
    } finally {
      await cleanupCabinet(cabinet.id);
      await prisma.user.deleteMany({ where: { id: user.id } });
    }
  });

  it("writes no sample work by default, and removes what an earlier run wrote", async () => {
    await seedDevelopment(prisma, { inviteEmail, sampleWork: true });

    const result = await seedDevelopment(prisma, { inviteEmail });

    expect(result.dossierCount).toBe(0);
    expect(result.clientCount).toBe(0);
    expect(await prisma.dossier.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(0);
    expect(await prisma.caseParty.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(0);
    expect(await prisma.client.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(0);
    expect(await prisma.party.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(0);
    expect(await prisma.hearing.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(0);
    expect(await prisma.deadline.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(0);
    expect(await prisma.task.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(0);

    // The cabinet, owner, grants, and invitation the login path needs survive.
    expect(await prisma.membership.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(1);
    expect(await prisma.invitation.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(1);
  });

  it("binds the owner directly when an IdP subject is known, and skips the invitation", async () => {
    await prisma.invitation.deleteMany({ where: { cabinetId: DEV_CABINET_ID } });
    const oidcSubject = "keycloak|dev-subject-test";

    const result = await seedDevelopment(prisma, { inviteEmail, oidcSubject });

    expect(result.invitationEmail).toBeNull();
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: DEV_OWNER_USER_ID },
      select: { oidcSubject: true, email: true },
    });
    expect(user.oidcSubject).toBe(oidcSubject);
    expect(user.email).toBe(inviteEmail);
    expect(await prisma.invitation.count({ where: { cabinetId: DEV_CABINET_ID } })).toBe(0);
  });

  it("refuses to run in production", async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await expect(seedDevelopment(prisma, { inviteEmail })).rejects.toThrow(/production/);
    } finally {
      process.env.NODE_ENV = previous;
    }
  });
});
