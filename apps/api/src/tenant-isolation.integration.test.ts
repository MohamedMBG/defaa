import { randomUUID } from "node:crypto";

import type { AuthzSubject, FunctionalPermission, InvitationCreate } from "@dossier-calm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditService } from "./audit/audit.service.js";
import { PrismaService } from "./prisma.service.js";
import { InvitationService } from "./team/invitation.service.js";
import { TeamService, type AdminContext } from "./team/team.service.js";

// Cross-cabinet isolation for the tenant-scoped repository pattern (M1 exit gate,
// §8/§11). Every service read/write flows through PrismaService.withTenant, which
// drops to the non-superuser role and sets app.current_cabinet_id so RLS enforces
// the boundary. These tests prove one cabinet's owner cannot read, update, or
// collide with another cabinet's rows — the deny path, not just the happy path.
// DB-gated so offline/unit runs stay green (RLS needs a live migrated Postgres).

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("cross-cabinet tenant isolation", () => {
  const prisma = new PrismaService();
  const team = new TeamService(prisma, new AuditService(prisma));
  const invitations = new InvitationService(prisma, new AuditService(prisma));

  const cabinetA = randomUUID();
  const cabinetB = randomUUID();
  const ownerA = randomUUID();
  const ownerB = randomUUID();
  const targetB = randomUUID();

  let ownerMembershipA = "";
  let ownerMembershipB = "";
  let targetMembershipB = "";

  function subject(permissions: FunctionalPermission[]): AuthzSubject {
    return {
      membershipStatus: "ACTIVE",
      accessMode: "ALL_NON_RESTRICTED",
      permissions: new Set(permissions),
    };
  }

  const fullOwner = subject([
    "cabinet.manage",
    "team.view",
    "team.invite",
    "team.manage_roles",
    "team.manage_access",
  ]);

  function adminContextA(actorMembershipId: string): AdminContext {
    return {
      cabinetId: cabinetA,
      actorMembershipId,
      actorUserId: ownerA,
      actorSubject: fullOwner,
      requestId: "req-isolation",
    };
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
        { id: ownerA, oidcSubject: `s-${ownerA}`, email: `${ownerA}@x.test`, displayName: "OA" },
        { id: ownerB, oidcSubject: `s-${ownerB}`, email: `${ownerB}@x.test`, displayName: "OB" },
        { id: targetB, oidcSubject: `s-${targetB}`, email: `${targetB}@x.test`, displayName: "TB" },
      ],
    });
    const [oa, ob, tb] = await prisma.$transaction([
      prisma.membership.create({
        data: { cabinetId: cabinetA, userId: ownerA, status: "ACTIVE", rolePreset: "OWNER" },
        select: { id: true },
      }),
      prisma.membership.create({
        data: { cabinetId: cabinetB, userId: ownerB, status: "ACTIVE", rolePreset: "OWNER" },
        select: { id: true },
      }),
      prisma.membership.create({
        data: { cabinetId: cabinetB, userId: targetB, status: "ACTIVE", rolePreset: "CUSTOM" },
        select: { id: true },
      }),
    ]);
    ownerMembershipA = oa.id;
    ownerMembershipB = ob.id;
    targetMembershipB = tb.id;
  });

  afterAll(async () => {
    const cabinetIds = [cabinetA, cabinetB];
    await prisma.auditEvent.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.invitation.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.permissionGrant.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.membership.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.user.deleteMany({ where: { id: { in: [ownerA, ownerB, targetB] } } });
    await prisma.cabinet.deleteMany({ where: { id: { in: cabinetIds } } });
    await prisma.$disconnect();
  });

  it("listMemberships returns only the caller's cabinet rows", async () => {
    const seenA = await team.listMemberships(cabinetA);
    expect(seenA.map((m) => m.id)).toEqual([ownerMembershipA]);

    const seenB = await team.listMemberships(cabinetB);
    expect(seenB.map((m) => m.id).sort()).toEqual([ownerMembershipB, targetMembershipB].sort());

    // No row from the other cabinet leaks into either list.
    expect(seenA.map((m) => m.userId)).not.toContain(ownerB);
    expect(seenB.map((m) => m.userId)).not.toContain(ownerA);
  });

  it("updateMembership cannot reach a membership in another cabinet (NOT_FOUND, not DENIED)", async () => {
    const outcome = await team.updateMembership(
      adminContextA(ownerMembershipA),
      targetMembershipB,
      {
        status: "SUSPENDED",
      },
    );
    // Non-disclosing: a cross-cabinet target is indistinguishable from a
    // nonexistent one. It must never surface as an authorization error either,
    // which would confirm the row exists.
    expect(outcome).toEqual({ status: "NOT_FOUND" });

    // And the target in cabinet B is untouched.
    const row = await prisma.membership.findUniqueOrThrow({
      where: { id: targetMembershipB },
      select: { status: true, version: true },
    });
    expect(row.status).toBe("ACTIVE");
  });

  it("invitation uniqueness is cabinet-scoped, so the same email is invitable in each cabinet", async () => {
    const email = `shared-${randomUUID()}@x.test`;
    const invite = {
      email,
      rolePreset: "LEGAL_ASSISTANT",
      accessMode: "ASSIGNED_ONLY",
      language: "fr",
      permissions: [],
    } satisfies InvitationCreate;

    const inB = await invitations.create(
      {
        cabinetId: cabinetB,
        actorUserId: ownerB,
        actorSubject: fullOwner,
        requestId: "req-isolation",
      },
      invite,
    );
    expect(inB.status).toBe("OK");

    // Same email in cabinet A must NOT collide with B's pending invitation:
    // a global unique constraint would leak B's existence as a false CONFLICT.
    const inA = await invitations.create(
      {
        cabinetId: cabinetA,
        actorUserId: ownerA,
        actorSubject: fullOwner,
        requestId: "req-isolation",
      },
      invite,
    );
    expect(inA.status).toBe("OK");

    // Each invitation lives in its own cabinet.
    const rows = await prisma.invitation.findMany({
      where: { email },
      select: { cabinetId: true },
    });
    expect(rows.map((r) => r.cabinetId).sort()).toEqual([cabinetA, cabinetB].sort());
  });
});
