import {
  type DossierAccessRuleCreate,
  type DossierAccessRuleListQuery,
  type DossierAccessRuleUpdate,
  type DossierAccessRuleValidationIssue,
  type DossierAccessManageDecision,
  canManageDossierAccessRule,
  isAccessRuleEffectiveAt,
  validateAccessRuleWindow,
} from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";
import type { DossierContext } from "./dossier.service.js";

/**
 * DossierAccessRule — the explicit ALLOW/DENY exceptions on one dossier.
 *
 * This is the sharpest authorization surface in the system: an ALLOW opens a
 * confidential file to someone the access mode would refuse, and a DENY shuts a
 * colleague out of a file they would otherwise reach. Every operation therefore
 * gates on THREE independent checks, in this order:
 *
 * 1. the dossier: the caller must be able to reach this specific file. Checked
 *    FIRST so an unreachable dossier is reported as missing before any policy
 *    reason can leak — and so a member can never hand out access to a file they
 *    cannot open themselves.
 * 2. `canManageDossierAccessRule` (contracts): active membership holding
 *    `dossier.manage_access` or `team.manage_access`, and never a rule aimed at
 *    the actor's own membership.
 * 3. the target: the membership must belong to the caller's cabinet, which RLS
 *    confines.
 *
 * Deciding what a stored rule *means* stays in `canAccessDossier` /
 * `isAccessRuleEffectiveAt`. This service only governs who may write them.
 *
 * One rule per (dossier, membership) — the database says so. A second create is
 * a conflict, never a silent overwrite: replacing an existing access decision
 * without the author noticing is how a DENY quietly becomes an ALLOW.
 */

export interface AccessRuleSummary {
  id: string;
  dossierId: string;
  membershipId: string;
  effect: string;
  reason: string | null;
  validFrom: Date | null;
  validUntil: Date | null;
  createdAt: Date;
  /** Whether `canAccessDossier` would apply this rule right now. */
  isEffective: boolean;
}

export type ListAccessRulesOutcome =
  | { status: "OK"; rules: AccessRuleSummary[] }
  | { status: "DOSSIER_NOT_ACCESSIBLE" };

export type CreateAccessRuleOutcome =
  | { status: "OK"; rule: AccessRuleSummary }
  | { status: "DOSSIER_NOT_ACCESSIBLE" }
  | { status: "MEMBERSHIP_NOT_FOUND" }
  | { status: "CONFLICT" }
  | { status: "DENIED"; decision: Extract<DossierAccessManageDecision, { granted: false }> };

export type UpdateAccessRuleOutcome =
  | { status: "OK"; rule: AccessRuleSummary }
  | { status: "DOSSIER_NOT_ACCESSIBLE" }
  | { status: "NOT_FOUND" }
  | { status: "INVALID"; issues: DossierAccessRuleValidationIssue[] }
  | { status: "DENIED"; decision: Extract<DossierAccessManageDecision, { granted: false }> };

export type RevokeAccessRuleOutcome =
  | { status: "OK" }
  | { status: "DOSSIER_NOT_ACCESSIBLE" }
  | { status: "NOT_FOUND" }
  | { status: "DENIED"; decision: Extract<DossierAccessManageDecision, { granted: false }> };

const RULE_SELECT = {
  id: true,
  dossierId: true,
  membershipId: true,
  effect: true,
  reason: true,
  validFrom: true,
  validUntil: true,
  createdAt: true,
} satisfies Prisma.DossierAccessRuleSelect;

type RuleRow = Prisma.DossierAccessRuleGetPayload<{ select: typeof RULE_SELECT }>;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

