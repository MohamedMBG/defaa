import {
  DOSSIER_PAGE_SIZE_DEFAULT,
  dossierCategorySchema,
  dossierStageSchema,
  dossierStatusSchema,
  type DossierCategory,
  type DossierStage,
  type DossierStatus,
} from "@dossier-calm/contracts";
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

export { DOSSIER_PAGE_SIZE_DEFAULT };
