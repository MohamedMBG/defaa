import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaService } from "../prisma.service.js";
import { LicenseService } from "./license.service.js";

const describeDb = process.env.DATABASE_URL ? describe : describe.skip;
describeDb("licence persistence, audit and cabinet isolation", () => {
  const prisma = new PrismaService();
  const keys = generateKeyPairSync("ed25519");
  const service = new LicenseService(prisma, { enabled: true, publicKey: keys.publicKey });
  const cabinetId = randomUUID();
  const otherCabinetId = randomUUID();
  const actorUserId = randomUUID();
  const context = { cabinetId, actorUserId, requestId: "licence-integration" };
  const issued = Date.now() - 60_000;
  function token(issuedAt: number, cabinet = cabinetId) {
    const claims = {
      version: 1,
      product: "dossier-calm",
      licenseId: randomUUID(),
      cabinetId: cabinet,
      issuedAt: new Date(issuedAt).toISOString(),
      expiresAt: null,
    };
    const body = `MOWAKIL1.${Buffer.from(JSON.stringify(claims)).toString("base64url")}`;
    return `${body}.${sign(null, Buffer.from(body), keys.privateKey).toString("base64url")}`;
  }
  beforeAll(async () => {
    await prisma.$connect();
    await prisma.cabinet.createMany({
      data: [
        { id: cabinetId, name: "Fictional licence test A" },
        { id: otherCabinetId, name: "Fictional licence test B" },
      ],
    });
  });
  afterAll(async () => {
    await prisma.auditEvent.deleteMany({
      where: { cabinetId: { in: [cabinetId, otherCabinetId] } },
    });
    await prisma.cabinet.deleteMany({ where: { id: { in: [cabinetId, otherCabinetId] } } });
    await prisma.$disconnect();
  });
  it("starts without a licence, activates atomically and does not expose the token", async () => {
    expect(await service.status(cabinetId)).toMatchObject({ status: "MISSING", canWrite: false });
    const key = token(issued);
    expect(await service.activate(context, key)).toMatchObject({
      status: "ACTIVE",
      canWrite: true,
    });
    await service.activate(context, key);
    const audit = await prisma.auditEvent.findMany({ where: { cabinetId } });
    expect(audit).toHaveLength(1);
    expect(audit[0]?.action).toBe("cabinet.license_activated");
    expect(JSON.stringify(audit)).not.toContain(key);
    expect(JSON.stringify(await service.status(cabinetId))).not.toContain(key);
  });
  it("rejects another cabinet's key and enforces RLS", async () => {
    await expect(
      service.activate(context, token(issued + 1, otherCabinetId)),
    ).rejects.toMatchObject({ problem: { code: "LICENSE_INVALID" } });
    expect(await service.status(otherCabinetId)).toMatchObject({ status: "MISSING" });
    await prisma.withTenant(otherCabinetId, async (tx) => {
      expect(await tx.cabinet.findUnique({ where: { id: cabinetId } })).toBeNull();
      expect(
        (
          await tx.cabinet.updateMany({
            where: { id: cabinetId },
            data: { licenseToken: "tampered" },
          })
        ).count,
      ).toBe(0);
    });
  });
  it("serializes renewals and rejects replay of older keys", async () => {
    const renewal = token(issued + 1000);
    await Promise.all([service.activate(context, renewal), service.activate(context, renewal)]);
    await expect(service.activate(context, token(issued))).rejects.toMatchObject({
      problem: { code: "LICENSE_INVALID" },
    });
    expect(await prisma.auditEvent.count({ where: { cabinetId } })).toBe(2);
  });
  it("rolls back the licence if its audit write fails", async () => {
    const previous = await prisma.cabinet.findUniqueOrThrow({ where: { id: cabinetId } });
    await expect(
      service.activate({ ...context, actorUserId: "invalid-uuid" }, token(issued + 2000)),
    ).rejects.toThrow();
    const current = await prisma.cabinet.findUniqueOrThrow({ where: { id: cabinetId } });
    expect(current.licenseToken).toBe(previous.licenseToken);
    expect(await prisma.auditEvent.count({ where: { cabinetId } })).toBe(2);
  });
});
