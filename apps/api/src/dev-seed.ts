import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

import {
  CABINET_DEFAULT_TIME_ZONE,
  normalizePartyName,
  ROLE_PRESET_PERMISSIONS,
} from "@defaa/contracts";
import { PrismaClient } from "@prisma/client";

/**
 * Development bootstrap — creates the one cabinet, owner membership, and grants
 * a fresh local database needs to be usable by hand.
 *
 * WHY THIS EXISTS
 *
 * Nothing in the application creates a cabinet. There is no registration
 * endpoint and there must not be one: this is internal law-firm software and
 * nobody outside a cabinet ever signs up (AGENTS.md §1.1). A firm is onboarded
 * out of band. That leaves a fresh developer machine with an empty database and
 * no way in, which this script fixes for development only.
 *
 * WHAT IT DOES NOT DO
 *
 * It does not weaken RLS, invent a second authentication path, or grant anything
 * the ordinary permission model cannot express. It writes exactly the rows an
 * administrator would have written, using the same `ROLE_PRESET_PERMISSIONS`
 * table the invitation flow seeds real grants from.
 *
 * LOGGING IN AFTERWARDS
 *
 * A session is still established only through OIDC, and only the identity
 * provider knows a real user's `sub`. The seed therefore offers two paths:
 *
 *   Default — a placeholder owner is written for database work, and a PENDING
 *   OWNER invitation is left for `DEV_SEED_OWNER_EMAIL`. Register that address in
 *   local Keycloak; the first login consumes the invitation through the ordinary
 *   accept-on-login path (`InvitationService.acceptForLogin`) and that account
 *   becomes an owner of the dev cabinet. No invitation is consumed, and no
 *   session exists, until a real OIDC login happens.
 *
 *   DEV_SEED_OIDC_SUBJECT — if you already know your Keycloak user's `sub`, set
 *   it and the seeded owner is written with that subject directly, so the first
 *   login lands on an ACTIVE membership with no invitation involved.
 *
 * SAMPLE WORK (OPT-IN)
 *
 * With DEV_SEED_SAMPLE_WORK=true it also writes a few fictional clients and
 * their dossiers, hearings, deadlines, and tasks, so the calendar, the
 * dashboard's "what needs attention today", and the file workspace have
 * something to render. The set deliberately covers an overdue deadline, one due
 * today, a critical deadline that a second member verified, and a postponed
 * hearing linked to the sitting it was moved to.
 *
 * DEV_SEED_SAMPLE_WORK_FOR_EMAIL=<email> writes the same fictional work into
 * that existing user's sole active owner cabinet. Its row ids are derived from
 * the cabinet id, so tenants never share sample ids.
 *
 * A dossier is never written on its own: each one gets the party it concerns,
 * the client relationship registering that party, and the `isFirmClient` case
 * link, exactly as `DossierService.create` writes them. A file with no client
 * is not a state the application can produce, so the seed must not produce one
 * either — the dashboard would otherwise list files no screen could name a
 * client for.
 *
 * It is OFF by default: a seeded database carries the cabinet, owner, grants,
 * and invitation only, and every screen shows its real empty state. Running
 * without the flag also deletes the fixed-id sample rows an earlier run wrote.
 *
 * Every name, reference, court, and amount below is INVENTED. No real client,
 * matter, or court record appears here, and none ever may (AGENTS.md §6).
 *
 * Run with: pnpm db:seed   (see docs/runbooks/local-development.md)
 */

// Fixed ids so re-running updates the same rows instead of multiplying cabinets.
export const DEV_CABINET_ID = "0f9f9f00-0000-4000-8000-000000000001";
export const DEV_OWNER_USER_ID = "0f9f9f00-0000-4000-8000-000000000002";

/** Fixed ids for the default development cabinet, for the same reason. */
const DEV_DOSSIER_IDS = {
  lease: "0f9f9f00-0000-4000-8000-000000000101",
  labor: "0f9f9f00-0000-4000-8000-000000000102",
  appeal: "0f9f9f00-0000-4000-8000-000000000103",
} as const;

/**
 * The parties the sample dossiers belong to. A file always has a client
 * (`DossierService.create` refuses `CLIENT_NOT_FOUND` before it writes a
 * dossier row), so the seed must write the identity first — one `Party` per
 * client, the `Client` relationship registering that party, and a `CaseParty`
 * carrying `isFirmClient` on each dossier. Seeding dossiers without them left
 * files no screen could name the client of, which the application itself cannot
 * produce.
 */
