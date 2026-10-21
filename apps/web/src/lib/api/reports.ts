import { dossierCategorySchema } from "@defaa/contracts";
import { partyTypeSchema } from "@defaa/contracts";
import { z } from "zod";

import { apiClient } from "./client";

const reportsOverviewSchema = z.object({
  dossiers: z
    .object({
      total: z.number().int().nonnegative(),
      byCategory: z.array(
        z.object({ category: dossierCategorySchema, count: z.number().int().nonnegative() }),
      ),
      byCity: z.array(
        z.object({ city: z.string().nullable(), count: z.number().int().nonnegative() }),
      ),
      cityLimit: z.number().int().positive(),
    })
    .nullable(),
  clients: z
    .object({
      total: z.number().int().nonnegative(),
      byType: z.array(z.object({ type: partyTypeSchema, count: z.number().int().nonnegative() })),
    })
    .nullable(),
});

export type ReportsOverview = z.infer<typeof reportsOverviewSchema>;

export type ReportPeriod = { from?: string; to?: string };

export async function getReportsOverview(
  period: ReportPeriod = {},
  signal?: AbortSignal,
): Promise<ReportsOverview> {
  const params = new URLSearchParams();
  if (period.from) params.set("from", period.from);
  if (period.to) params.set("to", period.to);
  const suffix = params.size ? `?${params}` : "";
  const body = await apiClient.get<unknown>(`/reports/overview${suffix}`, signal);
  return reportsOverviewSchema.parse(body);
}
