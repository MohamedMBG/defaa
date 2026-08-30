import { cabinetSettingsUpdateSchema } from "@dossier-calm/contracts";
import { Body, Controller, Get, Patch, Req } from "@nestjs/common";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { SettingsService } from "./settings.service.js";

@Controller("settings")
@RequirePermission("cabinet.manage")
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  private context(request: TenantRequest) {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }

  @Get()
  get(@Req() request: TenantRequest) {
    return this.settings.get(this.context(request));
  }

  @Patch()
  async update(@Req() request: TenantRequest, @Body() body: unknown) {
    const requestId = resolveRequestId(request);
    const parsed = cabinetSettingsUpdateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ProblemDetailsException({
        status: 422,
        code: "VALIDATION_FAILED",
        title: "Validation failed",
        detail: "One or more settings are invalid.",
        requestId,
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          code: "INVALID",
          messageKey: "validation.invalid",
        })),
      });
    }
    return this.settings.update(this.context(request), parsed.data);
  }
}
