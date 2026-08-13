import { ROLE_PRESET_PERMISSIONS } from "@dossier-calm/contracts";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEV_CABINET_ID, DEV_OWNER_USER_ID, seedDevelopment } from "./dev-seed.js";

// The development bootstrap must be safe to run repeatedly: a developer runs it
// after every database reset, and sometimes twice by accident. DB-gated like the
// sibling integration suites.

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("development seed", () => {
  const prisma = new PrismaClient();
  const inviteEmail = "seed-test-owner@example.invalid";

  async function cleanup(): Promise<void> {
    await prisma.dossierAssignment.deleteMany({ where: { cabinetId: DEV_CABINET_ID } });
    await prisma.dossierAccessRule.deleteMany({ where: { cabinetId: DEV_CABINET_ID } });
    await prisma.dossier.deleteMany({ where: { cabinetId: DEV_CABINET_ID } });
    await prisma.caseParty.deleteMany({ where: { cabinetId: DEV_CABINET_ID } });
    await prisma.party.deleteMany({ where: { cabinetId: DEV_CABINET_ID } });
    await prisma.invitation.deleteMany({ where: { cabinetId: DEV_CABINET_ID } });
    await prisma.permissionGrant.deleteMany({ where: { cabinetId: DEV_CABINET_ID } });
    await prisma.auditEvent.deleteMany({ where: { cabinetId: DEV_CABINET_ID } });
    await prisma.session.deleteMany({ where: { cabinetId: DEV_CABINET_ID } });
    await prisma.membership.deleteMany({ where: { cabinetId: DEV_CABINET_ID } });
    await prisma.user.deleteMany({ where: { id: DEV_OWNER_USER_ID } });
    await prisma.cabinet.deleteMany({ where: { id: DEV_CABINET_ID } });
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
