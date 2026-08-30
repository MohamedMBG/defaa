import { z } from "zod";

/**
 * الأجل — legal deadlines on ONE dossier (AGENTS.md §2 "Deadlines and
 * reminders", §3).
 *
 * A deadline is a **safety-critical domain record**, not a disposable
 * notification. Missing an appeal period (أجل الاستئناف) or a cassation period
 * ends a client's case, so every rule the product states about deadlines is
 * encoded here, in the database, or in both — never left to a screen:
 *
 * 1. **A deadline stays active until it is completed, cancelled with a reason,
 *    or formally rescheduled.** Those are three dedicated endpoints, each with
 *    its own payload below. None of them is an ordinary field update.
 * 2. **Reading or dismissing a notification never completes a deadline.** There
 *    is deliberately no `DISMISSED`, `SNOOZED`, `READ`, or `ACKNOWLEDGED`
 *    status, and no schema here accepts one. A reminder is a delivery record; it
 *    can carry its own read state when reminders land, and it will not be this
 *    column. The only way out of `PENDING` is a human decision that the work was
 *    done or that the deadline no longer applies.
 * 3. **Critical deadlines support independent verification.** `isCritical`
 *    marks them; `verifiedAt`/`verifiedBy` record that a second member checked
 *    the date against the source document. Verification is its own permission
 *    (`deadline.verify`) and its own endpoint — a lawyer cannot verify a date by
 *    editing the record.
 * 4. **Every date change preserves the previous value.** `dueAt` is therefore
 *    absent from `deadlineUpdateSchema` and reachable only through
 *    `deadlineRescheduleSchema`, which demands a reason, so the audit trail
 *    always shows what the date was, what it became, and why.
 * 5. **Overdue is computed, never stored.** `isOverdue`/`deadlineUrgency` below
 *    derive it from `dueAt`, `status`, and an explicit `now`, so a background
 *    job that fails to run can never make a missed deadline look met.
 * 6. **Removal is cancellation.** There is no hard delete and no `deletedAt`: a
 *    cancelled deadline keeps its row, its reason, and its history.
 *
 * Pure and side-effect free: schemas and helpers shared by the API
 * (enforcement) and the web app. Controllers parse input with these schemas
 * before touching a service, so a client-supplied cabinet, id, version, status,
 * or verification field can never be mass-assigned. Messages here are
 * developer-facing; the Arabic a user reads is chosen by the web app from the
 * stable `code` in the problem-details body.
 */

// --- Vocabularies -----------------------------------------------------------

/**
 * What kind of period is running. Closed enum with `OTHER` as the escape hatch,
 * matching every other legal vocabulary in this codebase. Mirrored as the Prisma
 * enum `DeadlineKind`.
 *
 * `APPEAL`, `CASSATION`, and `OPPOSITION` are the procedural periods whose loss
 * is irreversible; they are the reason `isCritical` and independent verification
 * exist.
 */
export const DEADLINE_KINDS = [
  "APPEAL",
  "CASSATION",
  "OPPOSITION",
  "FILING",
  "EVIDENCE_SUBMISSION",
  "PAYMENT",
  "ENFORCEMENT",
  "ADMINISTRATIVE",
  "OTHER",
] as const;

export const deadlineKindSchema = z.enum(DEADLINE_KINDS);
export type DeadlineKind = z.infer<typeof deadlineKindSchema>;

/**
 * Lifecycle of a deadline. Three states and no more.
 *
 * There is deliberately **no `DISMISSED` and no `SNOOZED`**. AGENTS.md §2 is
 * explicit that reading or dismissing a notification must not complete the
 * deadline, and the cheapest way to guarantee that is to give the notification
 * layer nothing to write here. A member who has seen the reminder and a member
 * who has filed the appeal are not in the same state, and only the second one
 * leaves `PENDING`.
 *
 * `COMPLETED` and `CANCELLED` are terminal and each stamps its own timestamp and
 * actor; database CHECK constraints refuse to let the status and those columns
 * disagree. Cancelling additionally requires a stored reason.
 */
export const DEADLINE_STATUSES = ["PENDING", "COMPLETED", "CANCELLED"] as const;

export const deadlineStatusSchema = z.enum(DEADLINE_STATUSES);
export type DeadlineStatus = z.infer<typeof deadlineStatusSchema>;

/**
 * A validation issue in the shape controllers turn into problem-details errors.
 * Re-exported so consumers need no direct zod dependency of their own.
 */
export type DeadlineValidationIssue = z.ZodIssue;

// --- Deadline schemas -------------------------------------------------------

const optionalText = (max: number) => z.string().trim().min(1).max(max).optional();

/**
 * A reason short enough to be meaningless is a reason no reviewer can act on,
 * and both cancelling and rescheduling a legal deadline are decisions someone
 * will be asked to justify later.
 */
const requiredReason = z.string().trim().min(3).max(500);

const emailAddressSchema = z
  .string()
  .trim()
  .email()
  .max(320)
  .transform((value) => value.toLowerCase());