@Injectable()
export class DossierAccessRuleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  private toSummary(row: RuleRow, now: Date): AccessRuleSummary {
    return { ...row, isEffective: isAccessRuleEffectiveAt(row, now) };
  }

  /** The actor shape `canManageDossierAccessRule` expects. */
  private actor(context: DossierContext) {
    return { ...context.actorSubject, membershipId: context.actorMembershipId };
  }

  /**
   * Lists a dossier's rules. Bounded by the one-rule-per-membership constraint
   * rather than by pagination: a cabinet cannot hold more rules on one file than
   * it has members. Expired and not-yet-active rules are included by default —
   * reviewing who may open a file means seeing a DENY that lapsed yesterday.
   */
  async listForDossier(
    context: DossierContext,
    dossierId: string,
    query: DossierAccessRuleListQuery,
  ): Promise<ListAccessRulesOutcome> {
    const now = new Date();

    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
        now,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

      const rows = await tx.dossierAccessRule.findMany({
        where: { dossierId, ...(query.effect ? { effect: query.effect } : {}) },
        select: RULE_SELECT,
        orderBy: { createdAt: "asc" },
      });

      const rules = rows
        .map((row) => this.toSummary(row, now))
        .filter((rule) => !query.effectiveOnly || rule.isEffective);

      return { status: "OK", rules } as const;
    });
  }

  async create(
    context: DossierContext,
    dossierId: string,
    input: DossierAccessRuleCreate,
  ): Promise<CreateAccessRuleOutcome> {
    const now = new Date();

    let outcome: CreateAccessRuleOutcome;
    try {
      outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        // Dossier first: an unreachable file must look missing before any policy
        // reason is computed, and a caller who cannot open a file must not be
        // able to hand it to someone else.
        const canAccess = await this.dossierAccess.canAccess(
          tx,
          context.actorSubject,
          context.actorMembershipId,
          dossierId,
          now,
        );
        if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

        const decision = canManageDossierAccessRule(this.actor(context), input);
        if (!decision.granted) return { status: "DENIED", decision } as const;

        // Tenant-scoped: a membership from another cabinet has no row here, so a
        // caller cannot write a rule about an outsider by guessing an id. A
        // suspended membership is allowed on purpose — pre-placing a DENY on a
        // suspended colleague before they return is legitimate.
        const membership = await tx.membership.findFirst({
          where: { id: input.membershipId, deletedAt: null },
          select: { id: true },
        });
        if (!membership) return { status: "MEMBERSHIP_NOT_FOUND" } as const;

        const rule = await tx.dossierAccessRule.create({
          data: {
            cabinetId: context.cabinetId,
            dossierId,
            membershipId: membership.id,
            effect: input.effect,
            reason: input.reason,
            validFrom: input.validFrom,
            validUntil: input.validUntil,
            createdBy: context.actorUserId,
          },
          select: RULE_SELECT,
        });
        return { status: "OK", rule: this.toSummary(rule, now) } as const;
      });
    } catch (error) {
      // One rule per (dossier, membership). A second create is a conflict rather
      // than an overwrite: replacing an access decision the author cannot see is
      // how a DENY quietly becomes an ALLOW. Use PATCH to change one.
      if (isUniqueViolation(error)) return { status: "CONFLICT" };
      throw error;
    }

    if (outcome.status === "OK") {
      await this.auditRule(context, "dossier.access_rule.created", outcome.rule);
    }

    return outcome;
  }

  async update(
    context: DossierContext,
    dossierId: string,
    ruleId: string,
    update: DossierAccessRuleUpdate,
  ): Promise<UpdateAccessRuleOutcome> {
    const now = new Date();

    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
        now,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

      // Scoped by dossierId too: a rule id alone must not reach another file.
      const existing = await tx.dossierAccessRule.findFirst({
        where: { id: ruleId, dossierId },
        select: { id: true, membershipId: true, effect: true, validFrom: true, validUntil: true },
      });
      if (!existing) return { status: "NOT_FOUND" } as const;

      const decision = canManageDossierAccessRule(this.actor(context), existing);
      if (!decision.granted) return { status: "DENIED", decision } as const;

      // Only one bound may be supplied, so ordering is judged after merging with
      // the stored row.
      const window = validateAccessRuleWindow(existing, update);
      if (!window.valid) return { status: "INVALID", issues: window.issues } as const;

      const rule = await tx.dossierAccessRule.update({
        where: { id: existing.id },
        data: update,
        select: RULE_SELECT,
      });
      return {
        status: "OK",
        rule: this.toSummary(rule, now),
        previousEffect: existing.effect,
      } as const;
    });

    if (outcome.status === "OK") {
      await this.auditRule(context, "dossier.access_rule.updated", outcome.rule, {
        previousEffect: outcome.previousEffect,
        fields: Object.keys(update),
      });
    }

    return outcome.status === "OK" ? { status: "OK", rule: outcome.rule } : outcome;
  }

  /**
   * Revokes a rule. Hard delete, matching `DossierAssignment`: a soft-deleted
   * ALLOW that still grants access would be a security bug, and a lingering DENY
   * would keep blocking someone who was cleared. The audit trail carries the
   * history instead.
   */
  async revoke(
    context: DossierContext,
    dossierId: string,
    ruleId: string,
  ): Promise<RevokeAccessRuleOutcome> {
    const now = new Date();

    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
        now,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

      const existing = await tx.dossierAccessRule.findFirst({
        where: { id: ruleId, dossierId },
        select: RULE_SELECT,
      });
      if (!existing) return { status: "NOT_FOUND" } as const;

      const decision = canManageDossierAccessRule(this.actor(context), existing);
      if (!decision.granted) return { status: "DENIED", decision } as const;

      await tx.dossierAccessRule.delete({ where: { id: existing.id } });
      return { status: "OK", rule: this.toSummary(existing, now) } as const;
    });

    if (outcome.status === "OK") {
      await this.auditRule(context, "dossier.access_rule.revoked", outcome.rule);
    }

    return outcome.status === "OK" ? { status: "OK" } : outcome;
  }

  /**
   * Ids, the effect, and whether a window was set — never the `reason` text.
   * The reason is free-form and written by a human about a colleague; it is
   * stored for review on the rule itself, not copied into the audit trail
   * (AGENTS.md §6).
   */
  private async auditRule(
    context: DossierContext,
    action: string,
    rule: AccessRuleSummary,
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action,
      // Every one of these changes who can open a legal file.
      severity: "WARNING",
      requestId: context.requestId,
      metadata: {
        dossierId: rule.dossierId,
        accessRuleId: rule.id,
        membershipId: rule.membershipId,
        effect: rule.effect,
        hasValidityWindow: rule.validFrom !== null || rule.validUntil !== null,
        ...extra,
      },
    });
  }
}
