import {
  type AuthzSubject,
  type InvitationCreate,
  type InvitationDecision,
  canInviteMembership,
  resolveInvitedPermissions,
} from "@defaa/contracts";
import { Injectable, Optional } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import nodemailer from "nodemailer";
import type { AuthSessionConfig } from "@defaa/config";
import { Inject } from "@nestjs/common";
import { AUTH_SESSION_CONFIG } from "../auth/auth-session.config.js";

import { AuditService } from "../audit/audit.service.js";
import { PrismaService } from "../prisma.service.js";

export interface InviteContext {
  cabinetId: string;
  actorUserId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export interface InvitationSummary {
  id: string;
  email: string;
  rolePreset: string;
  status: string;
  joinUrl?: string;
}

export type CreateInvitationOutcome =
  | { status: "OK"; invitation: InvitationSummary }
  | { status: "CONFLICT" }
  | { status: "DENIED"; decision: Extract<InvitationDecision, { granted: false }> };

export type RevokeInvitationOutcome =
  | { status: "OK"; invitation: InvitationSummary }
  | { status: "NOT_FOUND" };

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

@Injectable()
export class InvitationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() @Inject(AUTH_SESSION_CONFIG) private readonly authConfig?: AuthSessionConfig,
  ) {}

  /** Creates a pending invitation after the policy check, tenant-scoped. */
  async create(context: InviteContext, invite: InvitationCreate): Promise<CreateInvitationOutcome> {
    const decision = canInviteMembership(context.actorSubject, invite);
    if (!decision.granted) return { status: "DENIED", decision };

    const permissions = resolveInvitedPermissions(invite);
    const email = invite.email.trim().toLowerCase();

    let invitation: InvitationSummary;
    try {
      invitation = await this.prisma.withTenant(context.cabinetId, (tx) =>
        tx.invitation.create({
          data: {
            cabinetId: context.cabinetId,
            email,
            rolePreset: invite.rolePreset,
            accessMode: invite.accessMode,
            language: invite.language,
            permissions,
            invitedByUserId: context.actorUserId,
          },
          select: { id: true, email: true, rolePreset: true, status: true },
        }),
      );
    } catch (error) {
      if (isUniqueViolation(error)) return { status: "CONFLICT" };
      throw error;
    }

    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "team.invitation.created",
      requestId: context.requestId,
      metadata: { invitationId: invitation.id, rolePreset: invite.rolePreset },
    });

    if (this.authConfig?.enabled && this.authConfig.smtp) {
      const joinUrl = `${this.authConfig.appBaseUrl}/signup?invite=${invitation.id}`;
      await nodemailer.createTransport(this.authConfig.smtp.url).sendMail({
        from: this.authConfig.smtp.from,
        to: email,
        subject: "دعوة للانضمام إلى مكتب المحاماة",
        text: `للانضمام إلى المكتب، افتح الرابط التالي: ${joinUrl}`,
      });
      invitation.joinUrl = joinUrl;
    }

    return { status: "OK", invitation };
  }

  /** Lists the cabinet's still-pending invitations, tenant-scoped. */
  async listPending(cabinetId: string): Promise<InvitationSummary[]> {
    return this.prisma.withTenant(cabinetId, (tx) =>
      tx.invitation.findMany({
        where: { status: "PENDING" },
        select: { id: true, email: true, rolePreset: true, status: true },
        orderBy: { createdAt: "asc" },
      }),
    );
  }

  /**
   * Revokes a pending invitation so it can no longer be accepted at login
   * (acceptForLogin only consumes PENDING). Tenant-scoped and idempotent-safe:
   * a missing or already-non-pending invitation returns NOT_FOUND without
   * disclosing cross-cabinet existence. Audited.
   */
  async revoke(context: InviteContext, invitationId: string): Promise<RevokeInvitationOutcome> {
    const invitation = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const found = await tx.invitation.findFirst({
        where: { id: invitationId, status: "PENDING" },
        select: { id: true },
      });
      if (!found) return null;

      return tx.invitation.update({
        where: { id: found.id },
        data: { status: "REVOKED" },
        select: { id: true, email: true, rolePreset: true, status: true },
      });
    });

    if (!invitation) return { status: "NOT_FOUND" };

    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "team.invitation.revoked",
      requestId: context.requestId,
      metadata: { invitationId: invitation.id },
    });

    return { status: "OK", invitation };
  }

  /**
   * Consumes a pending invitation for a user who just signed in with a matching
   * email, creating (or activating) their membership and seeding its grants. Runs
   * under the auth bootstrap role: it spans the global users table and matches by
   * email before the tenant context exists. Returns the membership to scope the
   * session, or null when there is no usable pending invitation.
   */
  async acceptForLogin(
    userId: string,
    email: string,
    now: Date,
  ): Promise<{ id: string; cabinetId: string } | null> {
    const invitation = await this.prisma.withAuthBootstrap((tx) =>
      tx.invitation.findFirst({
        where: { email: email.trim().toLowerCase(), status: "PENDING" },
        orderBy: { createdAt: "asc" },
      }),
    );
    if (!invitation) return null;
    if (invitation.expiresAt && invitation.expiresAt <= now) return null;

    const existing = await this.prisma.withAuthBootstrap((tx) =>
      tx.membership.findFirst({
        where: { cabinetId: invitation.cabinetId, userId },
        select: { id: true, cabinetId: true, status: true },
      }),
    );

    const membership = await this.prisma.withAuthBootstrap(async (tx) => {
      if (existing) {
        if (existing.status !== "ACTIVE") {
          await tx.membership.update({
            where: { id: existing.id },
            data: { status: "ACTIVE", activatedAt: now },
          });
        }
        await tx.invitation.update({
          where: { id: invitation.id },
          data: { status: "ACCEPTED", acceptedAt: now },
        });
        return { id: existing.id, cabinetId: existing.cabinetId };
      }

      const created = await tx.membership.create({
        data: {
          cabinetId: invitation.cabinetId,
          userId,
          status: "ACTIVE",
          rolePreset: invitation.rolePreset,
          accessMode: invitation.accessMode,
          language: invitation.language,
          activatedAt: now,
        },
        select: { id: true, cabinetId: true },
      });
      if (invitation.permissions.length > 0) {
        await tx.permissionGrant.createMany({
          data: invitation.permissions.map((permission) => ({
            cabinetId: invitation.cabinetId,
            membershipId: created.id,
            permission,
          })),
        });
      }
      await tx.invitation.update({
        where: { id: invitation.id },
        data: { status: "ACCEPTED", acceptedAt: now },
      });
      return created;
    });

    await this.audit.record({
      cabinetId: invitation.cabinetId,
      actorUserId: userId,
      action: "team.invitation.accepted",
      metadata: { invitationId: invitation.id },
    });

    return membership;
  }
}