const DEV_PARTY_IDS = {
  lease: "0f9f9f00-0000-4000-8000-000000000501",
  labor: "0f9f9f00-0000-4000-8000-000000000502",
  appeal: "0f9f9f00-0000-4000-8000-000000000503",
} as const;

const DEV_CLIENT_IDS = {
  lease: "0f9f9f00-0000-4000-8000-000000000601",
  labor: "0f9f9f00-0000-4000-8000-000000000602",
  appeal: "0f9f9f00-0000-4000-8000-000000000603",
} as const;

const DEV_CASE_PARTY_IDS = {
  lease: "0f9f9f00-0000-4000-8000-000000000701",
  labor: "0f9f9f00-0000-4000-8000-000000000702",
  appeal: "0f9f9f00-0000-4000-8000-000000000703",
} as const;

const DEV_HEARING_IDS = {
  today: "0f9f9f00-0000-4000-8000-000000000201",
  upcoming: "0f9f9f00-0000-4000-8000-000000000202",
  postponed: "0f9f9f00-0000-4000-8000-000000000203",
  resumed: "0f9f9f00-0000-4000-8000-000000000204",
} as const;

const DEV_DEADLINE_IDS = {
  overdue: "0f9f9f00-0000-4000-8000-000000000301",
  dueToday: "0f9f9f00-0000-4000-8000-000000000302",
  critical: "0f9f9f00-0000-4000-8000-000000000303",
  completed: "0f9f9f00-0000-4000-8000-000000000304",
} as const;

const DEV_TASK_IDS = {
  overdue: "0f9f9f00-0000-4000-8000-000000000401",
  dueToday: "0f9f9f00-0000-4000-8000-000000000402",
  upcoming: "0f9f9f00-0000-4000-8000-000000000403",
  completed: "0f9f9f00-0000-4000-8000-000000000404",
} as const;

const DEFAULT_SAMPLE_IDS = {
  dossiers: DEV_DOSSIER_IDS,
  parties: DEV_PARTY_IDS,
  clients: DEV_CLIENT_IDS,
  caseParties: DEV_CASE_PARTY_IDS,
  hearings: DEV_HEARING_IDS,
  deadlines: DEV_DEADLINE_IDS,
  tasks: DEV_TASK_IDS,
} as const;

type SampleIds = typeof DEFAULT_SAMPLE_IDS;

