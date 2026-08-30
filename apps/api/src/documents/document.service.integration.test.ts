import { createHash, randomUUID } from "node:crypto";

import type {
  AuthzSubject,
  DocumentListQuery,
  DossierAccessMode,
  FunctionalPermission,
} from "@dossier-calm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";
import { DocumentService, type DocumentContext } from "./document.service.js";
import { StorageService } from "./storage.service.js";

const describeDb = process.env.DATABASE_URL ? describe : describe.skip;

/**
 * In-memory stand-in for object storage. The tests are about the row, the
 * tenant boundary, and the internal-material rule; whether MinIO is reachable
 * is a deployment question, not one this suite should depend on.
 *
 * It reproduces the two properties the real service is trusted for: the caller
 * never names the object, and the bytes are checksummed on the way in.
 */
class MemoryStorage extends StorageService {
  readonly objects = new Map<string, Buffer>();

  constructor() {
    super({ enabled: false });
  }

  override get enabled(): boolean {
    return true;
  }

  override async put(
    cabinetId: string,
    dossierId: string,
    _contentType: string,
    bytes: Buffer,
  ): Promise<{ storageKey: string; sizeBytes: number; checksumSha256: string }> {
    const storageKey = `cabinets/${cabinetId}/dossiers/${dossierId}/${randomUUID()}`;
    this.objects.set(storageKey, bytes);
    return {
      storageKey,
      sizeBytes: bytes.byteLength,
      checksumSha256: createHash("sha256").update(bytes).digest("hex"),
    };
  }

  override async get(storageKey: string): Promise<Buffer> {
    const bytes = this.objects.get(storageKey);
    if (!bytes) throw new Error(`Object ${storageKey} does not exist.`);
    return bytes;
  }
}

