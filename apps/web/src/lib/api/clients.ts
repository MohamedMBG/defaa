import {
  CLIENT_PAGE_SIZE_DEFAULT,
  clientStatusSchema,
  partyTypeSchema,
  type ClientStatus,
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

export { CLIENT_PAGE_SIZE_DEFAULT };