/**
 * Recipients for the 48-hour SMTP reminder. Stored on the deadline because the
 * lawyer may want a different notification list for an appeal period than for a
 * fee or administrative filing. The delivery row keeps its own read/send state;
 * the deadline lifecycle still has nothing to dismiss into.
 */
export const deadlineEmailsSchema = z
  .array(emailAddressSchema)
  .max(10)
  .transform((emails) => [...new Set(emails)]);

const deadlineFields = {
  /** What must be done, in the firm's own words. */
  title: z.string().trim().min(1).max(300),
  kind: deadlineKindSchema.default("OTHER"),
  /**
   * The instant the period expires. Stored as timestamptz and rendered in the
   * cabinet's timezone; `deadlineUrgency` takes the zone explicitly so "due
   * today" never depends on where the server happens to run.
   */
  dueAt: z.coerce.date(),
  /**
   * Marks a deadline whose loss is irreversible — an appeal or cassation period,
   * a filing that ends the matter. Critical deadlines support multiple reminders
   * and independent verification (AGENTS.md §2). It is a flag, not a status: a
   * critical deadline moves through the same three states as any other.
   */
  isCritical: z.boolean().default(false),
  /** The member answerable for it. Optional: the file's team owns it otherwise. */
  responsibleMembershipId: z.string().uuid().optional(),
  emails: deadlineEmailsSchema.default([]),
  notes: optionalText(2000),
} as const;

/**
 * Records a deadline on the dossier named by the route. The cabinet comes from
 * the session and the dossier from the path, so neither appears here.
 *
 * `status` is absent by design: a new deadline is always `PENDING`. So are
 * `completedAt`, `cancelledAt`, `verifiedAt`, and their actors — creating a
 * deadline that is already met, already cancelled, or already verified is not a
 * state the API can produce, because each of those facts has exactly one writer
 * and each of those writers is audited.
 */
export const deadlineCreateSchema = z.object(deadlineFields).strict();

export type DeadlineCreate = z.infer<typeof deadlineCreateSchema>;

/**
 * Corrects the DESCRIPTION of a pending deadline — its title, kind, criticality,
 * responsible member, or notes.
 *
 * **`dueAt` is deliberately absent.** Moving a legal deadline is
 * `deadlineRescheduleSchema`: it demands a reason and the service preserves the
 * previous value in the audit history (AGENTS.md §2). Allowing the date here
 * would let a silent PATCH move an appeal period with nothing recorded.
 *
 * `status`, `completedAt`/`completedBy`, `cancelledAt`/`cancelledBy`,
 * `cancelReason`, and `verifiedAt`/`verifiedBy` are absent for the same reason —
 * each belongs to a dedicated, separately permissioned endpoint — as are the
 * cabinet, the dossier, the version, and the audit columns. `.strict()` rejects
 * every one of them instead of silently ignoring it.
 */
export const deadlineUpdateSchema = z
  .object({
    title: deadlineFields.title.optional(),
    kind: deadlineKindSchema.optional(),
    isCritical: z.boolean().optional(),
    /**
     * Explicit `null` hands the deadline back to the file's team. Absent means
     * "leave the current owner alone", which is not the same request.
     */
    responsibleMembershipId: z.string().uuid().nullable().optional(),
    /**
     * Explicit `[]` disables SMTP reminders for this deadline. Absent means
     * "leave the current recipient list alone".
     */
    emails: deadlineEmailsSchema.optional(),
    notes: deadlineFields.notes,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one deadline field must be updated.",
  });

export type DeadlineUpdate = z.infer<typeof deadlineUpdateSchema>;

/**
 * Marks the work done. Completion needs no justification — the deadline was met
 * — but a note is accepted so the file records *how* (a filing receipt number,
 * the counter that accepted it).
 *
 * The completing member and the instant are stamped server-side from the
 * session and the clock; neither is accepted from the body.
 */
export const deadlineCompleteSchema = z
  .object({
    note: optionalText(500),
  })
  .strict();

export type DeadlineComplete = z.infer<typeof deadlineCompleteSchema>;

/**
 * Ends a deadline that no longer applies — the matter settled, the judgment was
 * not appealed, the period was recorded twice.
 *
 * The reason is REQUIRED, in the schema and again as a database CHECK
 * constraint: a legal deadline that vanished with no explanation is exactly the
 * silent removal AGENTS.md §10 forbids.
 */
export const deadlineCancelSchema = z
  .object({
    reason: requiredReason,
  })
  .strict();

export type DeadlineCancel = z.infer<typeof deadlineCancelSchema>;

/**
 * Moves a deadline to a new date. A first-class operation rather than a field
 * update, because the previous value must survive: the service writes the new
 * `dueAt` and records the old one with this reason in the audit history
 * (AGENTS.md §2). The deadline stays `PENDING` — rescheduling is not a way to
 * settle one.
 */
export const deadlineRescheduleSchema = z
  .object({
    dueAt: z.coerce.date(),
    reason: requiredReason,
  })
  .strict();

export type DeadlineReschedule = z.infer<typeof deadlineRescheduleSchema>;

export const DEADLINE_PAGE_SIZE_DEFAULT = 25;
export const DEADLINE_PAGE_SIZE_MAX = 100;

