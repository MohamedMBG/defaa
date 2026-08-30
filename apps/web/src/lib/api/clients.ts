import {
  CLIENT_PAGE_SIZE_DEFAULT,
  clientStatusSchema,
  dossierStageSchema,
  dossierStatusSchema,
  partyRoleSchema,
  partyTypeSchema,
  type ClientCreate,
  type ClientDossierLink,
  type ClientStatus,
  type ClientUpdate,
} from "@dossier-calm/contracts";
import { z } from "zod";

import { apiClient } from "./client";

/**
 * Response shapes for `GET /api/v1/clients`. No response schema is shared via
 * `@dossier-calm/contracts` (only the request-side query schema is), so the
 * shape is validated here against the actual `ClientPage`/`ClientSummary`
 * returned by `ClientService.list` — never fabricated fields like a balance or
 * a dossier count, which the endpoint does not return.
 */
const clientSummarySchema = z.object({
  id: z.string().uuid(),
  partyId: z.string().uuid(),
  reference: z.string().nullable(),
  status: clientStatusSchema,
  clientSince: z.coerce.date().nullable(),
  notes: z.string().nullable(),
  archivedAt: z.coerce.date().nullable(),
  displayName: z.string(),
  partyType: partyTypeSchema,
});

export type ClientSummary = z.infer<typeof clientSummarySchema>;

