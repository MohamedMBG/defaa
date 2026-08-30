import {
  DEADLINE_PAGE_SIZE_DEFAULT,
  deadlineKindSchema,
  deadlineStatusSchema,
  deadlineEmailsSchema,
  type DeadlineCancel,
  type DeadlineComplete,
  type DeadlineCreate,
  type DeadlineKind,
  type DeadlineReschedule,
  type DeadlineStatus,
  type DeadlineUpdate,
} from "@dossier-calm/contracts";
import { z } from "zod";

import { apiClient } from "./client";

/**
 * Response shapes for the الآجال endpoints.
 *
 * Validated against the actual `DeadlineSummary` returned by `DeadlineService`
 * in `apps/api` — the explicit field list documented in `docs/api/README.md`,
 * with no actor column (`createdBy`, `updatedBy`, `completedBy`,
 * `cancelledBy`, `verifiedBy`), no `cabinetId`, and no `version`.
 *
 * **There is no `isOverdue` field and there never will be**: overdue is
 * computed from `status`, `dueAt`, and an explicit instant by `isOverdue` /
 * `deadlineUrgency` in `@dossier-calm/contracts`, so a reminder job that fails
 * to run can never make a missed period look met (AGENTS.md §2).
 */
const deadlineSummarySchema = z.object({
  id: z.string().uuid(),
  dossierId: z.string().uuid(),
  title: z.string(),
  kind: deadlineKindSchema,
  dueAt: z.coerce.date(),
  isCritical: z.boolean(),
  status: deadlineStatusSchema,
  completedAt: z.coerce.date().nullable(),
  cancelledAt: z.coerce.date().nullable(),
  cancelReason: z.string().nullable(),
  verifiedAt: z.coerce.date().nullable(),
  responsibleMembershipId: z.string().uuid().nullable(),
  emails: deadlineEmailsSchema,
  notes: z.string().nullable(),
});

export type DeadlineSummary = z.infer<typeof deadlineSummarySchema>;

const deadlinePageSchema = z.object({
  items: z.array(deadlineSummarySchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});

export type DeadlinePage = z.infer<typeof deadlinePageSchema>;

/**
 * The calendar window plus the ordinary filters. `from` is INCLUSIVE and `to`
 * is EXCLUSIVE, matching `deadlineListQuerySchema`.
 *
 * `onlyOverdue` is derived server-side from `status = PENDING` and a `dueAt`
 * strictly before the request instant — the same rule as `isOverdue` — and the
 * schema refuses to combine it with a non-`PENDING` status rather than answer
 * with a misleading empty list.
 */
export interface DeadlineListParams {
  from?: Date;
  to?: Date;
  dossierId?: string;
  status?: DeadlineStatus;
  kind?: DeadlineKind;
  onlyOverdue?: boolean;
  responsibleMembershipId?: string;
  page: number;
  pageSize: number;
}

function buildQuery(params: DeadlineListParams): string {
  const query = new URLSearchParams();
  if (params.from) query.set("from", params.from.toISOString());
  if (params.to) query.set("to", params.to.toISOString());
  if (params.dossierId) query.set("dossierId", params.dossierId);
  if (params.status) query.set("status", params.status);
  if (params.kind) query.set("kind", params.kind);
  if (params.onlyOverdue) query.set("onlyOverdue", "true");
  if (params.responsibleMembershipId)
    query.set("responsibleMembershipId", params.responsibleMembershipId);
  query.set("page", String(params.page));
  query.set("pageSize", String(params.pageSize));
  return query.toString();
}

/**
 * Server-side filtered, paginated deadline list, ordered by `dueAt` ascending.
 * The rows and `total` — including the overdue count a dashboard renders — are
 * computed over exactly the files the caller may open (AGENTS.md §4).
 *
 * Throws `ApiError` with `code: "AUTHORIZATION_DENIED"` (403) without
 * `deadline.view`, and `"VALIDATION_FAILED"` (422) for an inverted range or for
 * `onlyOverdue` combined with a settled status.
 */
export async function listDeadlines(
  params: DeadlineListParams,
  signal?: AbortSignal,
): Promise<DeadlinePage> {
  const body = await apiClient.get<unknown>(`/deadlines?${buildQuery(params)}`, signal);
  return deadlinePageSchema.parse(body);
}

/**
 * The deadlines of ONE dossier. The path wins over any `dossierId` in the
 * query, so it is not sent.
 *
 * Throws `ApiError` with `code: "RESOURCE_NOT_FOUND"` (404) for a dossier that
 * does not exist or that the caller may not open — the two are deliberately
 * indistinguishable (AGENTS.md §2).
 */
export async function listDossierDeadlines(
  dossierId: string,
  params: Omit<DeadlineListParams, "dossierId">,
  signal?: AbortSignal,
): Promise<DeadlinePage> {
  const body = await apiClient.get<unknown>(
    `/dossiers/${dossierId}/deadlines?${buildQuery(params)}`,
    signal,
  );
  return deadlinePageSchema.parse(body);
}

/**
 * A single deadline. Throws `ApiError` with `code: "RESOURCE_NOT_FOUND"` (404)
 * for an id that does not exist, sits in another cabinet, or belongs to a file
 * the caller may not open.
 */
export async function getDeadline(id: string, signal?: AbortSignal): Promise<DeadlineSummary> {
  const body = await apiClient.get<unknown>(`/deadlines/${id}`, signal);
  return deadlineSummarySchema.parse(body);
}

/**
 * Dates cross the wire as ISO strings. The contract schemas coerce them back
 * server-side, and sending a `Date` would serialise to the same string anyway —
 * this makes that explicit rather than relying on `JSON.stringify`.
 */
function serialize<T extends Record<string, unknown>>(input: T): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => [
      key,
      value instanceof Date ? value.toISOString() : value,
    ]),
  );
}

