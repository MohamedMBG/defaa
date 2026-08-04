import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaService } from "./prisma.service.js";

// Integration test for runtime tenant scoping via PrismaService.withTenant.
// Requires a live Postgres with migrations applied (DATABASE_URL). Seeds two
// cabinets as the superuser (bypasses RLS), then reads through withTenant, which
// drops to dossier_app and sets app.current_cabinet_id so RLS is enforced.
// Skipped when no database is configured so offline/unit runs stay green.

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("PrismaService.withTenant", () => {
  const prisma = new PrismaService();

  const cabinetA = randomUUID();
  const cabinetB = randomUUID();
  const userA = randomUUID();
  const userB = randomUUID();

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.cabinet.createMany({
      data: [
        { id: cabinetA, name: "A" },
        { id: cabinetB, name: "B" },
      ],
    });
    await prisma.user.createMany({
      data: [
        { id: userA, oidcSubject: `sub-${userA}`, email: `${userA}@x.test`, displayName: "A U" },
        { id: userB, oidcSubject: `sub-${userB}`, email: `${userB}@x.test`, displayName: "B U" },
      ],
    });
    await prisma.membership.createMany({
      data: [
        { cabinetId: cabinetA, userId: userA, status: "ACTIVE" },
        { cabinetId: cabinetB, userId: userB, status: "ACTIVE" },
      ],
    });
  });

  afterAll(async () => {
    await prisma.membership.deleteMany({ where: { cabinetId: { in: [cabinetA, cabinetB] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userA, userB] } } });
    await prisma.cabinet.deleteMany({ where: { id: { in: [cabinetA, cabinetB] } } });
    await prisma.$disconnect();
  });

  it("sees only the scoped cabinet's memberships", async () => {
    const seenA = await prisma.withTenant(cabinetA, (tx) =>
      tx.membership.findMany({ select: { cabinetId: true } }),
    );
    expect(seenA.map((m) => m.cabinetId)).toEqual([cabinetA]);

    const seenB = await prisma.withTenant(cabinetB, (tx) =>
      tx.membership.findMany({ select: { cabinetId: true } }),
    );
    expect(seenB.map((m) => m.cabinetId)).toEqual([cabinetB]);
  });

  it("blocks writing a row into another cabinet (WITH CHECK)", async () => {
    await expect(
      prisma.withTenant(cabinetA, (tx) =>
        tx.membership.create({ data: { cabinetId: cabinetB, userId: userB, status: "ACTIVE" } }),
      ),
    ).rejects.toThrow();
  });

  it("rejects a non-UUID cabinetId before touching the database", async () => {
    await expect(prisma.withTenant("not-a-uuid", async () => 1)).rejects.toThrow(
      "withTenant requires a UUID cabinetId",
    );
  });
});
