import { z } from "zod";

import { checkNextAction } from "./dossiers.js";

/**
 * الجلسة — court hearings on ONE dossier (AGENTS.md §1.3, §2, §3).
 *
 * A hearing is a dated procedural event before a court: when it sits, why it
 * sits, what it produced, and — when it is postponed — which hearing follows it.
 * It belongs to exactly one dossier, never to a client and never to a party: who
 * is involved lives in Party/CaseParty (ADR 0009), and the matter itself lives
 * in Dossier (ADR 0010).
 *
 * Two rules shape every schema below.
 *
 * 1. **A hearing is never deleted.** A file's procedural history is evidence.
 *    Removal is `status = CANCELLED` with a stamped `cancelledAt` and a required
 *    `cancelReason`; the row stays readable forever (AGENTS.md §10).
 * 2. **The outcome has one writer.** `result`, `resultRecordedAt`, the settled
 *    statuses, and `nextHearingId` are written only by the record-result
 *    endpoint (`hearingResultSchema`), which needs `hearing.record_result`.
 *    Neither create nor update can reach them, so a hearing marked HELD without
 *    a result — or carrying a result while still SCHEDULED — is not a state the
 *    API can produce. Database CHECK constraints say the same thing under
 *    concurrency.
 *
 * Pure and side-effect free: schemas shared by the API (enforcement) and the web
 * app. Controllers parse input with these schemas before touching a service, so
 * a client-supplied cabinet, id, version, or result field can never be
 * mass-assigned. Messages here are developer-facing; the Arabic a user reads is
 * chosen by the web app from the stable `code` in the problem-details body.
 */

// --- Vocabularies -----------------------------------------------------------

/**
 * Lifecycle of one hearing. Mirrored as the Prisma enum `HearingStatus`.
 *
 * `SCHEDULED` is the only state a hearing is created in. The other four are
 * OUTCOMES and are reachable only through the record-result endpoint:
 *
 * - `HELD` — the hearing took place and its result is recorded;
 * - `POSTPONED` — تأجيل: adjourned to another date, usually with a follow-up
 *   hearing created in the same transaction (`nextHearingId`);
 * - `ADJOURNED_FOR_DELIBERATION` — حجز القضية للمداولة: pleadings are closed and
 *   the court withdrew to deliberate, with the judgment date as the follow-up;
 * - `CANCELLED` — the sitting did not happen and will not. This is the hearing's
 *   only removal; there is no hard delete and no `deletedAt`.
 */
export const HEARING_STATUSES = [
  "SCHEDULED",
  "HELD",
  "POSTPONED",
  "ADJOURNED_FOR_DELIBERATION",
  "CANCELLED",
] as const;

export const hearingStatusSchema = z.enum(HEARING_STATUSES);
export type HearingStatus = z.infer<typeof hearingStatusSchema>;

/**
 * The statuses the record-result endpoint may set. Deliberately excludes
 * `SCHEDULED`: recording an outcome always settles the hearing, and moving a
 * settled hearing back to SCHEDULED would erase the fact that it happened.
 */
export const HEARING_RESULT_STATUSES = [
  "HELD",
  "POSTPONED",
  "ADJOURNED_FOR_DELIBERATION",
  "CANCELLED",
] as const;

export const hearingResultStatusSchema = z.enum(HEARING_RESULT_STATUSES);
export type HearingResultStatus = z.infer<typeof hearingResultStatusSchema>;

/**
 * Why the court sits. Closed enum for the same reason PARTY_ROLES is one —
 * stable legal vocabulary, compile-time exhaustiveness — with `OTHER` plus the
 * free-text `purposeLabel` as the escape hatch, so an unusual sitting never
 * blocks on a migration. Mirrored as the Prisma enum `HearingPurpose`.
 */
export const HEARING_PURPOSES = [
  "FIRST_HEARING",
  "PLEADING",
  "EVIDENCE",
  "EXPERT_REPORT",
  "DELIBERATION",
  "JUDGMENT",
  "ENFORCEMENT",
  "OTHER",
] as const;

export const hearingPurposeSchema = z.enum(HEARING_PURPOSES);
export type HearingPurpose = z.infer<typeof hearingPurposeSchema>;

/**
 * A validation issue in the shape controllers turn into problem-details errors.
 * Re-exported so consumers need no direct zod dependency of their own.
 */
export type HearingValidationIssue = z.ZodIssue;

// --- Hearing schemas --------------------------------------------------------

const optionalText = (max: number) => z.string().trim().min(1).max(max).optional();

/**
 * A free-text purpose label only makes sense with purpose `OTHER`; with a named
 * purpose it is a second, contradictory statement of the same fact. Mirrors
 * `checkPartyRoleLabel` (parties.ts) and the database CHECK constraint that
 * backs it.
 */
export function checkHearingPurposeLabel(
  value: { purpose?: HearingPurpose; purposeLabel?: string },
  ctx: z.RefinementCtx,
): void {
  if (
    value.purposeLabel !== undefined &&
    value.purpose !== undefined &&
    value.purpose !== "OTHER"
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["purposeLabel"],
      message: "A free-text purpose label is only allowed with purpose OTHER.",
    });
  }
}

