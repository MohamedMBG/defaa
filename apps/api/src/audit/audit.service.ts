import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { PrismaService } from "../prisma.service.js";

export interface AuditInput {
  cabinetId?: string | null;
  actorUserId?: string | null;
  action: string;
  severity?: "INFO" | "WARNING" | "CRITICAL";
  requestId?: string | null;
  /** Redacted, id-only metadata — never legal content or personal data. */
  metadata?: Prisma.InputJsonValue;
}

/**
 * Append-only security/administrative audit trail. Written on the base
 * connection: `audit_events` is not under tenant RLS and is not granted to the
 * `dossier_app` role, so audit writes stay outside the per-request tenant
 * transaction and cannot be rolled back by a tenant-scoped failure.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(input: AuditInput): Promise<void> {
    await this.prisma.auditEvent.create({
      data: {
        cabinetId: input.cabinetId ?? null,
        actorUserId: input.actorUserId ?? null,
        action: input.action,
        severity: input.severity ?? "INFO",
        requestId: input.requestId ?? null,
        ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
      },
    });
  }
}