const clientPageSchema = z.object({
  items: z.array(clientSummarySchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});

export type ClientPage = z.infer<typeof clientPageSchema>;

export interface ClientListParams {
  search?: string;
  status?: ClientStatus;
  includeArchived?: boolean;
  page: number;
  pageSize: number;
}

function buildQuery(params: ClientListParams): string {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  if (params.status) query.set("status", params.status);
  if (params.includeArchived) query.set("includeArchived", "true");
  query.set("page", String(params.page));
  query.set("pageSize", String(params.pageSize));
  return query.toString();
}

/** Server-side filtered, paginated client list. Never fetches then filters client-side. */
export async function listClients(
  params: ClientListParams,
  signal?: AbortSignal,
): Promise<ClientPage> {
  const body = await apiClient.get<unknown>(`/clients?${buildQuery(params)}`, signal);
  return clientPageSchema.parse(body);
}

/**
 * One dossier this client is the firm's client in, as `ClientService` returns
 * it. `role` is the client's legal role in THAT file (مدعي، مدعى عليه…), not a
 * property of the client, and `roleLabel` is free text only meaningful with
 * `OTHER` — the API enforces that pairing.
 */
const clientDossierSchema = z.object({
  dossierId: z.string().uuid(),
  casePartyId: z.string().uuid(),
  internalReference: z.string(),
  title: z.string(),
  status: dossierStatusSchema,
  stage: dossierStageSchema,
  role: partyRoleSchema,
  roleLabel: z.string().nullable(),
});

export type ClientDossier = z.infer<typeof clientDossierSchema>;

/**
 * `GET /api/v1/clients/:id`. Extends the summary with the client's dossiers —
 * and ONLY the ones the caller may open. A client may be involved in files this
 * member cannot reach; the API omits those rows, so any count derived from this
 * array is already the honest one and must not be "corrected" client-side.
 */
const clientDetailSchema = clientSummarySchema.extend({
  dossiers: z.array(clientDossierSchema),
});

export type ClientDetail = z.infer<typeof clientDetailSchema>;

/** One client by id. A client in another cabinet is a 404, like one that never existed. */
export async function getClient(id: string, signal?: AbortSignal): Promise<ClientDetail> {
  const body = await apiClient.get<unknown>(`/clients/${id}`, signal);
  return clientDetailSchema.parse(body);
}

/**
 * One الموكل of a dossier, as `GET /api/v1/dossiers/:dossierId/clients` returns
 * it (`ClientService.listForDossier`).
 *
 * The row is a `CaseParty` flagged `isFirmClient` — the single source of truth
 * for موكل المكتب (ADR 0009) — joined to the party's name and, when the party is
 * also registered as a client of the cabinet, to that registration. A party
 * flagged موكل المكتب with no registration is a real state and arrives with
 * `clientId: null`, so the caller links to the identity instead of a client card
 * rather than hiding the row.
 */
const dossierClientSchema = z.object({
  clientId: z.string().uuid().nullable(),
  partyId: z.string().uuid(),
  casePartyId: z.string().uuid(),
  displayName: z.string(),
  partyType: partyTypeSchema,
  role: partyRoleSchema,
  roleLabel: z.string().nullable(),
  reference: z.string().nullable(),
  status: clientStatusSchema.nullable(),
});

export type DossierClient = z.infer<typeof dossierClientSchema>;

/**
 * The clients the firm represents in one dossier. Needs `client.view` AND
 * access to the dossier; an inaccessible file is the same 404 a missing one
 * would be, never a distinguishing 403 (AGENTS.md §2).
 */
export async function listDossierClients(
  dossierId: string,
  signal?: AbortSignal,
): Promise<DossierClient[]> {
  const body = await apiClient.get<unknown>(`/dossiers/${dossierId}/clients`, signal);
  return z.array(dossierClientSchema).parse(body);
}

/**
 * Registers a party as a client of the cabinet.
 *
 * A client is a representation relationship, never an identity (ADR 0013): the
 * party must already exist, and its name, CIN, RC, ICE, phone, and address are
 * not sent here — correcting any of those is a party update. Create the party
 * first (`createParty`) when the person or company is new to the cabinet.
 *
 * Throws `ApiError` with `code: "CONFLICT"` (409) when the reference is
 * already used by another client of the cabinet or the party is already
 * registered, and `"VALIDATION_FAILED"` (422) with `fieldErrors` for
 * anything the schema refuses.
 */
export async function createClient(input: ClientCreate): Promise<ClientSummary> {
  const body = await apiClient.post<unknown>("/clients", serialize(input));
  return clientSummarySchema.parse(body);
}

/**
 * Updates the representation relationship — reference, status, since-date, and
 * relationship notes. It cannot reach the party's identity (that is
 * `updateParty`), the party link, or the archive fields; `clientUpdateSchema`
 * omits them and rejects anything extra.
 *
 * The API answers the stored summary, so a caller refreshes from what the
 * server actually wrote. Throws `ApiError` with `code: "CONFLICT"` (409) when
 * the reference is already used by another client of the cabinet,
 * `"VALIDATION_FAILED"` (422) with `fieldErrors` for anything the schema
 * refuses, and `"RESOURCE_NOT_FOUND"` (404) for a client another cabinet holds
 * or that does not exist.
 */
export async function updateClient(id: string, update: ClientUpdate): Promise<ClientSummary> {
  const body = await apiClient.patch<unknown>(`/clients/${id}`, serialize(update));
  return clientSummarySchema.parse(body);
}

/**
 * Archives the client — the only removal the API offers. A firm keeps the
 * record of who it represented, so `DELETE /clients/:id` is a soft archive: the
 * row, the party, and every past `isFirmClient` flag survive and the client
 * drops out of the default list. Answers 204 with no body and is idempotent.
 *
 * Needs `client.archive`; without it the API answers `"AUTHORIZATION_DENIED"`
 * (403). A client that does not exist or is not visible to the caller is the
 * same `"RESOURCE_NOT_FOUND"` (404) a missing one would be (AGENTS.md §2).
 */
export async function archiveClient(id: string): Promise<void> {
  await apiClient.delete<void>(`/clients/${id}`);
}

/**
 * Records that the firm acts for this client in one dossier.
 *
 * The write lands on `CaseParty.isFirmClient` — the single source of truth for
 * موكل المكتب (ADR 0009) — which is why a legal role is required: a client is
 * the مدعي or the مدعى عليه in the matter, never merely "attached" to it. The
 * response is the linked dossier as the client card lists it.
 *
 * Guarded by `client.update` AND access to the dossier itself — holding the
 * permission never opens a file the caller cannot reach. Throws `ApiError` with
 * `"CONFLICT"` (409) when the client is already the firm's client in that
 * dossier or is archived, `"VALIDATION_FAILED"` (422) with `fieldErrors`
 * otherwise, and `"RESOURCE_NOT_FOUND"` (404) for an unknown client or an
 * unreachable dossier — the two are deliberately indistinguishable.
 */
export async function attachClientDossier(
  id: string,
  input: ClientDossierLink,
): Promise<ClientDossier> {
  const body = await apiClient.post<unknown>(`/clients/${id}/dossiers`, input);
  return clientDossierSchema.parse(body);
}

/**
 * Removes the firm-client designation for this client in one dossier — the
 * mirror of `attachClientDossier`. The dossier and the party survive; only the
 * `isFirmClient` flag on the link is cleared. Answers 204 with no body.
 *
 * Needs `client.update` and access to the dossier. A client or dossier the
 * caller cannot reach is `"RESOURCE_NOT_FOUND"` (404).
 */
export async function unlinkClientDossier(id: string, dossierId: string): Promise<void> {
  await apiClient.delete<void>(`/clients/${id}/dossiers/${dossierId}`);
}

/**
 * Dates cross the wire as ISO strings; `clientCreateSchema` coerces them back
 * server-side. Making that explicit beats relying on `JSON.stringify`.
 */
function serialize<T extends Record<string, unknown>>(input: T): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => [
      key,
      value instanceof Date ? value.toISOString() : value,
    ]),
  );
}

export { CLIENT_PAGE_SIZE_DEFAULT };
