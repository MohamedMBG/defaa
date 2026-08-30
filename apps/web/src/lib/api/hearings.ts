import {
  HEARING_PAGE_SIZE_DEFAULT,
  hearingPurposeSchema,
  hearingStatusSchema,
  type HearingCreate,
  type HearingResult,
  type HearingStatus,
  type HearingUpdate,
} from "@dossier-calm/contracts";
import { z } from "zod";

import { apiClient } from "./client";

/**
 * Response shapes for the الجلسات endpoints.
 *
 * No response schema is shared through `@dossier-calm/contracts` (only the
 * request-side query and write schemas are), so the shape below is validated
 * against the actual `HearingSummary` returned by `HearingService` in
 * `apps/api` — the explicit field list documented in `docs/api/README.md`, with
 * no actor column (`createdBy`, `updatedBy`, `resultRecordedBy`,
 * `cancelledBy`), no `cabinetId`, and no `version`. A field the endpoint does
 * not return is a field this app must not invent.
 */
const hearingSummarySchema = z.object({
  id: z.string().uuid(),
  dossierId: z.string().uuid(),
  scheduledAt: z.coerce.date(),
  purpose: hearingPurposeSchema,
  purposeLabel: z.string().nullable(),
  status: hearingStatusSchema,
  court: z.string().nullable(),
  chamber: z.string().nullable(),
  courtroom: z.string().nullable(),
  judgePanel: z.string().nullable(),
  notes: z.string().nullable(),
  result: z.string().nullable(),
  resultRecordedAt: z.coerce.date().nullable(),
  nextHearingId: z.string().uuid().nullable(),
  cancelledAt: z.coerce.date().nullable(),
  cancelReason: z.string().nullable(),
});

export type HearingSummary = z.infer<typeof hearingSummarySchema>;

