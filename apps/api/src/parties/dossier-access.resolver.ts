import {
  type AuthzSubject,
  type DossierAccessContext,
  canAccessDossier,
  isAccessRuleEffectiveAt,
} from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

/**
 * Builds the {@link DossierAccessContext} the contracts evaluator needs, from
 * the dossier itself, the caller's assignments, and the explicit access rules
 * stored for their membership — then answers which of a set of dossiers the
 * caller may see.
 *
 * This is the gate that stops a party from leaking a restricted dossier. A party
 * is deliberately reachable across matters — that is the point of a reusable
 * identity — so every read that exposes a party's dossier links must filter them
 * through here, including counts. Seeing that a party appears in "3 files" when
 * you may only open one already discloses the other two.
 *
 * Every input is now real (ADR 0010):
 *
 * - `isRestricted` — read from the dossier row.
 * - `isAssigned` — a `DossierAssignment` row for this membership and dossier.
 * - `isExplicitlyAllowed` / `isExplicitlyDenied` — an effective `DossierAccessRule`.
 *
 * A dossier id with no matching row is simply absent from the result. Because
 * every query here runs inside the caller's tenant transaction, another
 * cabinet's dossier has no row to find: cross-tenant ids and nonexistent ids are
 * indistinguishable, which is exactly what the non-disclosing 404 needs.
 *
 * Deciding is still `canAccessDossier`'s job. This class only feeds it facts.
 */
@Injectable()
export class DossierAccessResolver {
  /**
   * Resolves access for many dossiers in a fixed number of queries, returning
   * the subset the caller may see. Callers pass the ids they are about to
   * expose; anything not returned must be omitted entirely, not reported as
   * denied.
   */
  async accessibleDossierIds(
    tx: Prisma.TransactionClient,
    subject: AuthzSubject,
    membershipId: string,
    dossierIds: readonly string[],
    now: Date = new Date(),
  ): Promise<Set<string>> {
    const unique = [...new Set(dossierIds)];
    if (unique.length === 0) return new Set();

    // Tenant-confined by RLS: a dossier in another cabinet yields no row.
    const dossiers = await tx.dossier.findMany({
      where: { id: { in: unique } },
      select: { id: true, isRestricted: true },
    });
    if (dossiers.length === 0) return new Set();

    const known = dossiers.map((dossier) => dossier.id);

    const assignments = await tx.dossierAssignment.findMany({
      where: { membershipId, dossierId: { in: known } },
      select: { dossierId: true },
    });

    const rules = await tx.dossierAccessRule.findMany({
      where: { membershipId, dossierId: { in: known } },
      select: { dossierId: true, effect: true, validFrom: true, validUntil: true },
    });

    return this.decide(subject, dossiers, assignments, rules, now);
  }

  /**
   * Every dossier in the caller's cabinet they may open, decided by the
   * evaluator itself.
   *
   * This is what a list of records that HANG OFF a dossier needs — hearings,
   * deadlines — where the caller's accessible set must be known BEFORE the page
   * is fetched. Filtering the rows after the fact would leave `total` counting
   * files the caller cannot open, and a count is a disclosure (AGENTS.md §2);
   * resolving one dossier at a time would be an N+1. So the set is resolved
   * once, in a fixed three queries, and the list query is filtered by it.
   *
   * Both short-circuits below are exactly what `canAccessDossier` would answer
   * for every row, so the scan is skipped rather than run to produce an empty
   * result. The scan itself is bounded by the cabinet's own dossier count and
   * reads two columns; it is not a per-row query and never crosses a tenant,
   * because it runs inside the caller's RLS transaction.
   */
  async accessibleDossierIdsForCabinet(
    tx: Prisma.TransactionClient,
    subject: AuthzSubject,
    membershipId: string,
    now: Date = new Date(),
  ): Promise<string[]> {
    if (subject.membershipStatus !== "ACTIVE") return [];
    if (subject.accessMode === "NONE") return [];

    const dossiers = await tx.dossier.findMany({ select: { id: true, isRestricted: true } });
    if (dossiers.length === 0) return [];

    const assignments = await tx.dossierAssignment.findMany({
      where: { membershipId },
      select: { dossierId: true },
    });

    const rules = await tx.dossierAccessRule.findMany({
      where: { membershipId },
      select: { dossierId: true, effect: true, validFrom: true, validUntil: true },
    });

    return [...this.decide(subject, dossiers, assignments, rules, now)];
  }

  /**
   * Turns stored rows into the evaluator's answer. The single place this class
   * decides anything, so the whole-cabinet scan and the by-id lookup can never
   * disagree about who may open a file.
   */
  private decide(
    subject: AuthzSubject,
    dossiers: readonly { id: string; isRestricted: boolean }[],
    assignments: readonly { dossierId: string }[],
    rules: readonly {
      dossierId: string;
      effect: string;
      validFrom: Date | null;
      validUntil: Date | null;
    }[],
    now: Date,
  ): Set<string> {
    const assigned = new Set(assignments.map((row) => row.dossierId));

    const allowed = new Set<string>();
    const denied = new Set<string>();
    for (const rule of rules) {
      // An expired ALLOW stops allowing and an expired DENY stops blocking.
      if (!isAccessRuleEffectiveAt(rule, now)) continue;
      if (rule.effect === "DENY") denied.add(rule.dossierId);
      else allowed.add(rule.dossierId);
    }

    const visible = new Set<string>();
    for (const dossier of dossiers) {
      const context: DossierAccessContext = {
        isRestricted: dossier.isRestricted,
        isAssigned: assigned.has(dossier.id),
        isExplicitlyAllowed: allowed.has(dossier.id),
        isExplicitlyDenied: denied.has(dossier.id),
      };
      if (canAccessDossier(subject, context).granted) visible.add(dossier.id);
    }

    return visible;
  }

  /** Single-dossier convenience wrapper over {@link accessibleDossierIds}. */
  async canAccess(
    tx: Prisma.TransactionClient,
    subject: AuthzSubject,
    membershipId: string,
    dossierId: string,
    now: Date = new Date(),
  ): Promise<boolean> {
    const visible = await this.accessibleDossierIds(tx, subject, membershipId, [dossierId], now);
    return visible.has(dossierId);
  }
}
