import {
  type AuthzSubject,
  type DossierCreate,
  type DossierListQuery,
  type DossierUpdate,
  type PartyCreate,
  hasPermission,
  isAccessRuleEffectiveAt,
  normalizePartyName,
  updateChangesRestriction,
} from "@defaa/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";

/**
 * الملف — dossier management, tenant-scoped.
 *
 * Every read and write goes through `PrismaService.withTenant`, so RLS confines
 * it to the caller's cabinet. No method takes a cabinetId from the caller's
 * payload: it comes from the authenticated session, and possessing a dossier id
 * is never authorization to read it.
 *
 * Two gates, always in this order (AGENTS.md §2):
 *
 * 1. the functional permission, checked by the guard on the route;
 * 2. access to THIS dossier, resolved here through {@link DossierAccessResolver}
 *    against the caller's access mode, assignments, and explicit rules.
 *
 * A dossier the caller may not reach is reported as missing, never as denied.
 */

export interface DossierContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export interface DossierSummary {
  id: string;
  internalReference: string;
  courtReference: string | null;
  title: string;
  category: string;
  stage: string;
  status: string;
  court: string | null;
  city: string | null;
  chamber: string | null;
  openedAt: Date | null;
  nextActionText: string | null;
  nextActionAt: Date | null;
  isRestricted: boolean;
  notes: string | null;
  archivedAt: Date | null;
}

