import { Controller, Get, Query, Req } from "@nestjs/common";
import { z } from "zod";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { ReportsService, type ReportsContext, type ReportsOverview } from "./reports.service.js";

const reportDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  });
const reportPeriod = z
  .object({ from: reportDate.optional(), to: reportDate.optional() })
  .strict()
  .refine((value) => !value.from || !value.to || value.from <= value.to, { path: ["to"] });

@Controller("reports")
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get("overview")
  @RequirePermission("report.view")
  overview(@Req() request: TenantRequest, @Query() query: unknown): Promise<ReportsOverview> {
    const parsed = reportPeriod.safeParse(query ?? {});
    if (!parsed.success) {
      throw new ProblemDetailsException({
        status: 422,
        code: "VALIDATION_FAILED",
        title: "Validation failed",
        detail: "The report period is invalid.",
        requestId: resolveRequestId(request),
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          code: "INVALID",
          messageKey: "validation.invalid",
        })),
      });
    }
    const context: ReportsContext = {
      cabinetId: request.cabinetId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
    };
    return this.reports.overview(context, parsed.data);
  }
}
