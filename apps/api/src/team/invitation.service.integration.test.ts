import { randomUUID } from "node:crypto";

import type { AuthzSubject, FunctionalPermission } from "@dossier-calm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditService } from "../audit/audit.service.js";
import { PrismaService } from "../prisma.service.js";
import { InvitationService, type InviteContext } from "./invitation.service.js";

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("InvitationService", () => {
  const prisma = new PrismaService();
  const invitations = new InvitationService(prisma, new AuditService(prisma));

  const cabinetId = randomUUID();
  const ownerUser = randomUUID();
  const invitedEmail = `invitee-${randomUUID()}@x.test`;

  function subject(permissions: FunctionalPermission[]): AuthzSubject {
    return {
      membershipStatus: "ACTIVE",
      accessMode: "ALL_NON_RESTRICTED",
      permissions: new Set(permissions),
    };
  }

  const context: InviteContext = {
    cabinetId,
    actorUserId: ownerUser,
    actorSubject: subject(["team.invite", "cabinet.manage", "team.manage_roles"]),
    requestId: "req-inv",
  };

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.cabinet.create({ data: { id: cabinetId, name: "Inv" } });
    await prisma.user.create({
      data: {
        id: ownerUser,
        oidcSubject: `s-${ownerUser}`,
        email: `${ownerUser}@x.test`,
        displayName: "O",
      },
    });
  });

  afterAll(async () => {
    await prisma.auditEvent.deleteMany({ where: { cabinetId } });
    await prisma.permissionGrant.deleteMany({ where: { cabinetId } });
    await prisma.session.deleteMany({ where: { cabinetId } });
    await prisma.invitation.deleteMany({ where: { cabinetId } });
    await prisma.membership.deleteMany({ where: { cabinetId } });
    await prisma.user.deleteMany({
      where: { email: { contains: "@x.test" }, memberships: { none: {} } },
    });
    await prisma.cabinet.deleteMany({ where: { id: cabinetId } });
    await prisma.$disconnect();
  });

  it("creates a pending invitation with seeded grants", async () => {
    const outcome = await invitations.create(context, {
      email: invitedEmail,
      rolePreset: "LAWYER",
      accessMode: "ASSIGNED_ONLY",
      language: "fr",
    });

    expect(outcome.status).toBe("OK");
    const row = await prisma.invitation.findFirstOrThrow({
      where: { cabinetId, email: invitedEmail },
    });
    expect(row.status).toBe("PENDING");
    expect(row.permissions.length).toBeGreaterThan(0);
  });

  it("rejects a duplicate invitation for the same email", async () => {
    const outcome = await invitations.create(context, {
      email: invitedEmail,
      rolePreset: "LAWYER",
      accessMode: "ASSIGNED_ONLY",
      language: "fr",
    });
    expect(outcome).toEqual({ status: "CONFLICT" });
  });

  it("denies an actor without team.invite", async () => {
    const outcome = await invitations.create(
      { ...context, actorSubject: subject(["team.view"]) },
      {
        email: `other-${randomUUID()}@x.test`,
        rolePreset: "LAWYER",
        accessMode: "ASSIGNED_ONLY",
        language: "fr",
      },
    );
    expect(outcome).toMatchObject({ status: "DENIED", decision: { reason: "MISSING_PERMISSION" } });
  });

  it("accepts the invitation on login, creating an active membership with grants", async () => {
    const invitedUser = randomUUID();
    await prisma.user.create({
      data: {
        id: invitedUser,
        oidcSubject: `s-${invitedUser}`,
        email: invitedEmail,
        displayName: "New",
      },
    });

    const membership = await invitations.acceptForLogin(invitedUser, invitedEmail, new Date());
    expect(membership).not.toBeNull();

    const row = await prisma.membership.findUniqueOrThrow({
      where: { id: membership!.id },
      select: { status: true, cabinetId: true, permissions: { select: { permission: true } } },
    });
    expect(row.status).toBe("ACTIVE");
    expect(row.cabinetId).toBe(cabinetId);
    expect(row.permissions.length).toBeGreaterThan(0);

    const invitation = await prisma.invitation.findFirstOrThrow({
      where: { cabinetId, email: invitedEmail },
    });
    expect(invitation.status).toBe("ACCEPTED");
  });
});