function uuidForSample(cabinetId: string, sampleId: string): string {
  const hex = createHash("sha256").update(`${cabinetId}:${sampleId}`).digest("hex").slice(0, 32);
  const variant = ((Number.parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20)}`;
}

function sampleIdsForCabinet(cabinetId: string): SampleIds {
  function namespace<T extends Record<string, string>>(ids: T): T {
    return Object.fromEntries(
      Object.entries(ids).map(([key, id]) => [key, uuidForSample(cabinetId, id)]),
    ) as T;
  }

  return {
    dossiers: namespace(DEV_DOSSIER_IDS),
    parties: namespace(DEV_PARTY_IDS),
    clients: namespace(DEV_CLIENT_IDS),
    caseParties: namespace(DEV_CASE_PARTY_IDS),
    hearings: namespace(DEV_HEARING_IDS),
    deadlines: namespace(DEV_DEADLINE_IDS),
    tasks: namespace(DEV_TASK_IDS),
  };
}

/** Fictional throughout. `.invalid` can never resolve to a real mailbox. */
const DEV_CABINET_NAME = "مكتب الفجر للمحاماة — بيئة التطوير";
const DEV_OWNER_DISPLAY_NAME = "مالك بيئة التطوير";
const PLACEHOLDER_OWNER_EMAIL = "dev-owner@seed.invalid";
export const DEFAULT_INVITE_EMAIL = "dev-lawyer@example.invalid";

const DAY_MS = 24 * 60 * 60 * 1000;

/** `days` from `now`, pinned to a fixed UTC hour so runs stay comparable. */
function daysFrom(now: Date, days: number, utcHour = 8): Date {
  const shifted = new Date(now.getTime() + days * DAY_MS);
  shifted.setUTCHours(utcHour, 0, 0, 0);
  return shifted;
}

/**
 * An instant on TODAY's calendar date **in the cabinet's timezone**, so a "due
 * today" sample really is due today for the firm rather than for whichever zone
 * the developer's machine happens to be in. Any UTC hour up to 22:xx lands on
 * the same Casablanca date at either of Morocco's offsets.
 */
function cabinetToday(now: Date, utcHour: number, utcMinute = 0): Date {
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", {
    timeZone: CABINET_DEFAULT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(now)
    .split("-")
    .map(Number);

  return new Date(Date.UTC(year!, month! - 1, day!, utcHour, utcMinute));
}

export interface DevSeedOptions {
  /** Address to leave a PENDING OWNER invitation for. */
  inviteEmail?: string;
  /** A known IdP subject; when given, the owner is bound to it directly. */
  oidcSubject?: string;
  /**
   * Write the fictional sample dossiers, hearings, deadlines, and tasks.
   * Defaults to false: a seeded database carries the cabinet, owner, grants, and
   * invitation only, so the screens render their real empty states. When false
   * the sample rows a previous run wrote are removed, keeping the script
   * idempotent in both directions.
   */
  sampleWork?: boolean;
}

export interface DevSeedResult {
  cabinetId: string;
  membershipId: string;
  permissionCount: number;
  /** Grants actually inserted by this run — 0 on a re-run. */
  newGrants: number;
  /** The address a pending invitation waits for, or null in subject mode. */
  invitationEmail: string | null;
  /** Fictional sample work written by this run; 0 unless `sampleWork`. */
  clientCount: number;
  dossierCount: number;
  hearingCount: number;
  deadlineCount: number;
  taskCount: number;
}

export type DemoWorkSeedResult = Pick<
  DevSeedResult,
  | "cabinetId"
  | "membershipId"
  | "clientCount"
  | "dossierCount"
  | "hearingCount"
  | "deadlineCount"
  | "taskCount"
>;

/**
 * Idempotent by construction: every write is an upsert on a fixed id or on the
 * table's natural unique key, and grants are inserted with `skipDuplicates`.
 * Running it twice produces the same database and revokes nothing.
 */
export async function seedDevelopment(
  prisma: PrismaClient,
  options: DevSeedOptions = {},
): Promise<DevSeedResult> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("dev-seed refuses to run with NODE_ENV=production.");
  }

  const inviteEmail = (options.inviteEmail ?? DEFAULT_INVITE_EMAIL).trim().toLowerCase();
  const oidcSubject = options.oidcSubject?.trim() || undefined;
  // With a known subject the seeded owner IS the person who will log in, so they
  // carry the real address. Otherwise the owner row is a placeholder and the
  // real address belongs to the invitation — User.email is globally unique, and
  // giving both rows the same address would collide on first login.
  const ownerEmail = oidcSubject ? inviteEmail : PLACEHOLDER_OWNER_EMAIL;

  const cabinet = await prisma.cabinet.upsert({
    where: { id: DEV_CABINET_ID },
    create: { id: DEV_CABINET_ID, name: DEV_CABINET_NAME },
    update: { name: DEV_CABINET_NAME },
    select: { id: true },
  });

  const user = await prisma.user.upsert({
    where: { id: DEV_OWNER_USER_ID },
    create: {
      id: DEV_OWNER_USER_ID,
      oidcSubject: oidcSubject ?? `dev-seed:${DEV_OWNER_USER_ID}`,
      email: ownerEmail,
      displayName: DEV_OWNER_DISPLAY_NAME,
    },
    update: {
      ...(oidcSubject ? { oidcSubject } : {}),
      email: ownerEmail,
    },
    select: { id: true },
  });

  const membership = await prisma.membership.upsert({
    where: { cabinetId_userId: { cabinetId: cabinet.id, userId: user.id } },
    create: {
      cabinetId: cabinet.id,
      userId: user.id,
      status: "ACTIVE",
      rolePreset: "OWNER",
      accessMode: "ALL_NON_RESTRICTED",
      activatedAt: new Date(),
    },
    update: { status: "ACTIVE", rolePreset: "OWNER", accessMode: "ALL_NON_RESTRICTED" },
    select: { id: true },
  });

  // Explicit grants, exactly as the invitation flow seeds them. Presence is the
  // grant, so re-running only fills gaps and never revokes.
  const permissions = ROLE_PRESET_PERMISSIONS.OWNER;
  const grants = await prisma.permissionGrant.createMany({
    data: permissions.map((permission) => ({
      cabinetId: cabinet.id,
      membershipId: membership.id,
      permission,
    })),
    skipDuplicates: true,
  });

  let invitationEmail: string | null = null;
  if (!oidcSubject) {
    const pending = await prisma.invitation.upsert({
      where: { cabinetId_email: { cabinetId: cabinet.id, email: inviteEmail } },
      create: {
        cabinetId: cabinet.id,
        email: inviteEmail,
        rolePreset: "OWNER",
        accessMode: "ALL_NON_RESTRICTED",
        permissions: [...permissions],
        invitedByUserId: user.id,
      },
      // Re-running re-opens an invitation a previous login accepted, which is
      // what a developer resetting their IdP user actually wants.
      update: { status: "PENDING", acceptedAt: null, permissions: [...permissions] },
      select: { email: true },
    });
    invitationEmail = pending.email;
  }

  const work = options.sampleWork
    ? await seedSampleWork(prisma, cabinet.id, membership.id, user.id)
    : await removeSampleWork(prisma);

  return {
    cabinetId: cabinet.id,
    membershipId: membership.id,
    permissionCount: permissions.length,
    newGrants: grants.count,
    invitationEmail,
    ...work,
  };
}

/** Seeds fictional demo work into the one active owner cabinet for an email. */
export async function seedDemoWorkForOwnerEmail(
  prisma: PrismaClient,
  email: string,
): Promise<DemoWorkSeedResult> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("dev-seed refuses to run with NODE_ENV=production.");
  }

  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: { id: true },
  });
  if (!user) throw new Error("Demo seed owner account was not found.");

  const memberships = await prisma.membership.findMany({
    where: { userId: user.id, status: "ACTIVE", rolePreset: "OWNER" },
    select: { id: true, cabinetId: true },
  });
  if (memberships.length !== 1) {
    throw new Error("Demo seed requires exactly one active owner cabinet for the account.");
  }

  const membership = memberships[0]!;
  return {
    cabinetId: membership.cabinetId,
    membershipId: membership.id,
    ...(await seedSampleWork(
      prisma,
      membership.cabinetId,
      membership.id,
      user.id,
      sampleIdsForCabinet(membership.cabinetId),
    )),
  };
}

/**
 * Fictional dossiers with their hearings, deadlines, and tasks.
 *
 * Dates are relative to the run, so "متأخر" and "مستحق اليوم" stay true whenever
 * a developer resets their database — a fixed date would quietly turn into a
 * pile of very old work and stop exercising the screens it exists for.
 *
 * Idempotent like the rest of the seed: every write is an upsert on a fixed id,
 * so re-running refreshes the dates and duplicates nothing. The follow-up
 * hearing is written before the postponed one that points at it, because
 * `hearings.next_hearing_id` is a real foreign key.
 */
async function seedSampleWork(
  prisma: PrismaClient,
  cabinetId: string,
  membershipId: string,
  actorUserId: string,
  ids: SampleIds = DEFAULT_SAMPLE_IDS,
): Promise<{
  clientCount: number;
  dossierCount: number;
  hearingCount: number;
  deadlineCount: number;
  taskCount: number;
}> {
  const {
    dossiers: DEV_DOSSIER_IDS,
    parties: DEV_PARTY_IDS,
    clients: DEV_CLIENT_IDS,
    caseParties: DEV_CASE_PARTY_IDS,
    hearings: DEV_HEARING_IDS,
    deadlines: DEV_DEADLINE_IDS,
    tasks: DEV_TASK_IDS,
  } = ids;
  const now = new Date();

  // Identity first. A dossier without a client is not a state the application
  // can reach, so the seed must not create one either: each sample file gets
  // the party it represents, the client relationship registering that party,
  // and the `isFirmClient` link written below.
  const parties = [
    {
      id: DEV_PARTY_IDS.lease,
      type: "COMPANY",
      displayName: "شركة الأمل للتجارة",
      registrationNumber: "RC 118342",
      iceNumber: "001789456000021",
      legalRepresentative: "خديجة العلوي",
      phone: "+212522000101",
      email: "contact@amal.invalid",
      city: "الدار البيضاء",
    },
    {
      id: DEV_PARTY_IDS.labor,
      type: "PERSON",
      displayName: "المصطفى بنعلي",
      nationalId: "AB123456",
      phone: "+212661000102",
      email: "m.benali@example.invalid",
      city: "الرباط",
    },
    {
      id: DEV_PARTY_IDS.appeal,
      type: "ORGANIZATION",
      displayName: "تعاونية النخيل",
      registrationNumber: "RC 20487",
      legalRepresentative: "عبد الرحيم الفاسي",
      phone: "+212535000103",
      city: "فاس",
    },
  ] as const;

  for (const party of parties) {
    const { id, ...fields } = party;
    const data = { ...fields, searchName: normalizePartyName(fields.displayName) };
    await prisma.party.upsert({
      where: { id },
      create: { id, cabinetId, createdBy: actorUserId, updatedBy: actorUserId, ...data },
      update: { updatedBy: actorUserId, deletedAt: null, deletedBy: null, ...data },
      select: { id: true },
    });
  }

  const clients = [
    {
      id: DEV_CLIENT_IDS.lease,
      partyId: DEV_PARTY_IDS.lease,
      reference: "M/2026/001",
      clientSince: daysFrom(now, -60),
    },
    {
      id: DEV_CLIENT_IDS.labor,
      partyId: DEV_PARTY_IDS.labor,
      reference: "M/2026/002",
      clientSince: daysFrom(now, -25),
    },
    {
      id: DEV_CLIENT_IDS.appeal,
      partyId: DEV_PARTY_IDS.appeal,
      reference: "M/2026/003",
      clientSince: daysFrom(now, -110),
    },
  ] as const;

  for (const client of clients) {
    const { id, ...fields } = client;
    const data = { ...fields, status: "ACTIVE" as const };
    await prisma.client.upsert({
      where: { id },
      create: { id, cabinetId, createdBy: actorUserId, updatedBy: actorUserId, ...data },
      update: { updatedBy: actorUserId, archivedAt: null, archivedBy: null, ...data },
      select: { id: true },
    });
  }

  const dossiers = [
    {
      id: DEV_DOSSIER_IDS.lease,
      internalReference: "2026/001",
      courtReference: "1487/2026/8",
      title: "نزاع كراء تجاري — شركة الأمل ضد الشركة العقارية للأطلس",
      category: "COMMERCIAL",
      stage: "PLEADING",
      status: "ACTIVE",
      court: "المحكمة التجارية بالدار البيضاء",
      city: "الدار البيضاء",
      chamber: "الغرفة الأولى",
      openedAt: daysFrom(now, -60),
      nextActionText: "إعداد المذكرة الجوابية",
      nextActionAt: daysFrom(now, 4),
    },
    {
      id: DEV_DOSSIER_IDS.labor,
      internalReference: "2026/002",
      courtReference: null,
      title: "دعوى تعويض عن حادثة شغل — المصطفى بنعلي",
      category: "LABOR",
      stage: "INVESTIGATION",
      status: "ACTIVE",
      court: "المحكمة الابتدائية بالرباط",
      city: "الرباط",
      chamber: "الغرفة الاجتماعية",
      openedAt: daysFrom(now, -25),
      nextActionText: "الإدلاء بشهادة الأجرة ومحضر الشرطة",
      nextActionAt: daysFrom(now, 6),
    },
    {
      id: DEV_DOSSIER_IDS.appeal,
      internalReference: "2026/003",
      courtReference: "902/2026/3",
      title: "استئناف حكم بالأداء — تعاونية النخيل",
      category: "CIVIL",
      stage: "APPEAL",
      status: "ACTIVE",
      court: "محكمة الاستئناف بفاس",
      city: "فاس",
      chamber: "الغرفة المدنية",
      openedAt: daysFrom(now, -110),
      nextActionText: "تتبع أجل الطعن بالنقض",
      nextActionAt: daysFrom(now, 20),
    },
  ] as const;

  for (const dossier of dossiers) {
    const { id, ...fields } = dossier;
    await prisma.dossier.upsert({
      where: { id },
      create: { id, cabinetId, ...fields },
      update: fields,
      select: { id: true },
    });
  }

  // موكل المكتب on each file. `isFirmClient` is the single source of truth for
  // who the firm represents (ADR 0009); the role differs per matter, which is
  // exactly why it is not inferred from the client relationship.
  const caseParties = [
    {
      id: DEV_CASE_PARTY_IDS.lease,
      dossierId: DEV_DOSSIER_IDS.lease,
      partyId: DEV_PARTY_IDS.lease,
      role: "DEFENDANT",
    },
    {
      id: DEV_CASE_PARTY_IDS.labor,
      dossierId: DEV_DOSSIER_IDS.labor,
      partyId: DEV_PARTY_IDS.labor,
      role: "PLAINTIFF",
    },
    {
      id: DEV_CASE_PARTY_IDS.appeal,
      dossierId: DEV_DOSSIER_IDS.appeal,
      partyId: DEV_PARTY_IDS.appeal,
      role: "APPELLANT",
    },
  ] as const;

  for (const caseParty of caseParties) {
    const { id, ...fields } = caseParty;
    const data = { ...fields, isFirmClient: true };
    await prisma.caseParty.upsert({
      where: { id },
      create: { id, cabinetId, createdBy: actorUserId, updatedBy: actorUserId, ...data },
      update: { updatedBy: actorUserId, deletedAt: null, deletedBy: null, ...data },
      select: { id: true },
    });
  }

  // A postponement points forward, so the sitting it was moved to must exist
  // first. `resumed` is therefore listed before `postponed`.
  const hearings = [
    {
      id: DEV_HEARING_IDS.today,
      dossierId: DEV_DOSSIER_IDS.lease,
      // 09:00 Casablanca today — the dashboard's جلسات اليوم.
      scheduledAt: cabinetToday(now, 8),
      purpose: "PLEADING",
      status: "SCHEDULED",
      court: "المحكمة التجارية بالدار البيضاء",
      chamber: "الغرفة الأولى",
      courtroom: "القاعة الثانية",
      judgePanel: "الرئيس ومستشاران",
      notes: "إحضار أصول عقد الكراء ووصولات الأداء",
      nextHearingId: null,
      result: null,
      resultRecordedAt: null,
      resultRecordedBy: null,
    },
    {
      id: DEV_HEARING_IDS.upcoming,
      dossierId: DEV_DOSSIER_IDS.labor,
      scheduledAt: daysFrom(now, 6, 9),
      purpose: "FIRST_HEARING",
      status: "SCHEDULED",
      court: "المحكمة الابتدائية بالرباط",
      chamber: "الغرفة الاجتماعية",
      courtroom: "القاعة الرابعة",
      judgePanel: null,
      notes: null,
      nextHearingId: null,
      result: null,
      resultRecordedAt: null,
      resultRecordedBy: null,
    },
    {
      id: DEV_HEARING_IDS.resumed,
      dossierId: DEV_DOSSIER_IDS.appeal,
      scheduledAt: daysFrom(now, 10, 9),
      purpose: "PLEADING",
      status: "SCHEDULED",
      court: "محكمة الاستئناف بفاس",
      chamber: "الغرفة المدنية",
      courtroom: "القاعة الأولى",
      judgePanel: null,
      notes: null,
      nextHearingId: null,
      result: null,
      resultRecordedAt: null,
      resultRecordedBy: null,
    },
    {
      id: DEV_HEARING_IDS.postponed,
      dossierId: DEV_DOSSIER_IDS.appeal,
      scheduledAt: daysFrom(now, -14, 9),
      purpose: "PLEADING",
      status: "POSTPONED",
      court: "محكمة الاستئناف بفاس",
      chamber: "الغرفة المدنية",
      courtroom: "القاعة الأولى",
      judgePanel: "الرئيس ومستشاران",
      notes: null,
      // The sitting it was moved to, exactly as a recorded postponement links it.
      nextHearingId: DEV_HEARING_IDS.resumed,
      result: "أجلت القضية بطلب من دفاع المستأنف عليه للإدلاء بمذكرة جوابية",
      resultRecordedAt: daysFrom(now, -14, 12),
      resultRecordedBy: actorUserId,
    },
  ] as const;

  for (const hearing of hearings) {
    const { id, ...fields } = hearing;
    await prisma.hearing.upsert({
      where: { id },
      create: { id, cabinetId, ...fields },
      update: fields,
      select: { id: true },
    });
  }

  const deadlines = [
    {
      id: DEV_DEADLINE_IDS.overdue,
      dossierId: DEV_DOSSIER_IDS.lease,
      title: "الإدلاء بالمذكرة الجوابية",
      kind: "FILING",
      dueAt: daysFrom(now, -3, 12),
      isCritical: false,
      status: "PENDING",
      responsibleMembershipId: membershipId,
      notes: "متأخر — يعرض على المحامي المسؤول قبل الجلسة القادمة",
      verifiedAt: null,
      verifiedBy: null,
      completedAt: null,
      completedBy: null,
    },
    {
      id: DEV_DEADLINE_IDS.dueToday,
      dossierId: DEV_DOSSIER_IDS.labor,
      title: "أداء الرسوم القضائية",
      kind: "PAYMENT",
      // Late on today's Casablanca date, so it reads as مستحق اليوم.
      dueAt: cabinetToday(now, 22, 30),
      isCritical: false,
      status: "PENDING",
      responsibleMembershipId: membershipId,
      notes: null,
      verifiedAt: null,
      verifiedBy: null,
      completedAt: null,
      completedBy: null,
    },
    {
      id: DEV_DEADLINE_IDS.critical,
      dossierId: DEV_DOSSIER_IDS.appeal,
      title: "أجل الطعن بالنقض",
      kind: "CASSATION",
      dueAt: daysFrom(now, 21, 12),
      // Critical, and independently verified by a second member against the
      // notification record — the state `deadline.verify` produces.
      isCritical: true,
      status: "PENDING",
      responsibleMembershipId: membershipId,
      notes: "يحتسب الأجل من تاريخ التبليغ بالحكم",
      verifiedAt: daysFrom(now, -2, 10),
      verifiedBy: actorUserId,
      completedAt: null,
      completedBy: null,
    },
    {
      id: DEV_DEADLINE_IDS.completed,
      dossierId: DEV_DOSSIER_IDS.lease,
      title: "إيداع المقال الافتتاحي",
      kind: "FILING",
      dueAt: daysFrom(now, -55, 12),
      isCritical: false,
      status: "COMPLETED",
      responsibleMembershipId: membershipId,
      notes: null,
      verifiedAt: null,
      verifiedBy: null,
      completedAt: daysFrom(now, -56, 11),
      completedBy: actorUserId,
    },
  ] as const;

  for (const deadline of deadlines) {
    const { id, ...fields } = deadline;
    await prisma.deadline.upsert({
      where: { id },
      create: { id, cabinetId, ...fields },
      update: fields,
      select: { id: true },
    });
  }

  const tasks = [
    {
      id: DEV_TASK_IDS.overdue,
      dossierId: DEV_DOSSIER_IDS.lease,
      title: "مراجعة المذكرة الجوابية",
      description: "التأكد من المرفقات قبل الإيداع",
      priority: "HIGH",
      dueAt: daysFrom(now, -2, 11),
      status: "PENDING",
      assignedMembershipId: membershipId,
      completedAt: null,
      completedBy: null,
      cancelledAt: null,
      cancelledBy: null,
      cancelReason: null,
    },
    {
      id: DEV_TASK_IDS.dueToday,
      dossierId: DEV_DOSSIER_IDS.labor,
      title: "الاتصال بالموكل لاستكمال الوثائق",
      description: null,
      priority: "MEDIUM",
      dueAt: cabinetToday(now, 21),
      status: "PENDING",
      assignedMembershipId: membershipId,
      completedAt: null,
      completedBy: null,
      cancelledAt: null,
      cancelledBy: null,
      cancelReason: null,
    },
    {
      id: DEV_TASK_IDS.upcoming,
      dossierId: DEV_DOSSIER_IDS.appeal,
      title: "إعداد ملخص الحكم المطعون فيه",
      description: null,
      priority: "LOW",
      dueAt: daysFrom(now, 8, 10),
      status: "PENDING",
      assignedMembershipId: null,
      completedAt: null,
      completedBy: null,
      cancelledAt: null,
      cancelledBy: null,
      cancelReason: null,
    },
    {
      id: DEV_TASK_IDS.completed,
      dossierId: DEV_DOSSIER_IDS.lease,
      title: "ترتيب وثائق عقد الكراء",
      description: null,
      priority: "MEDIUM",
      dueAt: daysFrom(now, -7, 10),
      status: "COMPLETED",
      assignedMembershipId: membershipId,
      completedAt: daysFrom(now, -8, 15),
      completedBy: actorUserId,
      cancelledAt: null,
      cancelledBy: null,
      cancelReason: null,
    },
  ] as const;

  for (const task of tasks) {
    const { id, ...fields } = task;
    await prisma.task.upsert({
      where: { id },
      create: { id, cabinetId, createdBy: actorUserId, updatedBy: actorUserId, ...fields },
      update: { updatedBy: actorUserId, ...fields },
      select: { id: true },
    });
  }

  return {
    clientCount: clients.length,
    dossierCount: dossiers.length,
    hearingCount: hearings.length,
    deadlineCount: deadlines.length,
    taskCount: tasks.length,
  };
}

/**
 * Deletes exactly the fixed-id sample rows {@link seedSampleWork} writes, and
 * nothing else. Work a developer created by hand carries other ids and is never
 * touched. The postponed hearing points at the sitting it was moved to through a
 * real foreign key, so the link is cleared before the rows go.
 */
async function removeSampleWork(
  prisma: PrismaClient,
  ids: SampleIds = DEFAULT_SAMPLE_IDS,
): Promise<{
  clientCount: number;
  dossierCount: number;
  hearingCount: number;
  deadlineCount: number;
  taskCount: number;
}> {
  const {
    dossiers: DEV_DOSSIER_IDS,
    parties: DEV_PARTY_IDS,
    clients: DEV_CLIENT_IDS,
    caseParties: DEV_CASE_PARTY_IDS,
    hearings: DEV_HEARING_IDS,
    deadlines: DEV_DEADLINE_IDS,
    tasks: DEV_TASK_IDS,
  } = ids;
  const dossierIds = Object.values(DEV_DOSSIER_IDS);
  const hearingIds = Object.values(DEV_HEARING_IDS);

  await prisma.task.deleteMany({ where: { id: { in: Object.values(DEV_TASK_IDS) } } });
  await prisma.deadline.deleteMany({ where: { id: { in: Object.values(DEV_DEADLINE_IDS) } } });
  await prisma.hearing.updateMany({
    where: { id: { in: hearingIds } },
    data: { nextHearingId: null },
  });
  await prisma.hearing.deleteMany({ where: { id: { in: hearingIds } } });
  // Ordered by the foreign keys, all of which are RESTRICT: the case links go
  // before the dossiers and the parties they join, and the client relationship
  // before the party it registers.
  await prisma.caseParty.deleteMany({ where: { id: { in: Object.values(DEV_CASE_PARTY_IDS) } } });
  await prisma.dossier.deleteMany({ where: { id: { in: dossierIds } } });
  await prisma.client.deleteMany({ where: { id: { in: Object.values(DEV_CLIENT_IDS) } } });
  await prisma.party.deleteMany({ where: { id: { in: Object.values(DEV_PARTY_IDS) } } });

  return { clientCount: 0, dossierCount: 0, hearingCount: 0, deadlineCount: 0, taskCount: 0 };
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    throw new Error("dev-seed requires DATABASE_URL. Copy .env.example to .env first.");
  }

  const prisma = new PrismaClient();
  try {
    const demoOwnerEmail = process.env.DEV_SEED_SAMPLE_WORK_FOR_EMAIL;
    if (demoOwnerEmail) {
      const result = await seedDemoWorkForOwnerEmail(prisma, demoOwnerEmail);
      console.log("demo work seed complete");
      console.log(`  cabinet ${result.cabinetId}`);
      console.log(
        `  sample  ${result.clientCount} clients, ${result.dossierCount} dossiers, ${result.hearingCount} hearings, ${result.deadlineCount} deadlines, ${result.taskCount} tasks (fictional)`,
      );
      return;
    }

    const result = await seedDevelopment(prisma, {
      inviteEmail: process.env.DEV_SEED_OWNER_EMAIL,
      oidcSubject: process.env.DEV_SEED_OIDC_SUBJECT,
      sampleWork: process.env.DEV_SEED_SAMPLE_WORK === "true",
    });

    // Ids and counts only. No secret, token, or credential is produced by this
    // script, and none is printed.
    console.log("dev-seed complete");
    console.log(`  cabinet    ${result.cabinetId}`);
    console.log(
      `  membership ${result.membershipId} (OWNER, ${result.permissionCount} permissions)`,
    );
    console.log(`  new grants ${result.newGrants}`);
    console.log(
      result.dossierCount > 0
        ? `  sample    ${result.clientCount} clients, ${result.dossierCount} dossiers, ${result.hearingCount} hearings, ${result.deadlineCount} deadlines, ${result.taskCount} tasks (fictional)`
        : "  sample    none (set DEV_SEED_SAMPLE_WORK=true for fictional demo work)",
    );
    if (result.invitationEmail) {
      console.log(`  pending OWNER invitation for ${result.invitationEmail}`);
      console.log("  register that address in local Keycloak, then sign in to claim it");
    } else {
      console.log("  owner bound to DEV_SEED_OIDC_SUBJECT; no invitation needed");
    }
  } finally {
    await prisma.$disconnect();
  }
}

// Only when invoked as a script: importing this module (tests) must not seed.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
