import {
  EMERGENCY_ACCESS_REASON_PREFIX,
  type DenyReason,
  type DossierAccessContext,
  type DossierAccessRuleCreate,
  type DossierAccessRuleListQuery,
  type DossierAccessRuleUpdate,
  type DossierAccessRuleValidationIssue,
  type DossierAccessManageDecision,
  type DossierEmergencyAccess,
  canAccessDossier,
  canManageDossierAccessRule,
  hasPermission,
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

export type EmergencyAccessOutcome =
  | {
      status: "OK";
      rule: AccessRuleSummary;
      /** False when an effective ALLOW already existed — the repeat case. */
      created: boolean;
      /** `OWNER_EMERGENCY` when break-glass was what granted it. */
      decisionReason: "OWNER_EMERGENCY" | "ALLOWED";
    }
  /** No such dossier in the caller's cabinet. Indistinguishable from another cabinet's. */
  | { status: "NOT_FOUND" }
  /** The caller lacks `cabinet.manage`. */
  | { status: "DENIED" }
  /** An explicit DENY names the caller; emergency access does not override it. */
  | { status: "BLOCKED_BY_DENY" }
  /** The caller's own rule is not an effective ALLOW; it is not rewritten. */
  | { status: "BLOCKED_BY_INEFFECTIVE_RULE" }
  /** The caller's access mode refuses the dossier for a reason break-glass does not address. */
  | { status: "BLOCKED_BY_ACCESS_MODE"; reason: DenyReason };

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

/**
 * A fixed identifier, never interpolated from input: a savepoint name cannot be
 * a bound parameter, so the only safe name is a constant one.
 */
const EMERGENCY_ACCESS_SAVEPOINT = "emergency_access_rule_insert";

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
   * Break-glass recovery on one dossier (ADR 0012).
   *
   * The failure this repairs: a restricted dossier whose last effective ALLOW is
   * revoked becomes unreachable by everyone, including the cabinet owner —
   * `canAccessDossier` requires an explicit ALLOW on a restricted file under
   * every access mode, and nobody can write one for a file they cannot open.
   *
   * This is NOT a bypass. It feeds the evaluator's own `ownerEmergencyAccess`
   * input and takes its answer, so every existing rule still holds:
   *
   * - an explicit DENY still wins — it is checked before the emergency branch;
   * - `ACCESS_MODE_NONE` and an inactive membership still refuse;
   * - a non-restricted dossier is decided by the ordinary access mode, because
   *   emergency access only speaks to the restricted-without-ALLOW case.
   *
   * What it adds is durability and a record. Emergency access alone would open
   * the file for exactly one evaluation, so recovery persists an open-ended ALLOW
   * for the caller carrying their justification, and audits the invocation at
   * CRITICAL severity. The access it grants is one dossier for one membership:
   * no cabinet-wide grant, no new functional permission, nothing that reaches a
   * second file.
   *
   * Repeating it is safe. A second call finds the effective ALLOW and writes no
   * second rule, and a rule that appears concurrently is treated the same way.
   * A rule that exists but is not an effective ALLOW is never rewritten — the
   * same refusal ADR 0011 makes when restricting.
   */
  async recoverEmergencyAccess(
    context: DossierContext,
    dossierId: string,
    input: DossierEmergencyAccess,
  ): Promise<EmergencyAccessOutcome> {
    // Owner/administrator only. `cabinet.manage` is held by exactly those two
    // presets, so break-glass needs no permission of its own. Re-checked here
    // rather than trusting the route guard alone.
    if (!hasPermission(context.actorSubject, "cabinet.manage")) {
      return { status: "DENIED" };
    }

    const now = new Date();

    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      // RLS-confined: another cabinet's dossier has no row here, so a foreign id
      // and a nonexistent one are the same answer.
      const dossier = await tx.dossier.findFirst({
        where: { id: dossierId },
        select: { id: true, isRestricted: true },
      });
      if (!dossier) return { status: "NOT_FOUND" } as const;

      const own = await tx.dossierAccessRule.findFirst({
        where: { dossierId, membershipId: context.actorMembershipId },
        select: RULE_SELECT,
      });
      const assignment = await tx.dossierAssignment.findFirst({
        where: { dossierId, membershipId: context.actorMembershipId },
        select: { id: true },
      });

      const effective = own !== null && isAccessRuleEffectiveAt(own, now);
      const accessContext: DossierAccessContext = {
        isRestricted: dossier.isRestricted,
        isAssigned: assignment !== null,
        isExplicitlyAllowed: effective && own.effect === "ALLOW",
        isExplicitlyDenied: effective && own.effect === "DENY",
        // The one input this operation supplies. Everything else is stored fact.
        ownerEmergencyAccess: true,
      };

      const decision = canAccessDossier(context.actorSubject, accessContext);
      if (!decision.granted) {
        if (decision.reason === "EXPLICIT_DENY") return { status: "BLOCKED_BY_DENY" } as const;
        return { status: "BLOCKED_BY_ACCESS_MODE", reason: decision.reason } as const;
      }

      if (own) {
        // A lapsed ALLOW, or a lapsed DENY that no longer blocks: either way it
        // is a decision a human wrote, and recovery does not rewrite it.
        if (!(effective && own.effect === "ALLOW")) {
          return { status: "BLOCKED_BY_INEFFECTIVE_RULE" } as const;
        }
        return {
          status: "OK",
          rule: this.toSummary(own, now),
          created: false,
          decisionReason: decision.reason,
        } as const;
      }

      // PostgreSQL aborts the entire transaction on any error, so the losing
      // side of the race cannot simply catch the unique violation and read on:
      // every later statement answers `25P02 current transaction is aborted`,
      // including the read that recovers from it. The insert therefore runs
      // behind a savepoint, which is the only scope an error can be undone to
      // without discarding the transaction.
      await tx.$executeRawUnsafe(`SAVEPOINT ${EMERGENCY_ACCESS_SAVEPOINT}`);
      try {
        const rule = await tx.dossierAccessRule.create({
          data: {
            cabinetId: context.cabinetId,
            dossierId,
            membershipId: context.actorMembershipId,
            effect: "ALLOW",
            reason: `${EMERGENCY_ACCESS_REASON_PREFIX}${input.justification}`,
            createdBy: context.actorUserId,
          },
          select: RULE_SELECT,
        });
        await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${EMERGENCY_ACCESS_SAVEPOINT}`);
        return {
          status: "OK",
          rule: this.toSummary(rule, now),
          created: true,
          decisionReason: decision.reason,
        } as const;
      } catch (error) {
        await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${EMERGENCY_ACCESS_SAVEPOINT}`);
        // Another administrator recovered the same dossier a moment ago. The
        // unique constraint held; report the existing rule rather than failing.
        if (!isUniqueViolation(error)) throw error;
        const existing = await tx.dossierAccessRule.findFirstOrThrow({
          where: { dossierId, membershipId: context.actorMembershipId },
          select: RULE_SELECT,
        });
        return {
          status: "OK",
          rule: this.toSummary(existing, now),
          created: false,
          decisionReason: decision.reason,
        } as const;
      }
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "dossier.emergency_access_recovered",
        // Break-glass. The one action in this codebase that warrants CRITICAL.
        severity: "CRITICAL",
        requestId: context.requestId,
        // Ids and closed vocabulary. The justification lives on the rule, and no
        // title, note, or party ever reaches the trail (AGENTS.md §6).
        metadata: {
          dossierId,
          accessRuleId: outcome.rule.id,
          membershipId: context.actorMembershipId,
          created: outcome.created,
          decisionReason: outcome.decisionReason,
        },
      });
    } else if (
      outcome.status === "BLOCKED_BY_DENY" ||
      outcome.status === "BLOCKED_BY_INEFFECTIVE_RULE"
    ) {
      // A refused break-glass attempt on a file that exists is worth recording:
      // it is someone reaching for a dossier they were deliberately kept out of.
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "dossier.emergency_access_refused",
        severity: "WARNING",
        requestId: context.requestId,
        metadata: {
          dossierId,
          membershipId: context.actorMembershipId,
          reason: outcome.status,
        },
      });
    }

    return outcome;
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
