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

  /**
   * The users this suite created, so `afterAll` can delete exactly those.
   * Matching the shared `@x.test` address pattern instead deleted users another
   * suite had just created — the files run in parallel against one database, so
   * a membership was inserted between the `memberships: { none: {} }` filter and
   * the delete, and the cleanup failed on that suite's foreign key.
   */
  const createdUsers = new Set<string>();

  async function createUser(id: string, email: string, displayName: string) {
    await prisma.user.create({
      data: { id, oidcSubject: `s-${id}`, email, displayName },
    });
    createdUsers.add(id);
  }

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
    await createUser(ownerUser, `${ownerUser}@x.test`, "O");
  });

  afterAll(async () => {
    await prisma.auditEvent.deleteMany({ where: { cabinetId } });
    await prisma.permissionGrant.deleteMany({ where: { cabinetId } });
    await prisma.session.deleteMany({ where: { cabinetId } });
    await prisma.invitation.deleteMany({ where: { cabinetId } });
    await prisma.membership.deleteMany({ where: { cabinetId } });
    await prisma.user.deleteMany({ where: { id: { in: [...createdUsers] } } });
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
    await createUser(invitedUser, invitedEmail, "New");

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

  it("lists only still-pending invitations", async () => {
    const pendingEmail = `pending-${randomUUID()}@x.test`;
    const created = await invitations.create(context, {
      email: pendingEmail,
      rolePreset: "SECRETARY",
      accessMode: "ASSIGNED_ONLY",
      language: "fr",
    });
    expect(created.status).toBe("OK");

    const listed = await invitations.listPending(cabinetId);
    const emails = listed.map((i) => i.email);
    expect(emails).toContain(pendingEmail);
    // The accepted invitation from the earlier test is no longer pending.
    expect(emails).not.toContain(invitedEmail);
    expect(listed.every((i) => i.status === "PENDING")).toBe(true);
  });

  it("revokes a pending invitation so it can no longer be accepted, then 404s on repeat", async () => {
    const revokeEmail = `revoke-${randomUUID()}@x.test`;
    const created = await invitations.create(context, {
      email: revokeEmail,
      rolePreset: "SECRETARY",
      accessMode: "ASSIGNED_ONLY",
      language: "fr",
    });
    expect(created.status).toBe("OK");
    if (created.status !== "OK") return;

    const revoked = await invitations.revoke(context, created.invitation.id);
    expect(revoked).toMatchObject({ status: "OK", invitation: { status: "REVOKED" } });

    // A revoked invitation must drop out of the pending list and be unusable.
    const listed = await invitations.listPending(cabinetId);
    expect(listed.map((i) => i.id)).not.toContain(created.invitation.id);

    const user = randomUUID();
    await createUser(user, revokeEmail, "R");
    const accepted = await invitations.acceptForLogin(user, revokeEmail, new Date());
    expect(accepted).toBeNull();

    // Idempotent-safe and non-disclosing: revoking again is NOT_FOUND.
    const again = await invitations.revoke(context, created.invitation.id);
    expect(again).toEqual({ status: "NOT_FOUND" });
  });

  it("does not revoke an invitation in another cabinet (NOT_FOUND)", async () => {
    const otherCabinet = randomUUID();
    await prisma.cabinet.create({ data: { id: otherCabinet, name: "Other" } });
    const foreign = await prisma.invitation.create({
      data: {
        cabinetId: otherCabinet,
        email: `foreign-${randomUUID()}@x.test`,
        rolePreset: "SECRETARY",
        accessMode: "ASSIGNED_ONLY",
        language: "fr",
        permissions: [],
      },
      select: { id: true },
    });

    const outcome = await invitations.revoke(context, foreign.id);
    expect(outcome).toEqual({ status: "NOT_FOUND" });

    // Untouched in its own cabinet.
    const row = await prisma.invitation.findUniqueOrThrow({
      where: { id: foreign.id },
      select: { status: true },
    });
    expect(row.status).toBe("PENDING");

    await prisma.invitation.deleteMany({ where: { cabinetId: otherCabinet } });
    await prisma.cabinet.delete({ where: { id: otherCabinet } });
  });
});
