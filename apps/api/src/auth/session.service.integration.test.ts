import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaService } from "../prisma.service.js";
import { SessionService } from "./session.service.js";

// Integration test for the session store. Requires a live Postgres with
// migrations applied (DATABASE_URL); skipped otherwise so offline runs stay green.

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("SessionService", () => {
  const prisma = new PrismaService();
  const sessions = new SessionService(prisma);

  const cabinetId = randomUUID();
  const userId = randomUUID();
  let membershipId = "";

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.cabinet.create({ data: { id: cabinetId, name: "S" } });
    await prisma.user.create({
      data: {
        id: userId,
        oidcSubject: `sub-${userId}`,
        email: `${userId}@x.test`,
        displayName: "S U",
      },
    });
    const membership = await prisma.membership.create({
      data: {
        cabinetId,
        userId,
        status: "ACTIVE",
        accessMode: "ALL_NON_RESTRICTED",
        permissions: { create: [{ cabinetId, permission: "dossier.view" }] },
      },
      select: { id: true },
    });
    membershipId = membership.id;
  });

  afterAll(async () => {
    await prisma.session.deleteMany({ where: { cabinetId } });
    await prisma.permissionGrant.deleteMany({ where: { cabinetId } });
    await prisma.membership.deleteMany({ where: { cabinetId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.cabinet.deleteMany({ where: { id: cabinetId } });
    await prisma.$disconnect();
  });

  it("creates then resolves a valid session with its membership grants", async () => {
    const created = await sessions.create({
      userId,
      membershipId,
      cabinetId,
      ttlSeconds: 3600,
      now: new Date(),
    });

    const resolved = await sessions.findValid(created.id, new Date());
    expect(resolved?.membership.cabinetId).toBe(cabinetId);
    expect(resolved?.membership.status).toBe("ACTIVE");
    expect(resolved?.membership.permissions.map((g) => g.permission)).toEqual(["dossier.view"]);
  });

  it("does not resolve an expired session", async () => {
    const past = new Date(Date.now() - 10_000);
    const created = await sessions.create({
      userId,
      membershipId,
      cabinetId,
      ttlSeconds: 1,
      now: past,
    });

    expect(await sessions.findValid(created.id, new Date())).toBeNull();
  });

  it("does not resolve a revoked session", async () => {
    const created = await sessions.create({
      userId,
      membershipId,
      cabinetId,
      ttlSeconds: 3600,
      now: new Date(),
    });

    await sessions.revoke(created.id, new Date());
    expect(await sessions.findValid(created.id, new Date())).toBeNull();
  });
});