const hearingPageSchema = z.object({
  items: z.array(hearingSummarySchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});

export type HearingPage = z.infer<typeof hearingPageSchema>;

/**
 * The calendar window plus the ordinary filters. `from` is INCLUSIVE and `to`
 * is EXCLUSIVE, matching `hearingListQuerySchema`: a week is
 * `[Monday 00:00, next Monday 00:00)`, so a sitting at midnight belongs to
 * exactly one week and never to both.
 */
export interface HearingListParams {
  from?: Date;
  to?: Date;
  dossierId?: string;
  status?: HearingStatus;
  page: number;
  pageSize: number;
}

function buildQuery(params: HearingListParams): string {
  const query = new URLSearchParams();
  if (params.from) query.set("from", params.from.toISOString());
  if (params.to) query.set("to", params.to.toISOString());
  if (params.dossierId) query.set("dossierId", params.dossierId);
  if (params.status) query.set("status", params.status);
  query.set("page", String(params.page));
  query.set("pageSize", String(params.pageSize));
  return query.toString();
}

/**
 * Server-side filtered, paginated hearing list, ordered by `scheduledAt`
 * ascending. The rows and `total` are computed over exactly the files the
 * caller may open, so a denied dossier contributes no calendar cell and no
 * count (AGENTS.md §4).
 *
 * Throws `ApiError` with `code: "AUTHORIZATION_DENIED"` (403) without
 * `hearing.view`, and `"VALIDATION_FAILED"` (422) when the range is inverted or
 * `pageSize` exceeds the cap.
 */
export async function listHearings(
  params: HearingListParams,
  signal?: AbortSignal,
): Promise<HearingPage> {
  const body = await apiClient.get<unknown>(`/hearings?${buildQuery(params)}`, signal);
  return hearingPageSchema.parse(body);
}

/**
 * The hearings of ONE dossier. The path wins over any `dossierId` in the query,
 * so it is not sent.
 *
 * Throws `ApiError` with `code: "RESOURCE_NOT_FOUND"` (404) for a dossier that
 * does not exist or that the caller may not open — the two are deliberately
 * indistinguishable (AGENTS.md §2).
 */
export async function listDossierHearings(
  dossierId: string,
  params: Omit<HearingListParams, "dossierId">,
  signal?: AbortSignal,
): Promise<HearingPage> {
  const body = await apiClient.get<unknown>(
    `/dossiers/${dossierId}/hearings?${buildQuery(params)}`,
    signal,
  );
  return hearingPageSchema.parse(body);
}

/**
 * A single hearing. Throws `ApiError` with `code: "RESOURCE_NOT_FOUND"` (404)
 * for an id that does not exist, sits in another cabinet, or belongs to a file
 * the caller may not open.
 */
export async function getHearing(id: string, signal?: AbortSignal): Promise<HearingSummary> {
  const body = await apiClient.get<unknown>(`/hearings/${id}`, signal);
  return hearingSummarySchema.parse(body);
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

/** `POST /hearings` carries the dossier in the body beside the create fields. */
export type HearingCreateInput = HearingCreate & { dossierId: string };

/**
 * Schedules a hearing. A new hearing is always `SCHEDULED`: the payload is
 * typed by `HearingCreate` from `@dossier-calm/contracts` — the very schema the
 * API parses it with — so a status, a result, a cabinet, or a version cannot be
 * mass-assigned from here.
 *
 * Throws `ApiError` with `code: "AUTHORIZATION_DENIED"` (403) without
 * `hearing.manage`, `"RESOURCE_NOT_FOUND"` (404) for an unreachable dossier,
 * and `"VALIDATION_FAILED"` (422) — `errors[0].code =
 * "PURPOSE_LABEL_NOT_ALLOWED"` when a free-text label accompanies a named
 * purpose.
 */
export async function createHearing(input: HearingCreateInput): Promise<HearingSummary> {
  const body = await apiClient.post<unknown>("/hearings", serialize(input));
  return hearingSummarySchema.parse(body);
}

/**
 * Corrects the DETAILS of a hearing that has not been settled yet and returns
 * the stored row, so a caller refreshes from what the server actually wrote.
 *
 * `HearingUpdate` cannot reach the outcome: `status`, `result`,
 * `resultRecordedAt`, and `nextHearingId` are absent from the update schema and
 * belong to `recordHearingResult`.
 *
 * Throws `ApiError` with `code: "CONFLICT"` (409) carrying `errors[0].code =
 * "HEARING_ALREADY_SETTLED"` when the hearing already has an outcome,
 * `"RESOURCE_NOT_FOUND"` (404) when it is unreachable, and
 * `"VALIDATION_FAILED"` (422) with `"PURPOSE_LABEL_NOT_ALLOWED"`.
 */
export async function updateHearing(id: string, update: HearingUpdate): Promise<HearingSummary> {
  const body = await apiClient.patch<unknown>(`/hearings/${id}`, serialize(update));
  return hearingSummarySchema.parse(body);
}

const hearingResultResponseSchema = z.object({
  hearing: hearingSummarySchema,
  /** `null` when the outcome scheduled no follow-up sitting. */
  followUpHearing: hearingSummarySchema.nullable(),
});

export type HearingResultResponse = z.infer<typeof hearingResultResponseSchema>;

/**
 * The whole post-hearing workflow, collected once and applied atomically
 * (AGENTS.md §4): the sitting is settled, the follow-up is scheduled and linked
 * through `nextHearingId`, and the dossier's explicit next action is updated —
 * all of it lands or none of it does.
 *
 * Needs `hearing.record_result`, which is not `hearing.manage`.
 *
 * Throws `ApiError` with `code: "CONFLICT"` (409) carrying `errors[0].code =
 * "HEARING_ALREADY_SETTLED"` when an outcome was already recorded — a second
 * outcome is refused, never silently overwritten — `"RESOURCE_NOT_FOUND"` (404)
 * when the hearing is unreachable, and `"VALIDATION_FAILED"` (422) when a
 * cancellation carries no reason or schedules a follow-up.
 */
export async function recordHearingResult(
  id: string,
  input: HearingResult,
): Promise<HearingResultResponse> {
  const body = await apiClient.post<unknown>(`/hearings/${id}/result`, serialize(input));
  return hearingResultResponseSchema.parse(body);
}

export { HEARING_PAGE_SIZE_DEFAULT };
