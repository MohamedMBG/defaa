import { randomUUID } from "node:crypto";

import type {
  AuthzSubject,
  DossierAccessMode,
  FunctionalPermission,
  HearingListQuery,
} from "@dossier-calm/contracts";
import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";
import { HearingService, type HearingContext } from "./hearing.service.js";

// الجلسات backend: tenant isolation, per-dossier access filtering that reaches
// the count as well as the rows, the terminal-state rules, and the atomicity of
// the post-hearing workflow. Every read/write flows through
// PrismaService.withTenant, so these exercise the real RLS boundary rather than
// application filtering alone. DB-gated like the sibling integration suites.

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("hearings", () => {
  const prisma = new PrismaService();
  const audit = new AuditService(prisma);
  const resolver = new DossierAccessResolver();
  const hearings = new HearingService(prisma, audit, resolver);

  const cabinetA = randomUUID();
  const cabinetB = randomUUID();
  const lawyerA = randomUUID();
  const lawyerB = randomUUID();
  /** Every user this suite creates, so afterAll can remove them all. */
  const users: string[] = [lawyerA, lawyerB];

  let lawyerMembershipA = "";
  let lawyerMembershipB = "";

  const hearingPermissions: FunctionalPermission[] = [
    "hearing.view",
    "hearing.manage",
    "hearing.record_result",
    "dossier.view",
  ];

  function subject(
    permissions: FunctionalPermission[],
    accessMode: DossierAccessMode = "ALL_NON_RESTRICTED",
  ): AuthzSubject {
    return { membershipStatus: "ACTIVE", accessMode, permissions: new Set(permissions) };
  }

  function lawyerContextA(accessMode: DossierAccessMode = "ALL_EXCEPT_DENIED"): HearingContext {
    return {
      cabinetId: cabinetA,
      actorUserId: lawyerA,
      actorMembershipId: lawyerMembershipA,
      actorSubject: subject(hearingPermissions, accessMode),
      requestId: "req-hearing",
    };
  }

  function lawyerContextB(): HearingContext {
    return {
      cabinetId: cabinetB,
      actorUserId: lawyerB,
      actorMembershipId: lawyerMembershipB,
      actorSubject: subject(hearingPermissions),
      requestId: "req-hearing",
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
  ): Promise<{ context: HearingContext; membershipId: string }> {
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
      data: {
        cabinetId,
        userId,
        status: "ACTIVE",
        rolePreset: "LEGAL_ASSISTANT",
        accessMode,
      },
      select: { id: true },
    });

    return {
      membershipId: membership.id,
      context: {
        cabinetId,
        actorUserId: userId,
        actorMembershipId: membership.id,
        actorSubject: subject(hearingPermissions, accessMode),
        requestId: "req-hearing",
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
        internalReference: `H/${(reference += 1)}/${randomUUID().slice(0, 6)}`,
        title: "ملف اختبار الجلسات",
        isRestricted: overrides.isRestricted ?? false,
      },
      select: { id: true },
    });
    return dossier.id;
  }

  const listQuery = (overrides: Partial<HearingListQuery> = {}): HearingListQuery => ({
    page: 1,
    pageSize: 100,
    ...overrides,
  });

  /** Schedules a fictional sitting on `dossierId` as the cabinet-A lawyer. */
  async function schedule(
    dossierId: string,
    scheduledAt: string,
    overrides: Record<string, unknown> = {},
    context = lawyerContextA(),
  ): Promise<string> {
    const outcome = await hearings.create(context, dossierId, {
      scheduledAt: new Date(scheduledAt),
      purpose: "PLEADING",
      ...overrides,
    } as never);
    if (outcome.status !== "OK") throw new Error(`schedule failed: ${outcome.status}`);
    return outcome.hearing.id;
  }

  /**
   * The real tenant transaction with one delegate method sabotaged. Used to
   * prove the record-result workflow leaves nothing behind when a later step of
   * it fails: the whole callback runs inside a single transaction, so a failure
   * anywhere must roll back the follow-up sitting and the hearing update too.
   */
  function prismaFailingOn(model: "dossier" | "hearing", method: string): PrismaService {
    return {
      withTenant: <T>(cabinetId: string, work: (tx: Prisma.TransactionClient) => Promise<T>) =>
        prisma.withTenant(cabinetId, (tx) =>
          work(
            new Proxy(tx, {
              get(target, property) {
                const value = Reflect.get(target, property);
                if (property !== model) return value;
                return new Proxy(value as object, {
                  get(delegate, call) {
                    if (call === method) {
                      return async () => {
                        throw new Error("simulated write failure");
                      };
                    }
                    return Reflect.get(delegate, call);
                  },
                });
              },
            }) as Prisma.TransactionClient,
          ),
        ),
    } as unknown as PrismaService;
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
    // The postponement self-link is ON DELETE RESTRICT, so it is cleared before
    // the rows go: a follow-up sitting can never disappear from under the
    // hearing that scheduled it.
    await prisma.hearing.updateMany({
      where: { cabinetId: { in: cabinetIds } },
      data: { nextHearingId: null },
    });
    await prisma.hearing.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
    await prisma.deadline.deleteMany({ where: { cabinetId: { in: cabinetIds } } });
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

  // --- Scheduling -----------------------------------------------------------

  it("schedules a hearing under the caller's cabinet, always SCHEDULED", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-09-01T09:00:00.000Z", {
      court: "المحكمة الابتدائية",
    });

    const row = await prisma.hearing.findUniqueOrThrow({
      where: { id },
      select: {
        cabinetId: true,
        dossierId: true,
        status: true,
        result: true,
        resultRecordedAt: true,
        nextHearingId: true,
        cancelledAt: true,
        version: true,
        createdBy: true,
      },
    });
    // The cabinet comes from the session, never a payload.
    expect(row.cabinetId).toBe(cabinetA);
    expect(row.dossierId).toBe(dossierId);
    expect(row.status).toBe("SCHEDULED");
    expect(row.result).toBeNull();
    expect(row.resultRecordedAt).toBeNull();
    expect(row.nextHearingId).toBeNull();
    expect(row.cancelledAt).toBeNull();
    expect(row.version).toBe(1);
    expect(row.createdBy).toBe(lawyerA);
  });

  it("refuses to schedule a sitting on a file the caller cannot open", async () => {
    const dossierId = await newDossier();
    const outsider = await newMember(cabinetA, "ASSIGNED_ONLY");

    const denied = await hearings.create(outsider.context, dossierId, {
      scheduledAt: new Date("2026-09-02T09:00:00.000Z"),
      purpose: "PLEADING",
    } as never);
    expect(denied.status).toBe("DOSSIER_NOT_FOUND");

    // The permission alone is not access: nothing was written.
    expect(await prisma.hearing.count({ where: { dossierId } })).toBe(0);
  });

  // --- Tenancy --------------------------------------------------------------

  it("a hearing in another cabinet is invisible, not forbidden", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-09-03T09:00:00.000Z");

    expect(await hearings.findById(lawyerContextB(), id)).toBeNull();

    const listed = await hearings.list(lawyerContextB(), listQuery());
    expect(listed.items.map((h) => h.id)).not.toContain(id);

    const updated = await hearings.update(lawyerContextB(), id, { notes: "اختطاف" });
    expect(updated.status).toBe("NOT_FOUND");

    const recorded = await hearings.recordResult(lawyerContextB(), id, {
      status: "HELD",
      result: "اختطاف",
    } as never);
    expect(recorded.status).toBe("NOT_FOUND");

    const row = await prisma.hearing.findUniqueOrThrow({
      where: { id },
      select: { notes: true, status: true, result: true },
    });
    expect(row.notes).toBeNull();
    expect(row.status).toBe("SCHEDULED");
    expect(row.result).toBeNull();
  });

  it("a cabinet cannot schedule a sitting in another cabinet's file", async () => {
    const inA = await newDossier();
    const outcome = await hearings.create(lawyerContextB(), inA, {
      scheduledAt: new Date("2026-09-04T09:00:00.000Z"),
      purpose: "PLEADING",
    } as never);

    expect(outcome.status).toBe("DOSSIER_NOT_FOUND");
    expect(await prisma.hearing.count({ where: { dossierId: inA } })).toBe(0);
  });

  // --- Per-dossier access ---------------------------------------------------

  it("an explicit DENY hides a file's hearings from the list AND from the total", async () => {
    const open = await newDossier();
    const denied = await newDossier();
    await schedule(open, "2026-09-05T09:00:00.000Z");
    const hidden = await schedule(denied, "2026-09-06T09:00:00.000Z");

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

    const listed = await hearings.list(member.context, listQuery({ dossierId: denied }));
    expect(listed.items).toEqual([]);
    // A count that includes an unreachable file is itself a disclosure.
    expect(listed.total).toBe(0);

    // The file they may open is unaffected, so the empty result above is the
    // deny rule at work and not a broken query.
    const visible = await hearings.list(member.context, listQuery({ dossierId: open }));
    expect(visible.total).toBe(1);

    expect(await hearings.findById(member.context, hidden)).toBeNull();
    expect((await hearings.listForDossier(member.context, denied, listQuery())).status).toBe(
      "DOSSIER_NOT_FOUND",
    );
  });

  it("a restricted file's hearings need an explicit ALLOW", async () => {
    const confidential = await newDossier(cabinetA, { isRestricted: true });
    // The lawyer needs their own ALLOW to work on a confidential file at all.
    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        membershipId: lawyerMembershipA,
        dossierId: confidential,
        effect: "ALLOW",
        reason: "owns this matter",
      },
    });
    const id = await schedule(confidential, "2026-09-07T09:00:00.000Z");

    const member = await newMember(cabinetA, "ALL_EXCEPT_DENIED");
    expect(await hearings.findById(member.context, id)).toBeNull();
    const listed = await hearings.list(member.context, listQuery({ dossierId: confidential }));
    expect(listed.total).toBe(0);

    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        membershipId: member.membershipId,
        dossierId: confidential,
        effect: "ALLOW",
        reason: "brought onto this matter",
      },
    });
    expect(await hearings.findById(member.context, id)).not.toBeNull();
    expect(
      (await hearings.list(member.context, listQuery({ dossierId: confidential }))).total,
    ).toBe(1);
  });

  it("ASSIGNED_ONLY sees the hearings of assigned files and no others", async () => {
    const assigned = await newDossier();
    const other = await newDossier();
    const onAssigned = await schedule(assigned, "2026-09-08T09:00:00.000Z");
    const onOther = await schedule(other, "2026-09-09T09:00:00.000Z");

    const member = await newMember(cabinetA, "ASSIGNED_ONLY");
    await prisma.dossierAssignment.create({
      data: { cabinetId: cabinetA, dossierId: assigned, membershipId: member.membershipId },
    });

    const listed = await hearings.list(member.context, listQuery());
    const ids = listed.items.map((h) => h.id);
    expect(ids).toContain(onAssigned);
    expect(ids).not.toContain(onOther);
    expect(listed.total).toBe(listed.items.length);
    expect(await hearings.findById(member.context, onOther)).toBeNull();
  });

  it("an explicit DENY still wins over an assignment", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-09-10T09:00:00.000Z");

    const member = await newMember(cabinetA, "ASSIGNED_ONLY");
    await prisma.dossierAssignment.create({
      data: { cabinetId: cabinetA, dossierId, membershipId: member.membershipId },
    });
    await prisma.dossierAccessRule.create({
      data: {
        cabinetId: cabinetA,
        membershipId: member.membershipId,
        dossierId,
        effect: "DENY",
        reason: "removed from this matter",
      },
    });

    expect(await hearings.findById(member.context, id)).toBeNull();
    expect((await hearings.list(member.context, listQuery())).total).toBe(0);
  });

  it("paginates honestly under access filtering", async () => {
    const assigned = await newDossier();
    const hidden = await newDossier();
    await schedule(assigned, "2026-10-01T09:00:00.000Z");
    await schedule(assigned, "2026-10-02T09:00:00.000Z");
    await schedule(assigned, "2026-10-03T09:00:00.000Z");
    await schedule(hidden, "2026-10-04T09:00:00.000Z");

    const member = await newMember(cabinetA, "ASSIGNED_ONLY");
    await prisma.dossierAssignment.create({
      data: { cabinetId: cabinetA, dossierId: assigned, membershipId: member.membershipId },
    });

    const first = await hearings.list(member.context, listQuery({ page: 1, pageSize: 2 }));
    expect(first.items).toHaveLength(2);
    // Three visible sittings, and the fourth is on a file this member cannot
    // open — so it is absent from the page and from the count.
    expect(first.total).toBe(3);

    const second = await hearings.list(member.context, listQuery({ page: 2, pageSize: 2 }));
    expect(second.items).toHaveLength(1);
    expect(second.total).toBe(3);
    expect(first.items.map((h) => h.id)).not.toContain(second.items[0]?.id);
  });

  it("the file's hearings tab reports an unreachable file as missing", async () => {
    const dossierId = await newDossier();
    await schedule(dossierId, "2026-09-11T09:00:00.000Z");

    const stranger = await newMember(cabinetA, "ASSIGNED_ONLY");
    expect((await hearings.listForDossier(stranger.context, dossierId, listQuery())).status).toBe(
      "DOSSIER_NOT_FOUND",
    );
    expect((await hearings.listForDossier(lawyerContextB(), dossierId, listQuery())).status).toBe(
      "DOSSIER_NOT_FOUND",
    );

    const own = await hearings.listForDossier(lawyerContextA(), dossierId, listQuery());
    expect(own.status).toBe("OK");
    if (own.status === "OK") expect(own.page.total).toBe(1);
  });

  // --- Calendar window ------------------------------------------------------

  it("from is inclusive and to is exclusive", async () => {
    const dossierId = await newDossier();
    const before = await schedule(dossierId, "2026-11-01T08:00:00.000Z");
    const onFrom = await schedule(dossierId, "2026-11-02T00:00:00.000Z");
    const inside = await schedule(dossierId, "2026-11-02T15:00:00.000Z");
    const onTo = await schedule(dossierId, "2026-11-03T00:00:00.000Z");

    const window = await hearings.list(
      lawyerContextA(),
      listQuery({
        dossierId,
        from: new Date("2026-11-02T00:00:00.000Z"),
        to: new Date("2026-11-03T00:00:00.000Z"),
      }),
    );
    const ids = window.items.map((h) => h.id);

    expect(ids).toEqual([onFrom, inside]);
    expect(window.total).toBe(2);
    expect(ids).not.toContain(before);
    expect(ids).not.toContain(onTo);
  });

  it("filters by status", async () => {
    const dossierId = await newDossier();
    const scheduled = await schedule(dossierId, "2026-11-10T09:00:00.000Z");
    const held = await schedule(dossierId, "2026-11-11T09:00:00.000Z");
    await hearings.recordResult(lawyerContextA(), held, {
      status: "HELD",
      result: "تمت المرافعة",
    } as never);

    const onlyScheduled = await hearings.list(
      lawyerContextA(),
      listQuery({ dossierId, status: "SCHEDULED" }),
    );
    expect(onlyScheduled.items.map((h) => h.id)).toEqual([scheduled]);
    expect(onlyScheduled.total).toBe(1);
  });

  // --- Update ---------------------------------------------------------------

  it("updates details, bumps the version, and never touches the outcome", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-09-20T09:00:00.000Z");

    const updated = await hearings.update(lawyerContextA(), id, {
      scheduledAt: new Date("2026-09-21T10:30:00.000Z"),
      courtroom: "القاعة 3",
      notes: "طلب أجل من الطرف الآخر",
    });
    expect(updated.status).toBe("OK");

    const row = await prisma.hearing.findUniqueOrThrow({
      where: { id },
      select: {
        scheduledAt: true,
        courtroom: true,
        status: true,
        result: true,
        resultRecordedAt: true,
        nextHearingId: true,
        cancelledAt: true,
        cancelReason: true,
        version: true,
        updatedBy: true,
      },
    });
    expect(row.scheduledAt.toISOString()).toBe("2026-09-21T10:30:00.000Z");
    expect(row.courtroom).toBe("القاعة 3");
    expect(row.version).toBe(2);
    expect(row.updatedBy).toBe(lawyerA);
    // The outcome has one writer, and it is not this one.
    expect(row.status).toBe("SCHEDULED");
    expect(row.result).toBeNull();
    expect(row.resultRecordedAt).toBeNull();
    expect(row.nextHearingId).toBeNull();
    expect(row.cancelledAt).toBeNull();
    expect(row.cancelReason).toBeNull();
  });

  it("refuses to edit a sitting that already has an outcome", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-09-22T09:00:00.000Z");
    await hearings.recordResult(lawyerContextA(), id, {
      status: "HELD",
      result: "حجزت القضية للمداولة",
    } as never);

    const updated = await hearings.update(lawyerContextA(), id, { notes: "تصحيح" });
    expect(updated.status).toBe("ALREADY_SETTLED");

    const row = await prisma.hearing.findUniqueOrThrow({
      where: { id },
      select: { notes: true },
    });
    expect(row.notes).toBeNull();
  });

  it("refuses a free-text purpose label beside a named purpose, and clears a stale one", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-09-23T09:00:00.000Z", {
      purpose: "OTHER",
      purposeLabel: "جلسة صلح",
    });

    const contradiction = await hearings.update(lawyerContextA(), id, {
      purpose: "PLEADING",
      purposeLabel: "جلسة صلح",
    });
    expect(contradiction.status).toBe("PURPOSE_LABEL_NOT_ALLOWED");

    // Moving to a named purpose drops the label that no longer has a meaning,
    // which is also what the database CHECK constraint demands.
    const moved = await hearings.update(lawyerContextA(), id, { purpose: "PLEADING" });
    expect(moved.status).toBe("OK");
    const row = await prisma.hearing.findUniqueOrThrow({
      where: { id },
      select: { purpose: true, purposeLabel: true },
    });
    expect(row.purpose).toBe("PLEADING");
    expect(row.purposeLabel).toBeNull();
  });

  // --- The post-hearing workflow --------------------------------------------

  it("records the result, schedules the follow-up, links it, and updates the next action atomically", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-09-25T09:00:00.000Z", {
      purpose: "PLEADING",
      court: "محكمة الاستئناف",
      chamber: "الغرفة المدنية",
    });

    const outcome = await hearings.recordResult(lawyerContextA(), id, {
      status: "POSTPONED",
      result: "أجلت القضية بطلب من دفاع المدعى عليه",
      nextHearingAt: new Date("2026-10-16T09:00:00.000Z"),
      nextActionText: "إعداد المذكرة الجوابية",
      nextActionAt: new Date("2026-10-10T00:00:00.000Z"),
    } as never);

    expect(outcome.status).toBe("OK");
    if (outcome.status !== "OK") return;
    expect(outcome.followUpHearing).not.toBeNull();

    const settled = await prisma.hearing.findUniqueOrThrow({
      where: { id },
      select: {
        status: true,
        result: true,
        resultRecordedAt: true,
        resultRecordedBy: true,
        nextHearingId: true,
        version: true,
      },
    });
    expect(settled.status).toBe("POSTPONED");
    expect(settled.result).toBe("أجلت القضية بطلب من دفاع المدعى عليه");
    expect(settled.resultRecordedAt).not.toBeNull();
    expect(settled.resultRecordedBy).toBe(lawyerA);
    expect(settled.nextHearingId).toBe(outcome.followUpHearing?.id);
    expect(settled.version).toBe(2);

    const followUp = await prisma.hearing.findUniqueOrThrow({
      where: { id: outcome.followUpHearing!.id },
      select: {
        dossierId: true,
        scheduledAt: true,
        status: true,
        purpose: true,
        court: true,
        chamber: true,
        notes: true,
        result: true,
      },
    });
    expect(followUp.dossierId).toBe(dossierId);
    expect(followUp.scheduledAt.toISOString()).toBe("2026-10-16T09:00:00.000Z");
    expect(followUp.status).toBe("SCHEDULED");
    // تأجيل: the same sitting on another date, before the same court.
    expect(followUp.purpose).toBe("PLEADING");
    expect(followUp.court).toBe("محكمة الاستئناف");
    expect(followUp.chamber).toBe("الغرفة المدنية");
    // The narrative of the sitting just held is never copied onto the next one.
    expect(followUp.notes).toBeNull();
    expect(followUp.result).toBeNull();

    const dossier = await prisma.dossier.findUniqueOrThrow({
      where: { id: dossierId },
      select: { nextActionText: true, nextActionAt: true },
    });
    expect(dossier.nextActionText).toBe("إعداد المذكرة الجوابية");
    expect(dossier.nextActionAt?.toISOString()).toBe("2026-10-10T00:00:00.000Z");
  });

  it("a deliberation schedules the judgment sitting", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-09-26T09:00:00.000Z", { purpose: "PLEADING" });

    const outcome = await hearings.recordResult(lawyerContextA(), id, {
      status: "ADJOURNED_FOR_DELIBERATION",
      result: "حجزت القضية للمداولة",
      nextHearingAt: new Date("2026-10-20T09:00:00.000Z"),
    } as never);

    expect(outcome.status).toBe("OK");
    if (outcome.status !== "OK") return;
    expect(outcome.followUpHearing?.purpose).toBe("JUDGMENT");
  });

  it("leaves nothing behind when a step of the workflow fails", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-09-27T09:00:00.000Z");
    const before = await prisma.hearing.count({ where: { dossierId } });

    // The dossier write is the LAST step, so by the time it fails the follow-up
    // sitting and the hearing update have already been written inside the same
    // transaction. Either all of it survives or none of it does.
    const sabotaged = new HearingService(prismaFailingOn("dossier", "update"), audit, resolver);
    await expect(
      sabotaged.recordResult(lawyerContextA(), id, {
        status: "POSTPONED",
        result: "أجلت القضية",
        nextHearingAt: new Date("2026-10-27T09:00:00.000Z"),
        nextActionText: "إعداد المذكرة",
      } as never),
    ).rejects.toThrow();

    expect(await prisma.hearing.count({ where: { dossierId } })).toBe(before);
    const row = await prisma.hearing.findUniqueOrThrow({
      where: { id },
      select: { status: true, result: true, resultRecordedAt: true, nextHearingId: true },
    });
    expect(row.status).toBe("SCHEDULED");
    expect(row.result).toBeNull();
    expect(row.resultRecordedAt).toBeNull();
    expect(row.nextHearingId).toBeNull();

    const dossier = await prisma.dossier.findUniqueOrThrow({
      where: { id: dossierId },
      select: { nextActionText: true },
    });
    expect(dossier.nextActionText).toBeNull();
  });

  it("refuses a second outcome on a settled sitting", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-09-28T09:00:00.000Z");

    const first = await hearings.recordResult(lawyerContextA(), id, {
      status: "HELD",
      result: "تمت المرافعة",
    } as never);
    expect(first.status).toBe("OK");

    const second = await hearings.recordResult(lawyerContextA(), id, {
      status: "POSTPONED",
      result: "نتيجة أخرى",
    } as never);
    expect(second.status).toBe("ALREADY_SETTLED");

    const row = await prisma.hearing.findUniqueOrThrow({
      where: { id },
      select: { status: true, result: true },
    });
    expect(row.status).toBe("HELD");
    expect(row.result).toBe("تمت المرافعة");
  });

  it("cancelling a sitting stamps the time and the reason", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-09-29T09:00:00.000Z");

    const outcome = await hearings.recordResult(lawyerContextA(), id, {
      status: "CANCELLED",
      result: "ألغيت الجلسة بقرار من المحكمة",
      cancelReason: "قرار المحكمة",
    } as never);
    expect(outcome.status).toBe("OK");

    const row = await prisma.hearing.findUniqueOrThrow({
      where: { id },
      select: {
        status: true,
        cancelledAt: true,
        cancelledBy: true,
        cancelReason: true,
        nextHearingId: true,
      },
    });
    // Cancellation is the hearing's only removal: the row survives with its
    // reason attached.
    expect(row.status).toBe("CANCELLED");
    expect(row.cancelledAt).not.toBeNull();
    expect(row.cancelledBy).toBe(lawyerA);
    expect(row.cancelReason).toBe("قرار المحكمة");
    expect(row.nextHearingId).toBeNull();
  });

  it("recording a result on a file the caller cannot open is reported as missing", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-09-30T09:00:00.000Z");

    const stranger = await newMember(cabinetA, "ASSIGNED_ONLY");
    const outcome = await hearings.recordResult(stranger.context, id, {
      status: "HELD",
      result: "نتيجة مزورة",
    } as never);
    expect(outcome.status).toBe("NOT_FOUND");

    const row = await prisma.hearing.findUniqueOrThrow({
      where: { id },
      select: { status: true, result: true },
    });
    expect(row.status).toBe("SCHEDULED");
    expect(row.result).toBeNull();
  });

  // --- Audit ----------------------------------------------------------------

  it("audits every write with ids only", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-12-01T09:00:00.000Z", {
      notes: "ملاحظة سرية جدا",
    });
    await hearings.update(lawyerContextA(), id, { courtroom: "القاعة 7" });
    await hearings.recordResult(lawyerContextA(), id, {
      status: "POSTPONED",
      result: "سرد قانوني لا يجب أن يظهر في السجل",
      nextHearingAt: new Date("2026-12-20T09:00:00.000Z"),
    } as never);

    const events = await prisma.auditEvent.findMany({
      where: { cabinetId: cabinetA },
      select: { action: true, severity: true, metadata: true },
    });
    const forDossier = events.filter(
      (event) => (event.metadata as { dossierId?: string } | null)?.dossierId === dossierId,
    );
    const actions = forDossier.map((event) => event.action);

    expect(actions).toContain("hearing.created");
    expect(actions).toContain("hearing.updated");
    expect(actions).toContain("hearing.result_recorded");
    // The follow-up sitting is a created hearing in its own right.
    expect(actions.filter((action) => action === "hearing.created")).toHaveLength(2);

    const serialised = JSON.stringify(forDossier);
    expect(serialised).not.toContain("ملاحظة سرية جدا");
    expect(serialised).not.toContain("سرد قانوني لا يجب أن يظهر في السجل");
    expect(serialised).not.toContain("القاعة 7");
  });

  it("a cancelled sitting is audited at WARNING severity", async () => {
    const dossierId = await newDossier();
    const id = await schedule(dossierId, "2026-12-05T09:00:00.000Z");
    await hearings.recordResult(lawyerContextA(), id, {
      status: "CANCELLED",
      result: "ألغيت",
      cancelReason: "سحب المقال",
    } as never);

    const events = await prisma.auditEvent.findMany({
      where: { cabinetId: cabinetA, action: "hearing.cancelled" },
      select: { severity: true, metadata: true },
    });
    const forHearing = events.filter(
      (event) => (event.metadata as { hearingId?: string } | null)?.hearingId === id,
    );
    expect(forHearing).toHaveLength(1);
    expect(forHearing[0]?.severity).toBe("WARNING");
    // The reason is stored on the hearing, not copied into the trail.
    expect(JSON.stringify(forHearing)).not.toContain("سحب المقال");
  });
});
