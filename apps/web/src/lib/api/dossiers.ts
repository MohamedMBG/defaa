import {
  DOSSIER_PAGE_SIZE_DEFAULT,
  dossierAccessEffectSchema,
  dossierCategorySchema,
  dossierStageSchema,
  dossierStatusSchema,
  type DossierCategory,
  type DossierCreate,
  type DossierStage,
  type DossierStatus,
  type DossierUpdate,
  type DossierAccessRuleCreate,
  type DossierAccessRuleUpdate,
} from "@defaa/contracts";
import { z } from "zod";

import { apiClient } from "./client";

/**
 * Response shape for `GET /api/v1/dossiers`, validated against the actual
 * `DossierSummary` returned by `DossierService.list` — no client identity or
 * responsible-member fields, since the endpoint does not return them.
 */
const dossierSummarySchema = z.object({
  id: z.string().uuid(),
  internalReference: z.string(),
  courtReference: z.string().nullable(),
  title: z.string(),
  category: dossierCategorySchema,
  stage: dossierStageSchema,
  status: dossierStatusSchema,
  court: z.string().nullable(),
  city: z.string().nullable(),
  chamber: z.string().nullable(),
  openedAt: z.coerce.date().nullable(),
  nextActionText: z.string().nullable(),
  nextActionAt: z.coerce.date().nullable(),
  isRestricted: z.boolean(),
  notes: z.string().nullable(),
});

export type DossierSummary = z.infer<typeof dossierSummarySchema>;

const accessRuleSummarySchema = z.object({
  id: z.string().uuid(),
  dossierId: z.string().uuid(),
  membershipId: z.string().uuid(),
  effect: dossierAccessEffectSchema,
  reason: z.string().nullable(),
  validFrom: z.coerce.date().nullable(),
  validUntil: z.coerce.date().nullable(),
  createdAt: z.coerce.date(),
  isEffective: z.boolean(),
});

export type DossierAccessRuleSummary = z.infer<typeof accessRuleSummarySchema>;

const dossierPageSchema = z.object({
  items: z.array(dossierSummarySchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});

export type DossierPage = z.infer<typeof dossierPageSchema>;

export interface DossierListParams {
  search?: string;
  status?: DossierStatus;
  category?: DossierCategory;
  stage?: DossierStage;
  includeArchived?: boolean;
  page: number;
  pageSize: number;
}

function buildQuery(params: DossierListParams): string {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  if (params.status) query.set("status", params.status);
  if (params.category) query.set("category", params.category);
  if (params.stage) query.set("stage", params.stage);
  if (params.includeArchived) query.set("includeArchived", "true");
  query.set("page", String(params.page));
  query.set("pageSize", String(params.pageSize));
  return query.toString();
}

/** Server-side filtered, paginated dossier list. Never fetches then filters client-side. */
export async function listDossiers(
  params: DossierListParams,
  signal?: AbortSignal,
): Promise<DossierPage> {
  const body = await apiClient.get<unknown>(`/dossiers?${buildQuery(params)}`, signal);
  return dossierPageSchema.parse(body);
}

/** A single dossier. Throws `ApiError` with `code: "RESOURCE_NOT_FOUND"` (404) for an
 * id that does not exist or is not accessible to the caller — the two are
 * deliberately indistinguishable (AGENTS.md §2). */
export async function getDossier(id: string, signal?: AbortSignal): Promise<DossierSummary> {
  const body = await apiClient.get<unknown>(`/dossiers/${id}`, signal);
  return dossierSummarySchema.parse(body);
}

/**
 * Dates cross the wire as ISO strings. `dossierCreateSchema` and
 * `dossierUpdateSchema` coerce them back server-side, and sending a `Date`
 * directly would serialise to the same string anyway — this makes that explicit
 * rather than relying on `JSON.stringify`.
 */
function serialize<T extends Record<string, unknown>>(input: T): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => [
      key,
      value instanceof Date ? value.toISOString() : value,
    ]),
  );
}

/**
 * Creates a dossier.
 *
 * The payload is typed by `DossierCreate` from `@defaa/contracts` — the
 * very schema the API parses it with — so a field the API would reject cannot be
 * sent by accident, and `cabinetId`, `version`, or the archive columns cannot be
 * mass-assigned from here.
 *
 * Throws `ApiError` with `code: "CONFLICT"` (409) when another dossier in the
 * cabinet already uses the internal reference, and `"VALIDATION_FAILED"` (422)
 * with `fieldErrors` for anything the schema refuses. Marking a new dossier
 * confidential additionally needs `dossier.restrict`, refused as
 * `"AUTHORIZATION_DENIED"` (403).
 */
