import { randomUUID } from "node:crypto";

import type { AuthzSubject, FunctionalPermission } from "@dossier-calm/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AuditService } from "../audit/audit.service.js";
import { PrismaService } from "../prisma.service.js";
import { TeamService, type AdminContext } from "./team.service.js";

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("TeamService.updateMembership", () => {
  const prisma = new PrismaService();
  const team = new TeamService(prisma, new AuditService(prisma));

  const cabinetId = randomUUID();
  const ownerUser = randomUUID();
  const targetUser = randomUUID();
  let ownerMembershipId = "";
  let targetMembershipId = "";

  function ownerSubject(permissions: FunctionalPermission[]): AuthzSubject {
    return {
      membershipStatus: "ACTIVE",
      accessMode: "ALL_NON_RESTRICTED",
      permissions: new Set(permissions),
    };
  }

  function context(subject: AuthzSubject): AdminContext {
    return {
      cabinetId,
      actorMembershipId: ownerMembershipId,
      actorUserId: ownerUser,
      actorSubject: subject,
      requestId: "req-test",
    };
  }

  const fullOwner = ownerSubject([
    "cabinet.manage",
    "team.view",
    "team.manage_roles",
    "team.manage_access",
  ]);

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.cabinet.create({ data: { id: cabinetId, name: "T" } });
    await prisma.user.createMany({
      data: [
        {
          id: ownerUser,
          oidcSubject: `s-${ownerUser}`,
          email: `${ownerUser}@x.test`,
          displayName: "O",
        },
        {
          id: targetUser,
          oidcSubject: `s-${targetUser}`,
          email: `${targetUser}@x.test`,
          displayName: "T",
        },
      ],
    });
    const owner = await prisma.membership.create({
      data: { cabinetId, userId: ownerUser, status: "ACTIVE", rolePreset: "OWNER" },
      select: { id: true },
    });
    ownerMembershipId = owner.id;
  });

  beforeEach(async () => {
    await prisma.permissionGrant.deleteMany({ where: { cabinetId } });
    await prisma.membership.deleteMany({ where: { userId: targetUser } });
    const target = await prisma.membership.create({
      data: {
        cabinetId,
        userId: targetUser,
        status: "ACTIVE",
        rolePreset: "CUSTOM",
        accessVersion: 1,
      },
      select: { id: true },
    });
    targetMembershipId = target.id;
  });

  afterAll(async () => {
    await prisma.auditEvent.deleteMany({ where: { cabinetId } });
    await prisma.permissionGrant.deleteMany({ where: { cabinetId } });
    await prisma.membership.deleteMany({ where: { cabinetId } });
    await prisma.user.deleteMany({ where: { id: { in: [ownerUser, targetUser] } } });
    await prisma.cabinet.deleteMany({ where: { id: cabinetId } });
    await prisma.$disconnect();
  });

  it("applies an update, replaces grants, bumps accessVersion, and audits", async () => {
    const outcome = await team.updateMembership(context(fullOwner), targetMembershipId, {
      rolePreset: "LAWYER",
      permissions: ["dossier.view", "dossier.update"],
    });

    expect(outcome.status).toBe("OK");
    if (outcome.status !== "OK") return;
    expect(outcome.membership.rolePreset).toBe("LAWYER");
    expect(outcome.membership.permissions.sort()).toEqual(["dossier.update", "dossier.view"]);
    // The updated row carries the member's name, so the caller can render the
    // result without a second lookup.
    expect(outcome.membership.displayName).toBe("T");

    const row = await prisma.membership.findUniqueOrThrow({
      where: { id: targetMembershipId },
      select: { accessVersion: true },
    });
    expect(row.accessVersion).toBe(2);

    const audit = await prisma.auditEvent.findFirst({
      where: { cabinetId, action: "team.membership.updated" },
    });
    expect(audit).not.toBeNull();
  });

  it("lists memberships with the member's name and nothing else from users", async () => {
    const rows = await team.listMemberships(cabinetId);

    const target = rows.find((row) => row.id === targetMembershipId);
    expect(target?.displayName).toBe("T");
    expect(rows.find((row) => row.id === ownerMembershipId)?.displayName).toBe("O");

    // Identity beyond the name stays out of the team surface: the login subject
    // and the address are not the cabinet's business.
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain("@x.test");
    expect(serialized).not.toContain(`s-${targetUser}`);
  });

  it("denies modifying your own membership", async () => {
    const outcome = await team.updateMembership(context(fullOwner), ownerMembershipId, {
      status: "SUSPENDED",
    });
    expect(outcome).toMatchObject({
      status: "DENIED",
      decision: { reason: "SELF_MODIFICATION_FORBIDDEN" },
    });
  });

  it("denies a role change without team.manage_roles", async () => {
    const outcome = await team.updateMembership(
      context(ownerSubject(["team.view"])),
      targetMembershipId,
      {
        rolePreset: "LAWYER",
      },
    );
    expect(outcome).toMatchObject({ status: "DENIED", decision: { reason: "MISSING_PERMISSION" } });
  });

  it("returns NOT_FOUND for an unknown membership", async () => {
    const outcome = await team.updateMembership(context(fullOwner), randomUUID(), {
      status: "SUSPENDED",
    });
    expect(outcome).toEqual({ status: "NOT_FOUND" });
  });

  it("denies updating a deactivated target", async () => {
    await prisma.membership.update({
      where: { id: targetMembershipId },
      data: { status: "DEACTIVATED" },
    });
    const outcome = await team.updateMembership(context(fullOwner), targetMembershipId, {
      status: "ACTIVE",
    });
    expect(outcome).toMatchObject({ status: "DENIED", decision: { reason: "TARGET_INACTIVE" } });
  });
});