/** `POST /deadlines` carries the dossier in the body beside the create fields. */
export type DeadlineCreateInput = DeadlineCreate & { dossierId: string };

/**
 * Records a deadline. A new deadline is always `PENDING`: the payload is typed
 * by `DeadlineCreate` from `@dossier-calm/contracts` — the very schema the API
 * parses it with — so a status, a completion, a cancellation, or a verification
 * cannot be mass-assigned from here.
 *
 * Throws `ApiError` with `code: "AUTHORIZATION_DENIED"` (403) without
 * `deadline.manage`, `"RESOURCE_NOT_FOUND"` (404) for an unreachable dossier,
 * and `"VALIDATION_FAILED"` (422) — `errors[0].code = "MEMBERSHIP_NOT_ACTIVE"`
 * when `responsibleMembershipId` does not name an active member of the caller's
 * own cabinet.
 */
export async function createDeadline(input: DeadlineCreateInput): Promise<DeadlineSummary> {
  const body = await apiClient.post<unknown>("/deadlines", serialize(input));
  return deadlineSummarySchema.parse(body);
}

/**
 * Corrects the DESCRIPTION of a pending deadline and returns the stored row.
 *
 * `DeadlineUpdate` cannot reach the date or the state: `dueAt` belongs to
 * `rescheduleDeadline`, which demands a reason so the previous value survives
 * in the audit history (AGENTS.md §2). An explicit
 * `responsibleMembershipId: null` hands the deadline back to the file's team;
 * omitting the field leaves the current owner alone.
 *
 * Throws `ApiError` with `code: "CONFLICT"` (409) carrying `errors[0].code =
 * "DEADLINE_ALREADY_SETTLED"`, `"RESOURCE_NOT_FOUND"` (404), and
 * `"VALIDATION_FAILED"` (422) with `"MEMBERSHIP_NOT_ACTIVE"`.
 */
export async function updateDeadline(id: string, update: DeadlineUpdate): Promise<DeadlineSummary> {
  const body = await apiClient.patch<unknown>(`/deadlines/${id}`, serialize(update));
  return deadlineSummarySchema.parse(body);
}

/**
 * Marks the work done. The completing member and the instant are stamped
 * server-side; the optional `note` describes HOW the deadline was met and is
 * preserved in the `deadline.completed` audit event, the only place it can
 * survive.
 *
 * Throws `ApiError` with `code: "CONFLICT"` (409) carrying `errors[0].code =
 * "DEADLINE_ALREADY_SETTLED"` for a deadline that is already completed or
 * cancelled, and `"RESOURCE_NOT_FOUND"` (404) when it is unreachable.
 */
export async function completeDeadline(
  id: string,
  input: DeadlineComplete = {},
): Promise<DeadlineSummary> {
  const body = await apiClient.post<unknown>(`/deadlines/${id}/complete`, serialize(input));
  return deadlineSummarySchema.parse(body);
}

/**
 * Ends a deadline that no longer applies. Cancellation is the ONLY removal —
 * there is no hard delete — and the reason is required, stored on the row, and
 * repeated in the audit trail (AGENTS.md §10).
 *
 * Throws `ApiError` with `code: "CONFLICT"` (409) carrying `errors[0].code =
 * "DEADLINE_ALREADY_SETTLED"`, `"RESOURCE_NOT_FOUND"` (404), and
 * `"VALIDATION_FAILED"` (422) for a reason shorter than the contract accepts.
 */
export async function cancelDeadline(id: string, input: DeadlineCancel): Promise<DeadlineSummary> {
  const body = await apiClient.post<unknown>(`/deadlines/${id}/cancel`, serialize(input));
  return deadlineSummarySchema.parse(body);
}

/**
 * Moves a deadline to a new date. A first-class operation rather than a field
 * update: the service records the previous `dueAt`, the new one, and the reason
 * in the audit history, because no column preserves the old value. The deadline
 * stays `PENDING` — rescheduling is not a way to settle one.
 *
 * Throws the same codes as `cancelDeadline`.
 */
export async function rescheduleDeadline(
  id: string,
  input: DeadlineReschedule,
): Promise<DeadlineSummary> {
  const body = await apiClient.post<unknown>(`/deadlines/${id}/reschedule`, serialize(input));
  return deadlineSummarySchema.parse(body);
}

/**
 * Independent verification of a critical date by a SECOND member. Takes no
 * body: `verifiedAt`/`verifiedBy` are stamped from the session and the clock,
 * and it needs `deadline.verify` rather than `deadline.manage`.
 *
 * Throws `ApiError` with `code: "CONFLICT"` (409) carrying `errors[0].code =
 * "DEADLINE_ALREADY_VERIFIED"` for a second verification — who actually checked
 * the date is never overwritten — or `"DEADLINE_ALREADY_SETTLED"` for a settled
 * deadline, and `"RESOURCE_NOT_FOUND"` (404) when it is unreachable.
 */
export async function verifyDeadline(id: string): Promise<DeadlineSummary> {
  const body = await apiClient.post<unknown>(`/deadlines/${id}/verify`);
  return deadlineSummarySchema.parse(body);
}

export { DEADLINE_PAGE_SIZE_DEFAULT };