const hearingFields = {
  /** When the court sits. Stored as timestamptz; the cabinet timezone renders it. */
  scheduledAt: z.coerce.date(),
  purpose: hearingPurposeSchema.default("OTHER"),
  /** Free-text purpose, allowed only with purpose OTHER. */
  purposeLabel: optionalText(120),
  /**
   * The court hearing the matter. Denormalised from the dossier on purpose: a
   * file moves from first instance to appeal, and each hearing must keep saying
   * where it actually sat.
   */
  court: optionalText(200),
  chamber: optionalText(120),
  /** The room, as the cause list names it (قاعة). */
  courtroom: optionalText(120),
  /** The bench — presiding judge and members, as announced. */
  judgePanel: optionalText(300),
  notes: optionalText(2000),
} as const;

/**
 * Schedules a hearing on the dossier named by the route. The cabinet comes from
 * the session and the dossier from the path, so neither appears here.
 *
 * `status` is absent by design: a newly recorded hearing is always `SCHEDULED`.
 * Entering a sitting that already took place is two audited calls — schedule it,
 * then record its result — rather than one write that could set `HELD` with no
 * result behind it.
 */
export const hearingCreateSchema = z
  .object(hearingFields)
  .strict()
  .superRefine(checkHearingPurposeLabel);

export type HearingCreate = z.infer<typeof hearingCreateSchema>;

/**
 * Corrects the DETAILS of a hearing that has not been settled yet — its date,
 * purpose, court, bench, or notes.
 *
 * It cannot reach `status`, `result`, `resultRecordedAt`, or `nextHearingId`:
 * every one of those is written by the record-result endpoint, which requires
 * `hearing.record_result` rather than `hearing.manage`. Nor can it reach the
 * cabinet, the dossier, the version, or the audit columns — none is declared
 * here, and `.strict()` rejects them instead of silently ignoring them.
 */
export const hearingUpdateSchema = z
  .object({
    scheduledAt: hearingFields.scheduledAt.optional(),
    purpose: hearingPurposeSchema.optional(),
    purposeLabel: hearingFields.purposeLabel,
    court: hearingFields.court,
    chamber: hearingFields.chamber,
    courtroom: hearingFields.courtroom,
    judgePanel: hearingFields.judgePanel,
    notes: hearingFields.notes,
  })
  .strict()
  .superRefine(checkHearingPurposeLabel)
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one hearing field must be updated.",
  });

export type HearingUpdate = z.infer<typeof hearingUpdateSchema>;

/**
 * The post-hearing workflow, collected once (AGENTS.md §4). The lawyer records
 * what happened and, in the same confirmed step, the system settles the hearing,
 * schedules the follow-up sitting, and updates the dossier's explicit next
 * action. Those writes succeed atomically or fail together — a half-updated file
 * is worse than an unrecorded hearing.
 *
 * `result` is required for every outcome, including a cancellation: a hearing
 * that changed state without saying why is a gap in the file's history.
 *
 * `cancelReason` is required exactly when the outcome is `CANCELLED` and refused
 * otherwise, matching the database CHECK constraint. It is the answer to "on
 * whose decision", kept separate from `result` so a reviewer never has to read
 * a narrative to find out why a sitting disappeared from the calendar.
 */
export const hearingResultSchema = z
  .object({
    status: hearingResultStatusSchema,
    /** What the court did, in the firm's own words. */
    result: z.string().trim().min(1).max(4000),
    /** Required when — and only when — the outcome is CANCELLED. */
    cancelReason: optionalText(500),
    /**
     * Schedules the follow-up sitting in the same transaction and links it back
     * through `nextHearingId`. Refused with `CANCELLED`: a cancelled sitting
     * produced no new date, and a file that needs one gets a hearing created
     * deliberately.
     */
    nextHearingAt: z.coerce.date().optional(),
    /** Updates the dossier's explicit next legal action (AGENTS.md §2). */
    nextActionText: optionalText(500),
    nextActionAt: z.coerce.date().optional(),
  })
  .strict()
  .superRefine(checkNextAction)
  .superRefine((value, ctx) => {
    if (value.status === "CANCELLED") {
      if (value.cancelReason === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cancelReason"],
          message: "Cancelling a hearing requires a reason.",
        });
      }
      if (value.nextHearingAt !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["nextHearingAt"],
          message: "A cancelled hearing does not schedule a follow-up sitting.",
        });
      }
      return;
    }

    if (value.cancelReason !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cancelReason"],
        message: "A cancellation reason is only allowed when the hearing is cancelled.",
      });
    }
  });

export type HearingResult = z.infer<typeof hearingResultSchema>;

export const HEARING_PAGE_SIZE_DEFAULT = 25;
export const HEARING_PAGE_SIZE_MAX = 100;

/**
 * Bounded, server-side hearing search. Never returns an unpaginated result set,
 * and never widens beyond the caller's accessible dossiers — that filtering is
 * the service's job, not the query's, and it applies to counts and calendar
 * cells too (AGENTS.md §4).
 *
 * `from`/`to` is the calendar's window: جلسات اليوم and الجلسات القادمة are the
 * same query with different bounds.
 */
export const hearingListQuerySchema = z
  .object({
    /** Inclusive lower bound on `scheduledAt`. */
    from: z.coerce.date().optional(),
    /** Exclusive upper bound on `scheduledAt`. */
    to: z.coerce.date().optional(),
    dossierId: z.string().uuid().optional(),
    status: hearingStatusSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(HEARING_PAGE_SIZE_MAX)
      .default(HEARING_PAGE_SIZE_DEFAULT),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.from && value.to && value.to < value.from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["to"],
        message: "The end of the range cannot fall before its start.",
      });
    }
  });

export type HearingListQuery = z.infer<typeof hearingListQuerySchema>;