export async function createDossier(input: DossierCreate): Promise<DossierSummary> {
  const body = await apiClient.post<unknown>("/dossiers", serialize(input));
  return dossierSummarySchema.parse(body);
}

/**
 * Applies a partial update and returns the stored dossier, so a caller refreshes
 * from what the server actually wrote rather than from what it sent.
 *
 * The same conflict and validation codes as `createDossier` apply. There is no
 * client-supplied version: `version` is bumped server-side and the update schema
 * does not accept one, so this is a last-write-wins update by design.
 */
export async function updateDossier(id: string, update: DossierUpdate): Promise<DossierSummary> {
  const body = await apiClient.patch<unknown>(`/dossiers/${id}`, serialize(update));
  return dossierSummarySchema.parse(body);
}

/**
 * Archives a dossier — the only removal the API offers. A law firm does not
 * hard-delete a file it is required to keep, so `DELETE /dossiers/:id` is a
 * soft archive: the row, its parties, and its access rules survive and the
 * dossier drops out of the default list. Answers 204 with no body, and is
 * idempotent — archiving an already-archived dossier changes nothing.
 *
 * Needs `dossier.archive`; without it the API answers
 * `"AUTHORIZATION_DENIED"` (403). An id that does not exist or is not visible
 * to the caller is `"RESOURCE_NOT_FOUND"` (404) — the two are deliberately
 * indistinguishable (AGENTS.md §2).
 */
export async function archiveDossier(id: string): Promise<void> {
  await apiClient.delete<void>(`/dossiers/${id}`);
}

/** Explicit, audited ALLOW/DENY exceptions for one dossier. The server returns
 * 404 for a dossier the caller cannot open, so this list never discovers a
 * confidential file by id. */
export async function listDossierAccessRules(
  dossierId: string,
  signal?: AbortSignal,
): Promise<DossierAccessRuleSummary[]> {
  const body = await apiClient.get<unknown>(`/dossiers/${dossierId}/access-rules`, signal);
  return z.array(accessRuleSummarySchema).parse(body);
}

export async function createDossierAccessRule(
  dossierId: string,
  input: DossierAccessRuleCreate,
): Promise<DossierAccessRuleSummary> {
  const body = await apiClient.post<unknown>(`/dossiers/${dossierId}/access-rules`, input);
  return accessRuleSummarySchema.parse(body);
}

export async function updateDossierAccessRule(
  dossierId: string,
  ruleId: string,
  input: DossierAccessRuleUpdate,
): Promise<DossierAccessRuleSummary> {
  const body = await apiClient.patch<unknown>(
    `/dossiers/${dossierId}/access-rules/${ruleId}`,
    input,
  );
  return accessRuleSummarySchema.parse(body);
}

export async function revokeDossierAccessRule(dossierId: string, ruleId: string): Promise<void> {
  await apiClient.delete<void>(`/dossiers/${dossierId}/access-rules/${ruleId}`);
}

const dossierAssignmentSchema = z.object({
  id: z.string().uuid(),
  dossierId: z.string().uuid(),
  membershipId: z.string().uuid(),
  createdAt: z.coerce.date(),
});

export type DossierAssignment = z.infer<typeof dossierAssignmentSchema>;

/** List team members assigned to this dossier. */
export async function listDossierAssignments(
  dossierId: string,
  signal?: AbortSignal,
): Promise<DossierAssignment[]> {
  const body = await apiClient.get<unknown>(`/dossiers/${dossierId}/assignments`, signal);
  return z.array(dossierAssignmentSchema).parse(body);
}

/** Assigns a team member to this dossier. */
export async function assignDossierMember(
  dossierId: string,
  membershipId: string,
): Promise<DossierAssignment> {
  const body = await apiClient.post<unknown>(`/dossiers/${dossierId}/assignments`, {
    membershipId,
  });
  return dossierAssignmentSchema.parse(body);
}

/** Removes a team member's assignment from this dossier. */
export async function unassignDossierMember(
  dossierId: string,
  membershipId: string,
): Promise<void> {
  await apiClient.delete<void>(`/dossiers/${dossierId}/assignments/${membershipId}`);
}

export { DOSSIER_PAGE_SIZE_DEFAULT };
