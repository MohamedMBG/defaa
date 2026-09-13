import { randomUUID } from "node:crypto";

import type {
  AuthzSubject,
  DeadlineListQuery,
  DossierAccessMode,
  FunctionalPermission,
} from "@dossier-calm/contracts";
import { deadlineCreateSchema } from "@dossier-calm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";
import { DeadlineService, type DeadlineContext } from "./deadline.service.js";

// الآجال backend: tenant isolation, per-dossier access filtering that reaches
// the count as well as the rows, the three-state lifecycle and its terminal
// rules, the preservation of a previous date on reschedule, and independent
// verification. Every read/write flows through PrismaService.withTenant, so
// these exercise the real RLS boundary rather than application filtering alone.
// DB-gated like the sibling integration suites.

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("deadlines", () => {
  const prisma = new PrismaService();
  const audit = new AuditService(prisma);
  const resolver = new DossierAccessResolver();
  const deadlines = new DeadlineService(prisma, audit, resolver);

  const cabinetA = randomUUID();
  const cabinetB = randomUUID();
  const lawyerA = randomUUID();
  const lawyerB = randomUUID();
  /** Every user this suite creates, so afterAll can remove them all. */
  const users: string[] = [lawyerA, lawyerB];

  let lawyerMembershipA = "";
  let lawyerMembershipB = "";

  const deadlinePermissions: FunctionalPermission[] = [
    "deadline.view",
    "deadline.manage",
    "deadline.verify",
    "dossier.view",
  ];

  function subject(
    permissions: FunctionalPermission[],
    accessMode: DossierAccessMode = "ALL_EXCEPT_DENIED",
  ): AuthzSubject {
    return { membershipStatus: "ACTIVE", accessMode, permissions: new Set(permissions) };
  }

  function lawyerContextA(): DeadlineContext {
    return {
      cabinetId: cabinetA,
      actorUserId: lawyerA,
      actorMembershipId: lawyerMembershipA,
      actorSubject: subject(deadlinePermissions),
      requestId: "req-deadline",
    };
  }

  function lawyerContextB(): DeadlineContext {
    return {
      cabinetId: cabinetB,
      actorUserId: lawyerB,
      actorMembershipId: lawyerMembershipB,
      actorSubject: subject(deadlinePermissions),
      requestId: "req-deadline",
    };
  }

  /**
   * A fresh membership per access scenario. Assignments and access rules
   * accumulate on a membership, so reusing one across cases would let an earlier
   * test decide a later one's visibility.
   */
  async function newMember(
    cabinetId: string,
    accessMode: DossierAccessMode,
  ): Promise<{ context: DeadlineContext; membershipId: string }> {
    const userId = randomUUID();
    users.push(userId);
    await prisma.user.create({
      data: {
        id: userId,
        oidcSubject: `s-${userId}`,
        email: `${userId}@x.test`,
        displayName: "AA",
      },
    });
    const membership = await prisma.membership.create({
      data: { cabinetId, userId, status: "ACTIVE", rolePreset: "LEGAL_ASSISTANT", accessMode },
      select: { id: true },
    });

    return {
      membershipId: membership.id,
      context: {
        cabinetId,
        actorUserId: userId,
        actorMembershipId: membership.id,
        actorSubject: subject(deadlinePermissions, accessMode),
        requestId: "req-deadline",
      },
    };
  }

  let reference = 0;
  /** A fictional dossier in the given cabinet. */
  async function newDossier(
    cabinetId = cabinetA,
    overrides: { isRestricted?: boolean } = {},
  ): Promise<string> {
    const dossier = await prisma.dossier.create({
      data: {
        cabinetId,
        internalReference: `D/${(reference += 1)}/${randomUUID().slice(0, 6)}`,
        title: "ملف اختبار الآجال",
        isRestricted: overrides.isRestricted ?? false,
      },
      select: { id: true },
    });
    return dossier.id;
  }

  const listQuery = (overrides: Partial<DeadlineListQuery> = {}): DeadlineListQuery => ({
    onlyOverdue: false,
    page: 1,
    pageSize: 100,
    ...overrides,
  });

  /** Records a fictional deadline on `dossierId` as the cabinet-A lawyer. */
  async function record(
    dossierId: string,
    dueAt: string,
    overrides: Record<string, unknown> = {},
    context = lawyerContextA(),
  ): Promise<string> {
    // Parsed exactly as the controller parses a request body. Normalisation —
    // lower-casing an address, dropping a duplicate — belongs to the contract,
    // so a helper that skipped it would assert behaviour no real request has.
    const input = deadlineCreateSchema.parse({
      title: "أجل الاستئناف",
      kind: "APPEAL",
      dueAt: new Date(dueAt),
      isCritical: false,
      ...overrides,
    });
    const outcome = await deadlines.create(context, dossierId, input);
    if (outcome.status !== "OK") throw new Error(`create failed: ${outcome.status}`);
    return outcome.deadline.id;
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
        { id: lawyerA, oidcSubject: `s-${lawyerA}`, email: `${lawyerA}@x.test`, displayName: "LA" },
        { id: lawyerB, oidcSubject: `s-${lawyerB}`, email: `${lawyerB}@x.test`, displayName: "LB" },
      ],
    });
    const [la, lb] = await prisma.$transaction([
      prisma.membership.create({
        data: {
          cabinetId: cabinetA,
          userId: lawyerA,
          status: "ACTIVE",
          rolePreset: "LAWYER",
          accessMode: "ALL_EXCEPT_DENIED",
        },
        select: { id: true },
      }),
      prisma.membership.create({
        data: {
          cabinetId: cabinetB,
          userId: lawyerB,
          status: "ACTIVE",
          rolePreset: "LAWYER",
          accessMode: "ALL_EXCEPT_DENIED",
        },
        select: { id: true },
      }),
    ]);
    lawyerMembershipA = la.id;
    lawyerMembershipB = lb.id;
  });

  afterAll(async () => {
    const cabinetIds = [cabinetA, cabinetB];
    await prisma.deadlineReminderDelivery.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.deadline.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.hearing.updateMany({
      where: { cabinetId: { in: cabinetIds } },
      data: { nextHearingId: null },
    });
    await prisma.hearing.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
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

  // --- Recording ------------------------------------------------------------

  it("records a deadline under the caller's cabinet, always PENDING", async () => {
    const dossierId = await newDossier();
    const id = await record(dossierId, "2026-10-01T00:00:00.000Z", { isCritical: true });

    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: {
        cabinetId: true,
        dossierId: true,
        status: true,
        isCritical: true,
        completedAt: true,
        cancelledAt: true,
        cancelReason: true,
        verifiedAt: true,
        verifiedBy: true,
        version: true,
        createdBy: true,
      },
    });
    // The cabinet comes from the session, never a payload.
    expect(row.cabinetId).toBe(cabinetA);
    expect(row.dossierId).toBe(dossierId);
    expect(row.status).toBe("PENDING");
    expect(row.isCritical).toBe(true);
    // A deadline that is already met, cancelled, or verified is not a state the
    // API can produce.
    expect(row.completedAt).toBeNull();
    expect(row.cancelledAt).toBeNull();
    expect(row.cancelReason).toBeNull();
    expect(row.verifiedAt).toBeNull();
    expect(row.verifiedBy).toBeNull();
    expect(row.version).toBe(1);
    expect(row.createdBy).toBe(lawyerA);
  });

  it("refuses to record a deadline on a file the caller cannot open", async () => {
    const dossierId = await newDossier();
    const outsider = await newMember(cabinetA, "ASSIGNED_ONLY");

    const outcome = await deadlines.create(outsider.context, dossierId, {
      title: "أجل",
      kind: "OTHER",
      dueAt: new Date("2026-10-02T00:00:00.000Z"),
      isCritical: false,
    } as never);
    expect(outcome.status).toBe("DOSSIER_NOT_FOUND");
    expect(await prisma.deadline.count({ where: { dossierId } })).toBe(0);
  });

  it("refuses a responsible member from another cabinet, or one that is not active", async () => {
    const dossierId = await newDossier();

    const foreign = await deadlines.create(lawyerContextA(), dossierId, {
      title: "أجل",
      kind: "OTHER",
      dueAt: new Date("2026-10-03T00:00:00.000Z"),
      isCritical: false,
      responsibleMembershipId: lawyerMembershipB,
    } as never);
    expect(foreign.status).toBe("RESPONSIBLE_NOT_FOUND");

    const suspended = await newMember(cabinetA, "ASSIGNED_ONLY");
    await prisma.membership.update({
      where: { id: suspended.membershipId },
      data: { status: "SUSPENDED" },
    });
    const inactive = await deadlines.create(lawyerContextA(), dossierId, {
      title: "أجل",
      kind: "OTHER",
      dueAt: new Date("2026-10-03T00:00:00.000Z"),
      isCritical: false,
      responsibleMembershipId: suspended.membershipId,
    } as never);
    expect(inactive.status).toBe("RESPONSIBLE_NOT_FOUND");

    expect(await prisma.deadline.count({ where: { dossierId } })).toBe(0);
  });

  it("accepts an active member of the caller's own cabinet", async () => {
    const dossierId = await newDossier();
    const colleague = await newMember(cabinetA, "ASSIGNED_ONLY");

    const id = await record(dossierId, "2026-10-04T00:00:00.000Z", {
      responsibleMembershipId: colleague.membershipId,
    });
    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: { responsibleMembershipId: true },
    });
    expect(row.responsibleMembershipId).toBe(colleague.membershipId);
  });

  it("stores explicit SMTP reminder recipients and audits only their count", async () => {
    const dossierId = await newDossier();
    const id = await record(dossierId, "2026-10-04T12:00:00.000Z", {
      emails: ["LAWYER@example.invalid", "assistant@example.invalid"],
    });

    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: { emails: true },
    });
    expect(row.emails).toEqual(["lawyer@example.invalid", "assistant@example.invalid"]);

    const event = await prisma.auditEvent.findFirstOrThrow({
      where: { cabinetId: cabinetA, action: "deadline.created" },
      orderBy: { createdAt: "desc" },
      select: { metadata: true },
    });
    expect((event.metadata as { reminderEmailCount?: number }).reminderEmailCount).toBe(2);
    expect(JSON.stringify(event.metadata)).not.toContain("lawyer@example.invalid");
  });

  // --- Tenancy --------------------------------------------------------------

  it("a deadline in another cabinet is invisible, not forbidden", async () => {
    const dossierId = await newDossier();
    const id = await record(dossierId, "2026-10-05T00:00:00.000Z");

    expect(await deadlines.findById(lawyerContextB(), id)).toBeNull();

    const listed = await deadlines.list(lawyerContextB(), listQuery());
    expect(listed.items.map((d) => d.id)).not.toContain(id);

    expect((await deadlines.update(lawyerContextB(), id, { title: "اختطاف" })).status).toBe(
      "NOT_FOUND",
    );
    expect((await deadlines.complete(lawyerContextB(), id, {})).status).toBe("NOT_FOUND");
    expect((await deadlines.cancel(lawyerContextB(), id, { reason: "اختطاف" })).status).toBe(
      "NOT_FOUND",
    );
    expect(
      (
        await deadlines.reschedule(lawyerContextB(), id, {
          dueAt: new Date("2027-01-01T00:00:00.000Z"),
          reason: "اختطاف",
        })
      ).status,
    ).toBe("NOT_FOUND");
    expect((await deadlines.verify(lawyerContextB(), id)).status).toBe("NOT_FOUND");

    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: { title: true, status: true, dueAt: true, verifiedAt: true },
    });
    expect(row.title).toBe("أجل الاستئناف");
    expect(row.status).toBe("PENDING");
    expect(row.dueAt.toISOString()).toBe("2026-10-05T00:00:00.000Z");
    expect(row.verifiedAt).toBeNull();
  });

  // --- Per-dossier access ---------------------------------------------------

  it("an explicit DENY hides a file's deadlines from the list AND from the total", async () => {
    const open = await newDossier();
    const denied = await newDossier();
    await record(open, "2026-10-06T00:00:00.000Z");
    const hidden = await record(denied, "2026-10-07T00:00:00.000Z");

    const member = await newMember(cabinetA, "ALL_EXCEPT_DENIED");
    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        membershipId: member.membershipId,
        dossierId: denied,
        effect: "DENY",
        reason: "conflict of interest",
      },
    });

    const listed = await deadlines.list(member.context, listQuery({ dossierId: denied }));
    expect(listed.items).toEqual([]);
    // A count that includes an unreachable file is itself a disclosure — and
    // الآجال المتأخرة is exactly such a count.
    expect(listed.total).toBe(0);
    expect(
      (await deadlines.list(member.context, listQuery({ dossierId: denied, onlyOverdue: true })))
        .total,
    ).toBe(0);

    const visible = await deadlines.list(member.context, listQuery({ dossierId: open }));
    expect(visible.total).toBe(1);

    expect(await deadlines.findById(member.context, hidden)).toBeNull();
    expect((await deadlines.listForDossier(member.context, denied, listQuery())).status).toBe(
      "DOSSIER_NOT_FOUND",
    );
  });

  it("a restricted file's deadlines need an explicit ALLOW", async () => {
    const confidential = await newDossier(cabinetA, { isRestricted: true });
    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        membershipId: lawyerMembershipA,
        dossierId: confidential,
        effect: "ALLOW",
        reason: "owns this matter",
      },
    });
    const id = await record(confidential, "2026-10-08T00:00:00.000Z");

    const member = await newMember(cabinetA, "ALL_EXCEPT_DENIED");
    expect(await deadlines.findById(member.context, id)).toBeNull();
    expect(
      (await deadlines.list(member.context, listQuery({ dossierId: confidential }))).total,
    ).toBe(0);

    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        membershipId: member.membershipId,
        dossierId: confidential,
        effect: "ALLOW",
        reason: "brought onto this matter",
      },
    });
    expect(await deadlines.findById(member.context, id)).not.toBeNull();
  });

  it("ASSIGNED_ONLY sees the deadlines of assigned files and no others", async () => {
    const assigned = await newDossier();
    const other = await newDossier();
    const onAssigned = await record(assigned, "2026-10-09T00:00:00.000Z");
    const onOther = await record(other, "2026-10-10T00:00:00.000Z");

    const member = await newMember(cabinetA, "ASSIGNED_ONLY");
    await prisma.dossierAssignment.create({
      data: { cabinetId: cabinetA, dossierId: assigned, membershipId: member.membershipId },
    });

    const listed = await deadlines.list(member.context, listQuery());
    const ids = listed.items.map((d) => d.id);
    expect(ids).toContain(onAssigned);
    expect(ids).not.toContain(onOther);
    expect(listed.total).toBe(listed.items.length);
    expect(await deadlines.findById(member.context, onOther)).toBeNull();
  });

  it("paginates honestly under access filtering", async () => {
    const assigned = await newDossier();
    const hidden = await newDossier();
    await record(assigned, "2026-11-01T00:00:00.000Z");
    await record(assigned, "2026-11-02T00:00:00.000Z");
    await record(assigned, "2026-11-03T00:00:00.000Z");
    await record(hidden, "2026-11-04T00:00:00.000Z");

    const member = await newMember(cabinetA, "ASSIGNED_ONLY");
    await prisma.dossierAssignment.create({
      data: { cabinetId: cabinetA, dossierId: assigned, membershipId: member.membershipId },
    });

    const first = await deadlines.list(member.context, listQuery({ page: 1, pageSize: 2 }));
    expect(first.items).toHaveLength(2);
    expect(first.total).toBe(3);

    const second = await deadlines.list(member.context, listQuery({ page: 2, pageSize: 2 }));
    expect(second.items).toHaveLength(1);
    expect(second.total).toBe(3);
    expect(first.items.map((d) => d.id)).not.toContain(second.items[0]?.id);
  });

  it("the file's deadlines tab reports an unreachable file as missing", async () => {
    const dossierId = await newDossier();
    await record(dossierId, "2026-10-11T00:00:00.000Z");

    const stranger = await newMember(cabinetA, "ASSIGNED_ONLY");
    expect((await deadlines.listForDossier(stranger.context, dossierId, listQuery())).status).toBe(
      "DOSSIER_NOT_FOUND",
    );
    expect((await deadlines.listForDossier(lawyerContextB(), dossierId, listQuery())).status).toBe(
      "DOSSIER_NOT_FOUND",
    );

    const own = await deadlines.listForDossier(lawyerContextA(), dossierId, listQuery());
    expect(own.status).toBe("OK");
    if (own.status === "OK") expect(own.page.total).toBe(1);
  });

  // --- Filters --------------------------------------------------------------

  it("onlyOverdue returns pending periods that have lapsed, and nothing settled", async () => {
    const dossierId = await newDossier();
    const lapsed = await record(dossierId, "2020-01-01T00:00:00.000Z");
    const ahead = await record(dossierId, "2099-01-01T00:00:00.000Z");
    const lapsedButDone = await record(dossierId, "2020-02-01T00:00:00.000Z");
    const lapsedButCancelled = await record(dossierId, "2020-03-01T00:00:00.000Z");

    await deadlines.complete(lawyerContextA(), lapsedButDone, {});
    await deadlines.cancel(lawyerContextA(), lapsedButCancelled, { reason: "لم يعد الأجل ساريا" });

    const overdue = await deadlines.list(
      lawyerContextA(),
      listQuery({ dossierId, onlyOverdue: true }),
    );
    const ids = overdue.items.map((d) => d.id);

    expect(ids).toEqual([lapsed]);
    expect(overdue.total).toBe(1);
    // A settled deadline is never overdue, however far behind its date sits.
    expect(ids).not.toContain(ahead);
    expect(ids).not.toContain(lapsedButDone);
    expect(ids).not.toContain(lapsedButCancelled);
  });

  it("from is inclusive and to is exclusive", async () => {
    const dossierId = await newDossier();
    const before = await record(dossierId, "2027-02-01T08:00:00.000Z");
    const onFrom = await record(dossierId, "2027-02-02T00:00:00.000Z");
    const inside = await record(dossierId, "2027-02-02T15:00:00.000Z");
    const onTo = await record(dossierId, "2027-02-03T00:00:00.000Z");

    const window = await deadlines.list(
      lawyerContextA(),
      listQuery({
        dossierId,
        from: new Date("2027-02-02T00:00:00.000Z"),
        to: new Date("2027-02-03T00:00:00.000Z"),
      }),
    );
    const ids = window.items.map((d) => d.id);

    expect(ids).toEqual([onFrom, inside]);
    expect(window.total).toBe(2);
    expect(ids).not.toContain(before);
    expect(ids).not.toContain(onTo);
  });

  it("filters by kind and by responsible member", async () => {
    const dossierId = await newDossier();
    const colleague = await newMember(cabinetA, "ASSIGNED_ONLY");
    const appeal = await record(dossierId, "2027-03-01T00:00:00.000Z", { kind: "APPEAL" });
    const payment = await record(dossierId, "2027-03-02T00:00:00.000Z", {
      kind: "PAYMENT",
      responsibleMembershipId: colleague.membershipId,
    });

    const byKind = await deadlines.list(lawyerContextA(), listQuery({ dossierId, kind: "APPEAL" }));
    expect(byKind.items.map((d) => d.id)).toEqual([appeal]);

    const byMember = await deadlines.list(
      lawyerContextA(),
      listQuery({ dossierId, responsibleMembershipId: colleague.membershipId }),
    );
    expect(byMember.items.map((d) => d.id)).toEqual([payment]);
  });

  // --- Update ---------------------------------------------------------------

  it("updates the description, bumps the version, and never touches the date or the state", async () => {
    const dossierId = await newDossier();
    const id = await record(dossierId, "2027-04-01T00:00:00.000Z");

    const updated = await deadlines.update(lawyerContextA(), id, {
      title: "أجل الطعن بالنقض",
      kind: "CASSATION",
      isCritical: true,
      notes: "يحتسب من تاريخ التبليغ",
    });
    expect(updated.status).toBe("OK");

    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: {
        title: true,
        kind: true,
        isCritical: true,
        dueAt: true,
        status: true,
        completedAt: true,
        cancelledAt: true,
        verifiedAt: true,
        version: true,
        updatedBy: true,
      },
    });
    expect(row.title).toBe("أجل الطعن بالنقض");
    expect(row.kind).toBe("CASSATION");
    expect(row.isCritical).toBe(true);
    // Moving a legal deadline is reschedule, never a field update.
    expect(row.dueAt.toISOString()).toBe("2027-04-01T00:00:00.000Z");
    expect(row.status).toBe("PENDING");
    expect(row.completedAt).toBeNull();
    expect(row.cancelledAt).toBeNull();
    expect(row.verifiedAt).toBeNull();
    expect(row.version).toBe(2);
    expect(row.updatedBy).toBe(lawyerA);
  });

  it("an explicit null hands the deadline back to the file's team", async () => {
    const dossierId = await newDossier();
    const colleague = await newMember(cabinetA, "ASSIGNED_ONLY");
    const id = await record(dossierId, "2027-04-02T00:00:00.000Z", {
      responsibleMembershipId: colleague.membershipId,
    });

    expect(
      (await deadlines.update(lawyerContextA(), id, { responsibleMembershipId: null })).status,
    ).toBe("OK");
    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: { responsibleMembershipId: true },
    });
    expect(row.responsibleMembershipId).toBeNull();
  });

  it("refuses to repoint a deadline at another cabinet's membership", async () => {
    const dossierId = await newDossier();
    const id = await record(dossierId, "2027-04-03T00:00:00.000Z");

    const outcome = await deadlines.update(lawyerContextA(), id, {
      responsibleMembershipId: lawyerMembershipB,
    });
    expect(outcome.status).toBe("RESPONSIBLE_NOT_FOUND");

    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: { responsibleMembershipId: true },
    });
    expect(row.responsibleMembershipId).toBeNull();
  });

  // --- Lifecycle ------------------------------------------------------------

  it("completes a deadline and stamps the member and the instant", async () => {
    const dossierId = await newDossier();
    const id = await record(dossierId, "2027-05-01T00:00:00.000Z");

    const outcome = await deadlines.complete(lawyerContextA(), id, { note: "وصل الإيداع 12/2026" });
    expect(outcome.status).toBe("OK");

    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: { status: true, completedAt: true, completedBy: true, cancelledAt: true },
    });
    expect(row.status).toBe("COMPLETED");
    expect(row.completedAt).not.toBeNull();
    expect(row.completedBy).toBe(lawyerA);
    expect(row.cancelledAt).toBeNull();
  });

  it("cancels a deadline with its reason, and keeps the row", async () => {
    const dossierId = await newDossier();
    const id = await record(dossierId, "2027-05-02T00:00:00.000Z");

    const outcome = await deadlines.cancel(lawyerContextA(), id, {
      reason: "تم التصالح فانتفى الأجل",
    });
    expect(outcome.status).toBe("OK");

    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: {
        status: true,
        cancelledAt: true,
        cancelledBy: true,
        cancelReason: true,
        completedAt: true,
      },
    });
    // Removal is cancellation: there is no hard delete and no deletedAt.
    expect(row.status).toBe("CANCELLED");
    expect(row.cancelledAt).not.toBeNull();
    expect(row.cancelledBy).toBe(lawyerA);
    expect(row.cancelReason).toBe("تم التصالح فانتفى الأجل");
    expect(row.completedAt).toBeNull();
  });

  it("reschedules and preserves the previous date in the audit history", async () => {
    const dossierId = await newDossier();
    const id = await record(dossierId, "2027-06-01T00:00:00.000Z", { isCritical: true });

    const outcome = await deadlines.reschedule(lawyerContextA(), id, {
      dueAt: new Date("2027-06-15T00:00:00.000Z"),
      reason: "تم التبليغ في تاريخ لاحق",
    });
    expect(outcome.status).toBe("OK");

    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: { dueAt: true, status: true, version: true },
    });
    expect(row.dueAt.toISOString()).toBe("2027-06-15T00:00:00.000Z");
    // Rescheduling is not a way to settle a deadline.
    expect(row.status).toBe("PENDING");
    expect(row.version).toBe(2);

    const events = await prisma.auditEvent.findMany({
      where: { cabinetId: cabinetA, action: "deadline.rescheduled" },
      select: { severity: true, metadata: true },
    });
    const forDeadline = events.filter(
      (event) => (event.metadata as { deadlineId?: string } | null)?.deadlineId === id,
    );
    expect(forDeadline).toHaveLength(1);
    expect(forDeadline[0]?.severity).toBe("WARNING");

    // The previous value has no column to survive in, so the audit event IS the
    // preservation AGENTS.md §2 requires.
    const metadata = forDeadline[0]?.metadata as {
      previousDueAt?: string;
      dueAt?: string;
      reason?: string;
    };
    expect(metadata.previousDueAt).toBe("2027-06-01T00:00:00.000Z");
    expect(metadata.dueAt).toBe("2027-06-15T00:00:00.000Z");
    expect(metadata.reason).toBe("تم التبليغ في تاريخ لاحق");
  });

  it("verifies a critical deadline independently, writing only the verification pair", async () => {
    const dossierId = await newDossier();
    const id = await record(dossierId, "2027-07-01T00:00:00.000Z", { isCritical: true });
    const verifier = await newMember(cabinetA, "ALL_EXCEPT_DENIED");

    const outcome = await deadlines.verify(verifier.context, id);
    expect(outcome.status).toBe("OK");

    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: {
        verifiedAt: true,
        verifiedBy: true,
        status: true,
        dueAt: true,
        completedAt: true,
      },
    });
    expect(row.verifiedAt).not.toBeNull();
    expect(row.verifiedBy).toBe(verifier.context.actorUserId);
    expect(row.status).toBe("PENDING");
    expect(row.dueAt.toISOString()).toBe("2027-07-01T00:00:00.000Z");
    expect(row.completedAt).toBeNull();

    // A second verification would overwrite the record of who actually looked.
    expect((await deadlines.verify(lawyerContextA(), id)).status).toBe("ALREADY_VERIFIED");
  });

  // --- Terminal states ------------------------------------------------------

  it("a completed deadline refuses every further transition", async () => {
    const dossierId = await newDossier();
    const id = await record(dossierId, "2027-08-01T00:00:00.000Z");
    expect((await deadlines.complete(lawyerContextA(), id, {})).status).toBe("OK");

    expect((await deadlines.complete(lawyerContextA(), id, {})).status).toBe("ALREADY_SETTLED");
    expect(
      (await deadlines.cancel(lawyerContextA(), id, { reason: "بعد فوات الأوان" })).status,
    ).toBe("ALREADY_SETTLED");
    expect(
      (
        await deadlines.reschedule(lawyerContextA(), id, {
          dueAt: new Date("2027-09-01T00:00:00.000Z"),
          reason: "محاولة تأجيل",
        })
      ).status,
    ).toBe("ALREADY_SETTLED");
    expect((await deadlines.verify(lawyerContextA(), id)).status).toBe("ALREADY_SETTLED");
    expect((await deadlines.update(lawyerContextA(), id, { title: "تعديل" })).status).toBe(
      "ALREADY_SETTLED",
    );

    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: { status: true, dueAt: true, cancelReason: true, verifiedAt: true, title: true },
    });
    expect(row.status).toBe("COMPLETED");
    expect(row.dueAt.toISOString()).toBe("2027-08-01T00:00:00.000Z");
    expect(row.cancelReason).toBeNull();
    expect(row.verifiedAt).toBeNull();
    expect(row.title).toBe("أجل الاستئناف");
  });

  it("a cancelled deadline refuses every further transition", async () => {
    const dossierId = await newDossier();
    const id = await record(dossierId, "2027-08-02T00:00:00.000Z");
    expect((await deadlines.cancel(lawyerContextA(), id, { reason: "سحبت الدعوى" })).status).toBe(
      "OK",
    );

    expect((await deadlines.cancel(lawyerContextA(), id, { reason: "مرة أخرى" })).status).toBe(
      "ALREADY_SETTLED",
    );
    expect((await deadlines.complete(lawyerContextA(), id, {})).status).toBe("ALREADY_SETTLED");
    expect(
      (
        await deadlines.reschedule(lawyerContextA(), id, {
          dueAt: new Date("2027-09-02T00:00:00.000Z"),
          reason: "محاولة تأجيل",
        })
      ).status,
    ).toBe("ALREADY_SETTLED");

    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: { status: true, cancelReason: true, completedAt: true },
    });
    expect(row.status).toBe("CANCELLED");
    expect(row.cancelReason).toBe("سحبت الدعوى");
    expect(row.completedAt).toBeNull();
  });

  it("a member who cannot open the file cannot settle its deadlines", async () => {
    const dossierId = await newDossier();
    const id = await record(dossierId, "2027-08-03T00:00:00.000Z");
    const stranger = await newMember(cabinetA, "ASSIGNED_ONLY");

    expect((await deadlines.complete(stranger.context, id, {})).status).toBe("NOT_FOUND");
    expect((await deadlines.cancel(stranger.context, id, { reason: "لا يعنيني" })).status).toBe(
      "NOT_FOUND",
    );
    expect((await deadlines.verify(stranger.context, id)).status).toBe("NOT_FOUND");

    const row = await prisma.deadline.findUniqueOrThrow({
      where: { id },
      select: { status: true, verifiedAt: true },
    });
    expect(row.status).toBe("PENDING");
    expect(row.verifiedAt).toBeNull();
  });

  // --- Audit ----------------------------------------------------------------

  it("audits every write and keeps legal content out of the trail", async () => {
    const dossierId = await newDossier();
    const id = await record(dossierId, "2027-10-01T00:00:00.000Z", {
      title: "أجل استئناف سري للغاية",
      notes: "ملاحظة سرية جدا",
      isCritical: true,
    });
    await deadlines.update(lawyerContextA(), id, { notes: "ملاحظة أخرى سرية" });
    await deadlines.verify(lawyerContextA(), id);
    await deadlines.reschedule(lawyerContextA(), id, {
      dueAt: new Date("2027-10-15T00:00:00.000Z"),
      reason: "تأخر التبليغ",
    });
    await deadlines.complete(lawyerContextA(), id, {});

    const events = await prisma.auditEvent.findMany({
      where: { cabinetId: cabinetA },
      select: { action: true, severity: true, metadata: true },
    });
    const forDeadline = events.filter(
      (event) => (event.metadata as { deadlineId?: string } | null)?.deadlineId === id,
    );
    const actions = forDeadline.map((event) => event.action);

    expect(actions).toContain("deadline.created");
    expect(actions).toContain("deadline.updated");
    expect(actions).toContain("deadline.verified");
    expect(actions).toContain("deadline.rescheduled");
    expect(actions).toContain("deadline.completed");
    // A critical period is the one whose loss ends a client's case.
    expect(forDeadline.find((event) => event.action === "deadline.created")?.severity).toBe(
      "WARNING",
    );

    const serialised = JSON.stringify(forDeadline);
    expect(serialised).not.toContain("أجل استئناف سري للغاية");
    expect(serialised).not.toContain("ملاحظة سرية جدا");
    expect(serialised).not.toContain("ملاحظة أخرى سرية");
  });
});
