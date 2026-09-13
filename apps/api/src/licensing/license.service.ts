import { Inject, Injectable } from "@nestjs/common";
import { type LicenseStatus } from "@dossier-calm/contracts";
import { PrismaService } from "../prisma.service.js";
import { ProblemDetailsException } from "../problem-details.js";
import { LICENSE_CONFIG, type LicenseConfig } from "./license.config.js";
import { licenseStatus, verifyLicense } from "./license-policy.js";

@Injectable()
export class LicenseService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(LICENSE_CONFIG) private readonly config: LicenseConfig,
  ) {}

  async status(cabinetId: string, now = new Date()): Promise<LicenseStatus> {
    const empty = { cabinetId, licenseId: null, expiresAt: null };
    if (!this.config.enabled) return { ...empty, status: "DISABLED", canWrite: true };
    const row = await this.prisma.withTenant(cabinetId, (tx) =>
      tx.cabinet.findUnique({ where: { id: cabinetId }, select: { licenseToken: true } }),
    );
    if (!row?.licenseToken) return { ...empty, status: "MISSING", canWrite: false };
    const claims = verifyLicense(row.licenseToken, this.config.publicKey, cabinetId);
    return claims
      ? licenseStatus(cabinetId, claims, now)
      : { ...empty, status: "INVALID", canWrite: false };
  }

  async activate(
    context: { cabinetId: string; actorUserId: string; requestId: string },
    token: string,
  ): Promise<LicenseStatus> {
    const invalid = () =>
      new ProblemDetailsException({
        status: 422,
        code: "LICENSE_INVALID",
        title: "Invalid licence",
        detail: "The licence cannot be activated for this cabinet.",
        requestId: context.requestId,
      });
    if (!this.config.enabled) throw invalid();
    const claims = verifyLicense(token, this.config.publicKey, context.cabinetId);
    if (!claims) throw invalid();
    const result = licenseStatus(context.cabinetId, claims, new Date());
    if (!result.canWrite) throw invalid();

    // Keep the row change and its audit event atomic. The base connection owns
    // audit writes; all cabinet work runs under the ordinary forced tenant RLS.
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE dossier_app");
      await tx.$executeRaw`SELECT set_config('app.current_cabinet_id', ${context.cabinetId}, true)`;
      await tx.$queryRaw`SELECT id FROM cabinets WHERE id = ${context.cabinetId}::uuid FOR UPDATE`;
      const previous = await tx.cabinet.findUnique({
        where: { id: context.cabinetId },
        select: { licenseToken: true, licenseIssuedAt: true },
      });
      if (!previous) throw invalid();
      if (previous.licenseToken === token) return;
      if (
        previous.licenseIssuedAt &&
        previous.licenseIssuedAt.getTime() >= Date.parse(claims.issuedAt)
      )
        throw invalid();
      await tx.cabinet.update({
        where: { id: context.cabinetId },
        data: { licenseToken: token, licenseIssuedAt: new Date(claims.issuedAt) },
      });
      await tx.$executeRawUnsafe("RESET ROLE");
      await tx.auditEvent.create({
        data: {
          cabinetId: context.cabinetId,
          actorUserId: context.actorUserId,
          requestId: context.requestId,
          action: previous.licenseToken ? "cabinet.license_renewed" : "cabinet.license_activated",
          metadata: {
            licenseId: claims.licenseId,
            issuedAt: claims.issuedAt,
            expiresAt: claims.expiresAt,
          },
        },
      });
    });
    return result;
  }
}
