import {
  PARTY_PAGE_SIZE_DEFAULT,
  clientStatusSchema,
  partyRoleSchema,
  partyTypeSchema,
  type CasePartyCreate,
  type CasePartyUpdate,
  type PartyCreate,
  type PartyDuplicateSignal,
  type PartyType,
  type PartyUpdate,
} from "@defaa/contracts";
import { z } from "zod";

import { apiClient } from "./client";

/**
 * Response shapes for the الأطراف endpoints. No response schema is shared via
 * `@defaa/contracts` (only the request-side query/write schemas are),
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
  /**
   * The party's current representation relationship (ADR 0013): `null` when
   * the cabinet does not represent them, and absent altogether for a member
   * without `client.view` — whether the firm represents someone is client
   * data, not party identity, so the API omits it rather than answering "no".
   */
  client: z
    .object({
      id: z.string().uuid(),
      status: clientStatusSchema,
      reference: z.string().nullable(),
    })
    .nullable()
    .optional(),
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

/**
 * The envelope `POST /parties` returns. Unlike every other write endpoint —
 * whose controller unwraps the service outcome to a bare resource — party
 * creation returns the new party alongside advisory duplicate hints, because a
 * name is not unique and a matching identifier is a signal for a human to merge,
 * never a reason to reject the record (see `PartyDuplicateSignal`).
 */
const partyDuplicateSignalSchema = z.object({
  partyId: z.string().uuid(),
  reason: z.enum(["NATIONAL_ID", "REGISTRATION_NUMBER", "ICE", "NORMALIZED_NAME"]),
}) satisfies z.ZodType<PartyDuplicateSignal>;

const createPartyResultSchema = z.object({
  status: z.literal("OK"),
  party: partySummarySchema,
  duplicates: z.array(partyDuplicateSignalSchema),
});

export interface CreatePartyResult {
  party: PartySummary;
  duplicates: PartyDuplicateSignal[];
}

export interface PartyListParams {
  search?: string;
  type?: PartyType;
  /**
   * `true` keeps only parties the cabinet represents, `false` everyone else.
   * The API requires `client.view` for it, so callers send it only for such a
   * member.
   */
  isClient?: boolean;
  page: number;
  pageSize: number;
}

function buildQuery(params: PartyListParams): string {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  if (params.type) query.set("type", params.type);
  if (params.isClient !== undefined) query.set("isClient", String(params.isClient));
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

/**
 * Records a new party — an identity, not a relationship.
 *
 * Identifiers are validated by type server-side: a PERSON may carry a CIN and
 * nothing else, a COMPANY/ORGANIZATION an RC, an ICE, and a legal
 * representative. Sending the wrong one for the type is a 422 rather than
 * silently stored noise, so the form must not offer it.
 *
 * Throws `ApiError` with `code: "CONFLICT"` (409) when the cabinet already
 * has a party with the same identifier, and `"VALIDATION_FAILED"` (422) with
 * `fieldErrors` for anything the schema refuses.
 */
export async function createParty(input: PartyCreate): Promise<PartySummary> {
  const body = await apiClient.post<unknown>("/parties", input);
  // `POST /parties` returns an envelope with advisory duplicate signals. The
  // create-client flow only needs the newly created identity, so unwrap the
  // response here instead of making every caller know the transport shape.
  return createPartyResultSchema.parse(body).party;
}

/** Updates party identity fields. The API keeps the party type immutable. */
export async function updateParty(id: string, input: PartyUpdate): Promise<PartySummary> {
  const body = await apiClient.patch<unknown>(`/parties/${id}`, input);
  return partySummarySchema.parse(body);
}

/**
 * Links an existing party to a dossier with a case-specific role — الطرف, not
 * الموكل. The party must already exist: identity is `createParty`, involvement
 * is this, and keeping them apart is what lets the same person be a party in one
 * file and this cabinet's client in another without a duplicate identity row.
 *
 * `isFirmClient` is part of `casePartyCreateSchema` and marks موكل المكتب; the
 * الأطراف screens send `false`, because naming the firm's client is a client
 * operation (`POST /clients/:id/dossiers`), not a party one.
 *
 * The response is the bare `CaseParty` — the party's name is not on it, so
 * callers refetch the dossier's party list rather than assuming a shape the
 * endpoint does not return. Throws `ApiError` with `"RESOURCE_NOT_FOUND"` (404)
 * for a dossier or party the caller cannot reach — deliberately the same answer
 * for both — and `"VALIDATION_FAILED"` (422) with `fieldErrors` otherwise.
 */
export async function linkDossierParty(
  dossierId: string,
  input: CasePartyCreate,
): Promise<CaseParty> {
  const body = await apiClient.post<unknown>(`/dossiers/${dossierId}/parties`, input);
  return casePartySchema.parse(body);
}

/** Updates a party's involvement in a dossier (role, firm-client flag, notes). */
export async function updateDossierParty(
  dossierId: string,
  casePartyId: string,
  input: CasePartyUpdate,
): Promise<CaseParty> {
  const body = await apiClient.patch<unknown>(
    `/dossiers/${dossierId}/parties/${casePartyId}`,
    input,
  );
  return casePartySchema.parse(body);
}

/**
 * Removes a party from a dossier.
 *
 * This only unlinks the representation in this dossier; the party identity
 * record survives.
 */
export async function unlinkDossierParty(dossierId: string, casePartyId: string): Promise<void> {
  await apiClient.delete<void>(`/dossiers/${dossierId}/parties/${casePartyId}`);
}

export { PARTY_PAGE_SIZE_DEFAULT };
