import { licenseActivationSchema } from "@dossier-calm/contracts";
import { Body, Controller, Get, Header, Post, Req } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { LicenseRecovery } from "./license.guard.js";
import { LicenseService } from "./license.service.js";

@Controller("license")
@LicenseRecovery()
export class LicenseController {
  constructor(private readonly licenses: LicenseService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  get(@Req() request: TenantRequest) {
    if (!request.cabinetId || request.authzSubject?.membershipStatus !== "ACTIVE") {
      throw new ProblemDetailsException({
        status: 401,
        code: "AUTHENTICATION_REQUIRED",
        title: "Authentication required",
        detail: "An active cabinet session is required.",
        requestId: resolveRequestId(request),
      });
    }
    return this.licenses.status(request.cabinetId);
  }

  @Post("activate")
  @RequirePermission("cabinet.manage")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Header("Cache-Control", "no-store")
  activate(@Req() request: TenantRequest, @Body() body: unknown) {
    const parsed = licenseActivationSchema.safeParse(body);
    if (!parsed.success)
      throw new ProblemDetailsException({
        status: 422,
        code: "LICENSE_INVALID",
        title: "Invalid licence",
        detail: "A valid activation token is required.",
        requestId: resolveRequestId(request),
      });
    return this.licenses.activate(
      {
        cabinetId: request.cabinetId!,
        actorUserId: request.userId!,
        requestId: resolveRequestId(request),
      },
      parsed.data.token,
    );
  }
}