describeDb("documents", () => {
  const prisma = new PrismaService();
  const storage = new MemoryStorage();
  const documents = new DocumentService(
    prisma,
    new AuditService(prisma),
    new DossierAccessResolver(),
    storage,
  );

  const cabinetA = randomUUID();
  const cabinetB = randomUUID();
  const userA = randomUUID();
  const userB = randomUUID();
  const users = [userA, userB];
  let membershipA = "";
  let membershipB = "";
  let reference = 0;

  const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.from("مذكرة")]);

  const permissions: FunctionalPermission[] = [
    "dossier.view",
    "document.view",
    "document.upload",
    "document.download",
  ];

  function subject(
    accessMode: DossierAccessMode = "ALL_EXCEPT_DENIED",
    extra: FunctionalPermission[] = [],
  ): AuthzSubject {
    return {
      membershipStatus: "ACTIVE",
      accessMode,
      permissions: new Set([...permissions, ...extra]),
    };
  }

  function contextA(extra: FunctionalPermission[] = []): DocumentContext {
    return {
      cabinetId: cabinetA,
      actorUserId: userA,
      actorMembershipId: membershipA,
      actorSubject: subject("ALL_EXCEPT_DENIED", extra),
      requestId: "req-document",
    };
  }

  function contextB(): DocumentContext {
    return {
      cabinetId: cabinetB,
      actorUserId: userB,
      actorMembershipId: membershipB,
      actorSubject: subject(),
      requestId: "req-document",
    };
  }

  const query = (overrides: Partial<DocumentListQuery> = {}): DocumentListQuery => ({
    page: 1,
    pageSize: 100,
    ...overrides,
  });

  async function dossier(cabinetId = cabinetA): Promise<string> {
    return (
      await prisma.dossier.create({
        data: {
          cabinetId,
          internalReference: `D/${(reference += 1)}/${randomUUID().slice(0, 6)}`,
          title: "ملف اختباري للوثيقة",
        },
        select: { id: true },
      })
    ).id;
  }

  async function upload(
    dossierId: string,
    context = contextA(),
    isInternal = false,
    name = "مذكرة.pdf",
  ): Promise<string> {
    const outcome = await documents.upload(
      context,
      dossierId,
      { source: "CABINET", isInternal, name },
      { originalName: name, contentType: "application/pdf", bytes: PDF },
    );
    if (outcome.status !== "OK") throw new Error(outcome.status);
    return outcome.document.id;
  }

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.cabinet.createMany({
      data: [
        { id: cabinetA, name: "Document cabinet A" },
        { id: cabinetB, name: "Document cabinet B" },
      ],
    });
    await prisma.user.createMany({
      data: [
        { id: userA, oidcSubject: `doc-${userA}`, email: `${userA}@doc.test`, displayName: "A" },
        { id: userB, oidcSubject: `doc-${userB}`, email: `${userB}@doc.test`, displayName: "B" },
      ],
    });
    const [a, b] = await prisma.$transaction([
      prisma.membership.create({
        data: { cabinetId: cabinetA, userId: userA, status: "ACTIVE", rolePreset: "LAWYER" },
        select: { id: true },
      }),
      prisma.membership.create({
        data: { cabinetId: cabinetB, userId: userB, status: "ACTIVE", rolePreset: "LAWYER" },
        select: { id: true },
      }),
    ]);
    membershipA = a.id;
    membershipB = b.id;
  });

  afterAll(async () => {
    const cabinetIds = [cabinetA, cabinetB];
    await prisma.document.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.dossierAssignment.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.dossierAccessRule.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.dossier.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.auditEvent.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.permissionGrant.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.membership.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.cabinet.deleteMany({ where: { id: { in: cabinetIds } } });
    await prisma.$disconnect();
  });

  it("stores the bytes under a server-assigned key and records the row that points at them", async () => {
    const dossierId = await dossier();
    const id = await upload(dossierId);

    const row = await prisma.document.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      cabinetId: cabinetA,
      dossierId,
      contentType: "application/pdf",
      sizeBytes: PDF.byteLength,
      isInternal: false,
      deletedAt: null,
    });
    expect(row.checksumSha256).toBe(createHash("sha256").update(PDF).digest("hex"));
    // The key is derived from the tenant, never from the uploaded filename.
    expect(row.storageKey.startsWith(`cabinets/${cabinetA}/dossiers/${dossierId}/`)).toBe(true);
    expect(row.storageKey).not.toContain("مذكرة");
  });

  it("keeps the document name out of the audit trail", async () => {
    const dossierId = await dossier();
    const id = await upload(dossierId, contextA(), false, "عقد كراء سري.pdf");

    const event = await prisma.auditEvent.findFirstOrThrow({
      where: {
        cabinetId: cabinetA,
        action: "document.uploaded",
        metadata: { path: ["documentId"], equals: id },
      },
    });
    expect(JSON.stringify(event.metadata)).not.toContain("عقد كراء سري");
  });

  it("returns the exact bytes that were stored", async () => {
    const dossierId = await dossier();
    const id = await upload(dossierId);

    const content = await documents.download(contextA(), id);
    expect(content?.bytes.equals(PDF)).toBe(true);
    expect(content?.document.id).toBe(id);
  });

  it("never discloses another cabinet's document, by list or by id", async () => {
    const dossierId = await dossier();
    const id = await upload(dossierId);

    expect(await documents.findById(contextB(), id)).toBeNull();
    expect(await documents.download(contextB(), id)).toBeNull();
    const page = await documents.list(contextB(), query());
    expect(page.items.map((item) => item.id)).not.toContain(id);
  });

  it("hides internal material from a member without document.view_internal", async () => {
    const dossierId = await dossier();
    const internalId = await upload(dossierId, contextA(["document.view_internal"]), true);
    const ordinaryId = await upload(dossierId);

    const restricted = await documents.list(contextA(), query({ dossierId }));
    expect(restricted.items.map((item) => item.id)).toEqual([ordinaryId]);
    expect(restricted.total).toBe(1);
    // Indistinguishable from absent, never a distinguishing refusal.
    expect(await documents.findById(contextA(), internalId)).toBeNull();

    const privileged = await documents.list(
      contextA(["document.view_internal"]),
      query({ dossierId }),
    );
    expect(privileged.items.map((item) => item.id).sort()).toEqual([internalId, ordinaryId].sort());
  });

  it("refuses to mark a document internal without document.view_internal", async () => {
    const dossierId = await dossier();
    const outcome = await documents.upload(
      contextA(),
      dossierId,
      { source: "CABINET", isInternal: true },
      { originalName: "ملاحظات.pdf", contentType: "application/pdf", bytes: PDF },
    );
    expect(outcome.status).toBe("INTERNAL_NOT_PERMITTED");
    expect(await prisma.document.count({ where: { dossierId } })).toBe(0);
  });

  it("refuses an upload against a dossier the caller cannot open", async () => {
    const foreign = await dossier(cabinetB);
    const outcome = await documents.upload(
      contextA(),
      foreign,
      { source: "CABINET", isInternal: false },
      { originalName: "مذكرة.pdf", contentType: "application/pdf", bytes: PDF },
    );
    expect(outcome.status).toBe("DOSSIER_NOT_FOUND");
  });

  it("soft-removes: the row and the stored object both survive, and the list stops showing it", async () => {
    const dossierId = await dossier();
    const id = await upload(dossierId);
    const storageKey = (
      await prisma.document.findUniqueOrThrow({ where: { id }, select: { storageKey: true } })
    ).storageKey;

    expect(await documents.remove(contextA(), id)).toEqual({ status: "OK" });

    const row = await prisma.document.findUniqueOrThrow({ where: { id } });
    expect(row.deletedAt).not.toBeNull();
    expect(row.deletedBy).toBe(userA);
    expect(storage.objects.has(storageKey)).toBe(true);

    const page = await documents.list(contextA(), query({ dossierId }));
    expect(page.items).toHaveLength(0);
    // Already gone from the caller's view, so a second removal is a 404.
    expect(await documents.remove(contextA(), id)).toEqual({ status: "NOT_FOUND" });
  });

  it("filters by source and by name without leaking another dossier's files", async () => {
    const mine = await dossier();
    const other = await dossier();
    const id = await upload(mine, contextA(), false, "استئناف.pdf");
    await upload(other, contextA(), false, "طلب.pdf");

    const byDossier = await documents.list(contextA(), query({ dossierId: mine }));
    expect(byDossier.items.map((item) => item.id)).toEqual([id]);

    const bySearch = await documents.list(contextA(), query({ search: "استئناف" }));
    expect(bySearch.items.map((item) => item.id)).toEqual([id]);

    const byMissingSource = await documents.list(contextA(), query({ source: "COURT" }));
    expect(byMissingSource.items.map((item) => item.id)).not.toContain(id);
  });
});
