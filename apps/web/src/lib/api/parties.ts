import {
  PARTY_PAGE_SIZE_DEFAULT,
  partyRoleSchema,
  partyTypeSchema,
  type PartyType,
} from "@dossier-calm/contracts";
import { z } from "zod";

import { apiClient } from "./client";

/**
 * Response shapes for the الأطراف endpoints. No response schema is shared via
 * `@dossier-calm/contracts` (only the request-side query/write schemas are),
 * so the shapes here are validated against the actual `PartySummary`/
 * `PartyDetail`/`CasePartySummary` returned by `PartyService`/
 * `CasePartyService` in `apps/api` — never a fabricated field.
 */
const partySummarySchema = z.object({
  id: z.string().uuid(),
  type: partyTypeSchema,
  displayName: z.string(),
  nationalId: z.string().nullable(),
  registrationNumber: z.string().nullable(),
  iceNumber: z.string().nullable(),
  legalRepresentative: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  addressLine: z.string().nullable(),
  city: z.string().nullable(),
  notes: z.string().nullable(),
});

export type PartySummary = z.infer<typeof partySummarySchema>;

const partyPageSchema = z.object({
  items: z.array(partySummarySchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});

export type PartyPage = z.infer<typeof partyPageSchema>;

/** A party's involvement in one dossier — the caller's own accessible set only. */
const casePartySchema = z.object({
  id: z.string().uuid(),
  dossierId: z.string().uuid(),
  partyId: z.string().uuid(),
  role: partyRoleSchema,
  roleLabel: z.string().nullable(),
  isFirmClient: z.boolean(),
  notes: z.string().nullable(),
});

export type CaseParty = z.infer<typeof casePartySchema>;

/**
 * Party identity plus ONLY the dossiers the caller may access (AGENTS.md §2).
 * The API never discloses a case-party link the caller cannot open, so this
 * list is already the disclosure boundary — nothing here is re-filtered
 * client-side.
 */
const partyDetailSchema = partySummarySchema.extend({
  caseParties: z.array(casePartySchema),
});

export type PartyDetail = z.infer<typeof partyDetailSchema>;

/**
 * A dossier's CaseParty row as `GET /dossiers/:dossierId/parties` returns it:
 * flattened with the party's `displayName`/`type`, never a nested Party
 * object.
 */
const dossierCasePartySchema = casePartySchema.extend({
  displayName: z.string(),
  type: partyTypeSchema,
});

export type DossierCaseParty = z.infer<typeof dossierCasePartySchema>;

export interface PartyListParams {
  search?: string;
  type?: PartyType;
  page: number;
  pageSize: number;
}

function buildQuery(params: PartyListParams): string {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  if (params.type) query.set("type", params.type);
  query.set("page", String(params.page));
  query.set("pageSize", String(params.pageSize));
  return query.toString();
}

/** Server-side filtered, paginated party search. Never fetches then filters client-side. */
export async function listParties(
  params: PartyListParams,
  signal?: AbortSignal,
): Promise<PartyPage> {
  const body = await apiClient.get<unknown>(`/parties?${buildQuery(params)}`, signal);
  return partyPageSchema.parse(body);
}

/**
 * A single party. Throws `ApiError` with `code: "RESOURCE_NOT_FOUND"` (404)
 * for an id that does not exist or is not accessible to the caller — the two
 * are deliberately indistinguishable (AGENTS.md §2).
 */
export async function getParty(id: string, signal?: AbortSignal): Promise<PartyDetail> {
  const body = await apiClient.get<unknown>(`/parties/${id}`, signal);
  return partyDetailSchema.parse(body);
}

/**
 * A dossier's parties. The server response is already access-filtered — an
 * inaccessible dossier surfaces as the same `RESOURCE_NOT_FOUND` a missing one
 * would, never a distinguishing 403 (AGENTS.md §2).
 */
export async function listDossierParties(
  dossierId: string,
  signal?: AbortSignal,
): Promise<DossierCaseParty[]> {
  const body = await apiClient.get<unknown>(`/dossiers/${dossierId}/parties`, signal);
  return z.array(dossierCasePartySchema).parse(body);
}

export { PARTY_PAGE_SIZE_DEFAULT };
