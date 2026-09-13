import { Injectable, SetMetadata, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { LicenseService } from "./license.service.js";

const LICENSE_RECOVERY = "license_recovery";
export const LicenseRecovery = () => SetMetadata(LICENSE_RECOVERY, true);

@Injectable()
export class LicenseGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly licenses: LicenseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<TenantRequest & { method: string }>();
    if (!request.cabinetId || ["GET", "HEAD", "OPTIONS"].includes(request.method)) return true;
    if (
      this.reflector.getAllAndOverride<boolean>(LICENSE_RECOVERY, [
        context.getHandler(),
        context.getClass(),
      ])
    )
      return true;
    const status = await this.licenses.status(request.cabinetId);
    if (status.canWrite) return true;
    throw new ProblemDetailsException({
      status: 403,
      code: "LICENSE_REQUIRED",
      title: "Licence required",
      detail: "Activate or renew the cabinet licence to make changes.",
      requestId: resolveRequestId(request),
    });
  }
}