/**
 * Bounded, server-side deadline search. Never returns an unpaginated result set,
 * and never widens beyond the caller's accessible dossiers — that filtering is
 * the service's job, not the query's, and it applies to dashboard counts too, so
 * a denied file never surfaces in "الآجال المتأخرة" (AGENTS.md §4).
 *
 * `onlyOverdue` is the dashboard's question. It is a derived filter, computed by
 * the service from `dueAt` and `status` against the request instant, because
 * overdue is never a stored column.
 */
export const deadlineListQuerySchema = z
  .object({
    /** Inclusive lower bound on `dueAt`. */
    from: z.coerce.date().optional(),
    /** Exclusive upper bound on `dueAt`. */
    to: z.coerce.date().optional(),
    dossierId: z.string().uuid().optional(),
    status: deadlineStatusSchema.optional(),
    kind: deadlineKindSchema.optional(),
    onlyOverdue: z.coerce.boolean().default(false),
    responsibleMembershipId: z.string().uuid().optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(DEADLINE_PAGE_SIZE_MAX)
      .default(DEADLINE_PAGE_SIZE_DEFAULT),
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

    // A settled deadline is never overdue, so the combination would silently
    // return nothing. Refusing it is honest; an empty list would read as "no
    // overdue deadlines", which is the one wrong answer this screen can give.
    if (value.onlyOverdue && value.status !== undefined && value.status !== "PENDING") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["onlyOverdue"],
        message: "Only a pending deadline can be overdue.",
      });
    }
  });

export type DeadlineListQuery = z.infer<typeof deadlineListQuerySchema>;

// --- Urgency (pure, timezone-explicit) --------------------------------------

/**
 * The minimum a deadline must expose for its urgency to be decided. Any stored
 * deadline satisfies it; the helpers take this shape rather than the full record
 * so the web app can call them on a list projection.
 */
export interface DeadlineTiming {
  status: DeadlineStatus;
  dueAt: Date;
}

/**
 * The cabinet's default timezone, matching `Cabinet.timezone` in the database.
 * Passed explicitly to `deadlineUrgency` rather than read from the environment:
 * "due today" is a calendar question, and the answer must not depend on where
 * the server, the browser, or the test runner happens to be (AGENTS.md §2).
 */
export const CABINET_DEFAULT_TIME_ZONE = "Africa/Casablanca";

/**
 * Has the period expired? `PENDING` only — a completed or cancelled deadline is
 * settled and is never reported as overdue, however far in the past its date
 * sits.
 *
 * `now` is an argument and never `Date.now()`, so the result is deterministic,
 * testable, and identical on the server and in the browser for a given instant.
 * The comparison is strict: at exactly `dueAt` the period has not yet lapsed.
 */
export function isOverdue(deadline: DeadlineTiming, now: Date): boolean {
  return deadline.status === "PENDING" && deadline.dueAt.getTime() < now.getTime();
}

export const DEADLINE_URGENCIES = ["OVERDUE", "DUE_TODAY", "UPCOMING", "SETTLED"] as const;

export const deadlineUrgencySchema = z.enum(DEADLINE_URGENCIES);
export type DeadlineUrgency = z.infer<typeof deadlineUrgencySchema>;

/**
 * The calendar day an instant falls on in a given IANA zone, as `YYYY-MM-DD`.
 *
 * `en-CA` is used only because it formats as ISO-8601; the output is an internal
 * comparison key and never reaches a screen, so this is not a user-facing locale
 * (AGENTS.md §4).
 */
function calendarDay(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/**
 * How urgent a deadline is, for the dashboard, the file workspace, and the
 * calendar. Pure: it reads only its arguments, takes `now` explicitly, and takes
 * the timezone explicitly.
 *
 * The order of the checks is the product rule:
 *
 * - `SETTLED` — completed or cancelled. Nothing about a settled deadline is
 *   urgent, so this is decided first and its date is never consulted.
 * - `OVERDUE` — pending and past. Checked BEFORE `DUE_TODAY` on purpose: an
 *   appeal period that lapsed at 10:00 is overdue at 14:00 on the same day, not
 *   merely "due today". Overdue states must be visible (AGENTS.md §2).
 * - `DUE_TODAY` — pending, still ahead, and falling on today's calendar date in
 *   `timeZone`. A deadline at 23:00 Casablanca time is due today for the firm
 *   even when the server clock has already rolled over in UTC.
 * - `UPCOMING` — everything else.
 *
 * Never rely on this value alone to communicate urgency in the UI: colour is not
 * a signal (AGENTS.md §4), and the Arabic label carries the meaning.
 */
export function deadlineUrgency(
  deadline: DeadlineTiming,
  now: Date,
  timeZone: string = CABINET_DEFAULT_TIME_ZONE,
): DeadlineUrgency {
  if (deadline.status !== "PENDING") return "SETTLED";
  if (deadline.dueAt.getTime() < now.getTime()) return "OVERDUE";
  if (calendarDay(deadline.dueAt, timeZone) === calendarDay(now, timeZone)) return "DUE_TODAY";
  return "UPCOMING";
}