export interface DossierPage {
  items: DossierSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export type CreateDossierOutcome =
  | { status: "OK"; dossier: DossierSummary }
  /** The cabinet already uses this internal reference. */
  | { status: "CONFLICT" }
  /** Marking a file confidential is a separate permission from creating one. */
  | { status: "RESTRICTION_DENIED" }
  /**
   * The intake asks for a write the caller's own permissions do not cover:
   * creating a party (`party.manage`), registering a client (`client.create`),
   * or naming further parties (`party.manage`). Nothing was written.
   */
  | { status: "PERMISSION_DENIED" }
  /** No such client in this cabinet. Nothing was written. */
  | { status: "CLIENT_NOT_FOUND" }
  /** The client exists but is archived, so the firm no longer acts for them. */
  | { status: "CLIENT_ARCHIVED" }
  /**
   * A named `partyId` is not a live party of this cabinet. `field` is the
   * payload path (`client.partyId` or `parties.<i>.partyId`). Nothing was written.
   */
  | { status: "PARTY_NOT_FOUND"; field: string }
  /**
   * A further party is the same person as the client resolved from `clientId`
   * — a case the schema cannot see, because it only knows the client's id.
   * `field` is `parties.<i>.partyId`. Nothing was written.
   */
  | { status: "DUPLICATE_PARTY"; field: string };

/** A refusal decided inside the transaction, before anything was written. */
type CreateRefusal = Exclude<
  CreateDossierOutcome,
  { status: "OK" | "CONFLICT" | "RESTRICTION_DENIED" }
>;

/** One audit event to record after the intake transaction commits. */
interface PendingAudit {
  action: string;
  metadata: Prisma.InputJsonObject;
}

/**
 * The Party row for an identity typed at intake — the same columns
 * `PartyService.create` writes, including the folded search key, so a party
 * born in a dossier is indistinguishable from one created on its own.
 */
function partyCreateData(
  context: DossierContext,
  input: PartyCreate,
): Prisma.PartyUncheckedCreateInput {
  return {
    cabinetId: context.cabinetId,
    type: input.type,
    displayName: input.displayName,
    searchName: normalizePartyName(input.displayName),
    nationalId: input.nationalId,
    registrationNumber: input.registrationNumber,
    iceNumber: input.iceNumber,
    legalRepresentative: input.legalRepresentative,
    phone: input.phone,
    email: input.email,
    addressLine: input.addressLine,
    city: input.city,
    notes: input.notes,
    createdBy: context.actorUserId,
    updatedBy: context.actorUserId,
  };
}

/**
 * Why a restriction could not be applied without silently changing an existing
 * access decision. See {@link DossierService.update} and ADR 0011.
 */
export type RestrictionBlockedReason =
  /** The caller has an explicit DENY on this dossier. */
  | "EXPLICIT_DENY"
  /** The caller has a rule that is not an ALLOW in effect right now. */
  | "INEFFECTIVE_RULE";

export type UpdateDossierOutcome =
  | { status: "OK"; dossier: DossierSummary }
  | { status: "NOT_FOUND" }
  | { status: "CONFLICT" }
  | { status: "RESTRICTION_DENIED" }
  | { status: "RESTRICTION_BLOCKED"; reason: RestrictionBlockedReason };

/** Written on the ALLOW the system creates to keep a restrictor in their file. */
export const SELF_ACCESS_REASON =
  "Automatic: preserved the restricting member's own access when the dossier was marked confidential.";

export type ArchiveDossierOutcome = { status: "OK" | "NOT_FOUND" };

const DOSSIER_SELECT = {
  id: true,
  internalReference: true,
  courtReference: true,
  title: true,
  category: true,
  stage: true,
  status: true,
  court: true,
  city: true,
  chamber: true,
  openedAt: true,
  nextActionText: true,
  nextActionAt: true,
  isRestricted: true,
  notes: true,
  archivedAt: true,
} satisfies Prisma.DossierSelect;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

@Injectable()
export class DossierService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  /**
   * The SQL shape of `canAccessDossier`, so a list stays correctly paginated and
   * correctly counted. Filtering after the page is fetched would leak: a denied
   * dossier would still consume a row of the page and still be counted, and a
   * count is a disclosure (AGENTS.md §2).
   *
   * The order mirrors the evaluator exactly — explicit DENY first, then the
   * restricted-needs-ALLOW rule, then the access mode — and every list result is
   * additionally passed back through the evaluator itself, so a future drift
   * between the two can only ever hide rows, never expose them.
   */
  private accessWhere(
    subject: AuthzSubject,
    membershipId: string,
    now: Date,
  ): Prisma.DossierWhereInput {
    const effective = {
      AND: [
        { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
        { OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
      ],
    };
    const allowed: Prisma.DossierWhereInput = {
      accessRules: { some: { membershipId, effect: "ALLOW" as const, ...effective } },
    };
    const denied: Prisma.DossierWhereInput = {
      accessRules: { some: { membershipId, effect: "DENY" as const, ...effective } },
    };
    const assigned: Prisma.DossierWhereInput = { assignments: { some: { membershipId } } };

    const byMode: Record<AuthzSubject["accessMode"], Prisma.DossierWhereInput> = {
      // Matches nothing, without a magic sentinel value.
      NONE: { id: { in: [] } },
      SELECTED_ONLY: allowed,
      ASSIGNED_ONLY: { OR: [assigned, allowed] },
      ALL_NON_RESTRICTED: {},
      ALL_EXCEPT_DENIED: {},
    };

    return {
      AND: [
        { NOT: denied },
        { OR: [{ isRestricted: false }, allowed] },
        byMode[subject.accessMode],
      ],
    };
  }

  /**
   * Opens a dossier with every party named at intake, in ONE transaction. The
   * internal reference is the cabinet's own file number and is unique inside
   * the cabinet; a collision is a conflict the caller must resolve, never a
   * silently renumbered file.
   *
   * A dossier is opened FOR a client, so `input.client` is required and the
   * `CaseParty` carrying `isFirmClient` — the single source of truth for موكل
   * المكتب (ADR 0009) — is written in the same transaction as the dossier row.
   * The client is named by an existing client (`clientId`), an existing party
   * (`partyId`, whose client row is reused or created), or a new identity
   * (`party`, created as a Party and a Client here).
   *
   * `input.parties` names the other parties of the matter — opponents,
   * intervening parties — each an existing party or a new identity, linked with
   * `isFirmClient = false`. Naming any of them needs `party.manage`, the same
   * permission as `POST /dossiers/:id/parties`, so intake is never a side door
   * around the party list's own gate.
   *
   * ALL OR NOTHING. Every check — permissions, existence, archive state,
   * duplicates — runs before the first write, so a refusal leaves no party,
   * client, or dossier behind; and a failure after the first write (an
   * internal-reference collision) throws and rolls the whole intake back.
   *
   * Nothing here reveals whether an id exists in another cabinet: the tenant
   * transaction cannot see one, so a foreign id is simply not found.
   */
  async create(context: DossierContext, input: DossierCreate): Promise<CreateDossierOutcome> {
    const subject = context.actorSubject;
    if (input.isRestricted && !hasPermission(subject, "dossier.restrict")) {
      return { status: "RESTRICTION_DENIED" };
    }

    // Callers that bypass the schema (internal flows, tests) may omit the list.
    const parties = input.parties ?? [];

    // Everything decidable from the payload alone is refused before the
    // transaction opens. The one permission that depends on stored state —
    // registering an existing party as a client — is checked inside it.
    if (
      input.client.party &&
      !(hasPermission(subject, "party.manage") && hasPermission(subject, "client.create"))
    ) {
      return { status: "PERMISSION_DENIED" };
    }
    if (parties.length > 0 && !hasPermission(subject, "party.manage")) {
      return { status: "PERMISSION_DENIED" };
    }

    let created:
      | CreateRefusal
      | {
          status: "OK";
          dossier: DossierSummary;
          clientId: string;
          clientPartyId: string;
          clientCasePartyId: string;
          selfAccessRuleId?: string;
          audits: PendingAudit[];
        };
    try {
      created = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        // --- Reads and refusals. Nothing below this block may write until
        // every refusal has had its chance: a refusal returns normally and so
        // COMMITS the transaction, unlike the throw that rolls back a conflict.

        // The client, resolved first: opening the file and then failing to name
        // its client would leave exactly the client-less dossier this rule
        // exists to prevent.
        let existingClient: { id: string; partyId: string } | null = null;
        let clientPartyId: string | null = null;
        if (input.client.clientId) {
          const client = await tx.client.findFirst({
            where: { id: input.client.clientId },
            select: { id: true, partyId: true, archivedAt: true },
          });
          if (!client) return { status: "CLIENT_NOT_FOUND" } as const;
          if (client.archivedAt) return { status: "CLIENT_ARCHIVED" } as const;
          existingClient = { id: client.id, partyId: client.partyId };
          clientPartyId = client.partyId;
        } else if (input.client.partyId) {
          const party = await tx.party.findFirst({
            where: { id: input.client.partyId, deletedAt: null },
            select: { id: true },
          });
          if (!party) return { status: "PARTY_NOT_FOUND", field: "client.partyId" } as const;
          const client = await tx.client.findFirst({
            where: { partyId: party.id },
            select: { id: true, archivedAt: true },
          });
          // An archived relationship is restored deliberately on the client
          // record, never revived as a side effect of opening a file.
          if (client?.archivedAt) return { status: "CLIENT_ARCHIVED" } as const;
          if (client) existingClient = { id: client.id, partyId: party.id };
          else if (!hasPermission(subject, "client.create")) {
            return { status: "PERMISSION_DENIED" } as const;
          }
          clientPartyId = party.id;
        }

        // The further parties named by id: all of them must be live parties of
        // this cabinet, and none may be the client again.
        const namedIds = parties.flatMap((entry) => (entry.partyId ? [entry.partyId] : []));
        const found =
          namedIds.length > 0
            ? await tx.party.findMany({
                where: { id: { in: namedIds }, deletedAt: null },
                select: { id: true },
              })
            : [];
        const live = new Set(found.map((row) => row.id));
        for (const [index, entry] of parties.entries()) {
          if (!entry.partyId) continue;
          const field = `parties.${index}.partyId`;
          if (!live.has(entry.partyId)) return { status: "PARTY_NOT_FOUND", field } as const;
          if (entry.partyId === clientPartyId) return { status: "DUPLICATE_PARTY", field } as const;
        }

        // --- Writes. From here a failure throws, which rolls back every row.
        const audits: PendingAudit[] = [];

        if (input.client.party) {
          const party = await tx.party.create({
            data: partyCreateData(context, input.client.party),
            select: { id: true, type: true },
          });
          audits.push({
            action: "party.created",
            // Ids and type only — never the party's name or identifiers (§6).
            metadata: { partyId: party.id, type: party.type, source: "dossier_intake" },
          });
          clientPartyId = party.id;
        }

        let clientId: string;
        if (existingClient) {
          clientId = existingClient.id;
        } else {
          const client = await tx.client.create({
            data: {
              cabinetId: context.cabinetId,
              partyId: clientPartyId!,
              status: "ACTIVE",
              clientSince: input.openedAt ?? null,
              createdBy: context.actorUserId,
              updatedBy: context.actorUserId,
            },
            select: { id: true, partyId: true, status: true },
          });
          audits.push({
            action: "client.created",
            // Ids and closed vocabulary only — never the client's name (§6).
            metadata: {
              clientId: client.id,
              partyId: client.partyId,
              status: client.status,
              source: "dossier_intake",
            },
          });
          clientId = client.id;
        }

        const dossier = await tx.dossier.create({
          data: {
            cabinetId: context.cabinetId,
            // The cabinet reference is optional at intake, but the domain still
            // requires every dossier to have a unique internal reference. A
            // server-generated value preserves that invariant until a lawyer
            // assigns their own reference later.
            internalReference:
              input.internalReference ?? `D/${new Date().getUTCFullYear()}/${randomUUID()}`,
            courtReference: input.courtReference,
            title: input.title,
            category: input.category,
            stage: input.stage,
            status: input.status,
            court: input.court,
            city: input.city,
            chamber: input.chamber,
            openedAt: input.openedAt,
            nextActionText: input.nextActionText,
            nextActionAt: input.nextActionAt,
            isRestricted: input.isRestricted,
            notes: input.notes,
            createdBy: context.actorUserId,
            updatedBy: context.actorUserId,
          },
          select: DOSSIER_SELECT,
        });

        // The dossier and the party row naming its client are one write. The
        // link is new by construction — the dossier id was just minted — so
        // there is no prior CaseParty here to revive, unlike `linkDossier`.
        const clientLink = await tx.caseParty.create({
          data: {
            cabinetId: context.cabinetId,
            dossierId: dossier.id,
            partyId: clientPartyId!,
            role: input.client.role,
            roleLabel: input.client.roleLabel ?? null,
            isFirmClient: true,
            notes: input.client.notes ?? null,
            createdBy: context.actorUserId,
            updatedBy: context.actorUserId,
          },
          select: { id: true },
        });

        // The other parties, in payload order. Sequential on purpose: one
        // interactive transaction runs one statement at a time anyway, and the
        // list is bounded by the schema.
        for (const entry of parties) {
          let partyId = entry.partyId;
          if (entry.party) {
            const party = await tx.party.create({
              data: partyCreateData(context, entry.party),
              select: { id: true, type: true },
            });
            audits.push({
              action: "party.created",
              metadata: { partyId: party.id, type: party.type, source: "dossier_intake" },
            });
            partyId = party.id;
          }
          const link = await tx.caseParty.create({
            data: {
              cabinetId: context.cabinetId,
              dossierId: dossier.id,
              partyId: partyId!,
              role: entry.role,
              roleLabel: entry.roleLabel ?? null,
              isFirmClient: false,
              notes: entry.notes ?? null,
              createdBy: context.actorUserId,
              updatedBy: context.actorUserId,
            },
            select: { id: true },
          });
          audits.push({
            action: "party.linked_to_dossier",
            metadata: {
              dossierId: dossier.id,
              partyId,
              casePartyId: link.id,
              role: entry.role,
              isFirmClient: false,
              revived: false,
            },
          });
        }

        // Opening a file already marked confidential has the same hazard as
        // restricting one later: `canAccessDossier` needs an explicit ALLOW for
        // every access mode, so without this the author could not reopen the
        // dossier they just created. No rule can pre-exist on a brand-new id, so
        // unlike the update path there is nothing here that could be overwritten.
        let selfAccessRuleId: string | undefined;
        if (dossier.isRestricted) {
          const rule = await tx.dossierAccessRule.create({
            data: {
              cabinetId: context.cabinetId,
              dossierId: dossier.id,
              membershipId: context.actorMembershipId,
              effect: "ALLOW",
              reason: SELF_ACCESS_REASON,
              createdBy: context.actorUserId,
            },
            select: { id: true },
          });
          selfAccessRuleId = rule.id;
        }

        return {
          status: "OK",
          dossier,
          clientId,
          clientPartyId: clientPartyId!,
          clientCasePartyId: clientLink.id,
          selfAccessRuleId,
          audits,
        } as const;
      });
    } catch (error) {
      if (isUniqueViolation(error)) return { status: "CONFLICT" };
      throw error;
    }

    if (created.status !== "OK") return created;
    const dossier = created.dossier;

    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "dossier.created",
      requestId: context.requestId,
      // Ids and closed vocabulary only — never the title, the parties, or the
      // court reference, which are legal content (§6).
      metadata: {
        dossierId: dossier.id,
        category: dossier.category,
        stage: dossier.stage,
        status: dossier.status,
        isRestricted: dossier.isRestricted,
        intakeParties: parties.length,
      },
    });

    // Identities and client registrations first, in creation order, so the
    // trail reads in the order the rows came to exist.
    for (const event of created.audits.filter((e) => e.action !== "party.linked_to_dossier")) {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: event.action,
        requestId: context.requestId,
        metadata: event.metadata,
      });
    }

    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "dossier.client_linked",
      requestId: context.requestId,
      // Ids and the closed role vocabulary only — never the client's name (§6).
      metadata: {
        dossierId: dossier.id,
        clientId: created.clientId,
        partyId: created.clientPartyId,
        casePartyId: created.clientCasePartyId,
        role: input.client.role,
      },
    });

    for (const event of created.audits.filter((e) => e.action === "party.linked_to_dossier")) {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: event.action,
        requestId: context.requestId,
        metadata: event.metadata,
      });
    }

    if (created.selfAccessRuleId) {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "dossier.access_rule.self_preserved",
        severity: "WARNING",
        requestId: context.requestId,
        metadata: {
          dossierId: dossier.id,
          accessRuleId: created.selfAccessRuleId,
          membershipId: context.actorMembershipId,
          effect: "ALLOW",
        },
      });
    }

    return { status: "OK", dossier };
  }

  /**
   * Paginated dossier list, bounded by the schema and narrowed to what the
   * caller may actually open. Archived files are excluded unless asked for.
   */
  async list(context: DossierContext, query: DossierListQuery): Promise<DossierPage> {
    const now = new Date();
    const filters: Prisma.DossierWhereInput[] = [
      this.accessWhere(context.actorSubject, context.actorMembershipId, now),
    ];

    if (!query.includeArchived) filters.push({ archivedAt: null });
    if (query.status) filters.push({ status: query.status });
    if (query.category) filters.push({ category: query.category });
    if (query.stage) filters.push({ stage: query.stage });
    if (query.search) {
      const search = query.search.trim();
      filters.push({
        OR: [
          { title: { contains: search, mode: "insensitive" } },
          { internalReference: { contains: search, mode: "insensitive" } },
          { courtReference: { contains: search, mode: "insensitive" } },
          {
            caseParties: {
              some: {
                deletedAt: null,
                party: { displayName: { contains: search, mode: "insensitive" } },
              },
            },
          },
        ],
      });
    }

    const where: Prisma.DossierWhereInput = { AND: filters };
    const skip = (query.page - 1) * query.pageSize;

    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const [rows, total] = await Promise.all([
        tx.dossier.findMany({
          where,
          select: DOSSIER_SELECT,
          orderBy: [{ nextActionAt: { sort: "asc", nulls: "last" } }, { id: "asc" }],
          skip,
          take: query.pageSize,
        }),
        tx.dossier.count({ where }),
      ]);

      // Defence in depth: the page is re-checked by the evaluator itself, so the
      // SQL predicate above can only ever be the narrower of the two.
      const visible = await this.dossierAccess.accessibleDossierIds(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        rows.map((row) => row.id),
        now,
      );

      return {
        items: rows.filter((row) => visible.has(row.id)),
        total,
        page: query.page,
        pageSize: query.pageSize,
      };
    });
  }

  /**
   * Reads one dossier. A dossier in another cabinet, a dossier that does not
   * exist, and a dossier this caller may not open are all null here — the
   * controller turns every one of them into the same 404.
   */
  async findById(context: DossierContext, dossierId: string): Promise<DossierSummary | null> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return null;

      return tx.dossier.findFirst({ where: { id: dossierId }, select: DOSSIER_SELECT });
    });
  }

  /**
   * Updates the matter itself. It cannot reach the parties involved, the archive
   * state, or the tenant — the schema does not declare those fields and rejects
   * them. Changing confidentiality needs `dossier.restrict` on top of
   * `dossier.update`, because hiding a file from colleagues is a different act
   * from editing it.
   *
   * RESTRICTION AND SELF-ACCESS (ADR 0011)
   *
   * `canAccessDossier` requires an explicit ALLOW on a restricted dossier for
   * EVERY access mode, so marking a file confidential would otherwise lock out
   * the very person who did it — including the lawyer who owns the matter. When
   * this update sets `isRestricted`, the same transaction therefore guarantees
   * the caller keeps an effective ALLOW:
   *
   * - an effective ALLOW already exists → nothing is written;
   * - no rule exists → one is created for the caller, audited;
   * - an explicit DENY exists → the whole update is rejected. Overwriting a DENY
   *   would silently reverse someone else's decision to shut this caller out;
   * - a rule exists that is not an effective ALLOW (expired, or not yet active)
   *   → also rejected, for the same reason: the fix is to amend that rule
   *   deliberately, not to have it rewritten underneath its author.
   *
   * The dossier update and the ALLOW share one transaction: both land or
   * neither does, so a restricted file with no reachable member is not a state
   * this code can produce.
   */
  async update(
    context: DossierContext,
    dossierId: string,
    update: DossierUpdate,
  ): Promise<UpdateDossierOutcome> {
    if (
      updateChangesRestriction(update) &&
      !hasPermission(context.actorSubject, "dossier.restrict")
    ) {
      return { status: "RESTRICTION_DENIED" };
    }

    let outcome: UpdateDossierOutcome & {
      previousRestricted?: boolean;
      selfAccessRuleId?: string;
    };
    try {
      outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        const now = new Date();
        const canAccess = await this.dossierAccess.canAccess(
          tx,
          context.actorSubject,
          context.actorMembershipId,
          dossierId,
          now,
        );
        if (!canAccess) return { status: "NOT_FOUND" } as const;

        const existing = await tx.dossier.findFirst({
          where: { id: dossierId },
          select: { id: true, isRestricted: true },
        });
        if (!existing) return { status: "NOT_FOUND" } as const;

        // Restricting a file the caller can currently reach must not remove
        // their own access. Runs inside the same transaction as the update.
        let selfAccessRuleId: string | undefined;
        if (update.isRestricted === true) {
          const own = await tx.dossierAccessRule.findFirst({
            where: { dossierId, membershipId: context.actorMembershipId },
            select: { id: true, effect: true, validFrom: true, validUntil: true },
          });

          if (own) {
            const effectiveAllow = own.effect === "ALLOW" && isAccessRuleEffectiveAt(own, now);
            if (!effectiveAllow) {
              return {
                status: "RESTRICTION_BLOCKED",
                reason: own.effect === "DENY" ? "EXPLICIT_DENY" : "INEFFECTIVE_RULE",
              } as const;
            }
          } else {
            const created = await tx.dossierAccessRule.create({
              data: {
                cabinetId: context.cabinetId,
                dossierId,
                membershipId: context.actorMembershipId,
                effect: "ALLOW",
                reason: SELF_ACCESS_REASON,
                createdBy: context.actorUserId,
              },
              select: { id: true },
            });
            selfAccessRuleId = created.id;
          }
        }

        const dossier = await tx.dossier.update({
          where: { id: existing.id },
          data: { ...update, version: { increment: 1 }, updatedBy: context.actorUserId },
          select: DOSSIER_SELECT,
        });
        return {
          status: "OK",
          dossier,
          previousRestricted: existing.isRestricted,
          selfAccessRuleId,
        } as const;
      });
    } catch (error) {
      if (isUniqueViolation(error)) return { status: "CONFLICT" };
      throw error;
    }

    if (outcome.status === "OK") {
      const restrictionChanged = outcome.previousRestricted !== outcome.dossier.isRestricted;
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: restrictionChanged ? "dossier.restriction_changed" : "dossier.updated",
        severity: restrictionChanged ? "WARNING" : "INFO",
        requestId: context.requestId,
        metadata: {
          dossierId,
          fields: Object.keys(update),
          ...(restrictionChanged ? { isRestricted: outcome.dossier.isRestricted } : {}),
        },
      });

      if (outcome.selfAccessRuleId) {
        // A rule the system wrote on the caller's own membership is exactly the
        // kind of self-grant that must be visible in the trail, even though it
        // preserves access rather than widening it.
        await this.audit.record({
          cabinetId: context.cabinetId,
          actorUserId: context.actorUserId,
          action: "dossier.access_rule.self_preserved",
          severity: "WARNING",
          requestId: context.requestId,
          metadata: {
            dossierId,
            accessRuleId: outcome.selfAccessRuleId,
            membershipId: context.actorMembershipId,
            effect: "ALLOW",
          },
        });
      }
    }

    return outcome.status === "OK" ? { status: "OK", dossier: outcome.dossier } : outcome;
  }

  /**
   * Archives a dossier — the only removal a dossier has. `archivedAt` and
   * `status = ARCHIVED` are written together because a database CHECK constraint
   * refuses to let them disagree, and because a file a firm must retain is never
   * actually deleted.
   *
   * Parties, links, and access rules are untouched: archiving a matter must not
   * rewrite the record of who was involved in it.
   */
  async archive(context: DossierContext, dossierId: string): Promise<ArchiveDossierOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "NOT_FOUND", changed: false } as const;

      const existing = await tx.dossier.findFirst({
        where: { id: dossierId },
        select: { id: true, archivedAt: true },
      });
      if (!existing) return { status: "NOT_FOUND", changed: false } as const;
      // Archiving twice is not an error; it is the state the caller asked for.
      if (existing.archivedAt) return { status: "OK", changed: false } as const;

      await tx.dossier.update({
        where: { id: existing.id },
        data: {
          status: "ARCHIVED",
          archivedAt: new Date(),
          archivedBy: context.actorUserId,
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
      });
      return { status: "OK", changed: true } as const;
    });

    if (outcome.changed) {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "dossier.archived",
        requestId: context.requestId,
        metadata: { dossierId },
      });
    }

    return { status: outcome.status };
  }
}
