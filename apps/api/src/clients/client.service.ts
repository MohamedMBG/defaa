import {
  type AuthzSubject,
  type ClientCreate,
  type ClientDossierLink,
  type ClientListQuery,
  type ClientStatus,
  type ClientUpdate,
  hasPermission,
  normalizePartyName,
} from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";

/**
 * الموكل — client management, tenant-scoped (ADR 0013).
 *
 * A client is the firm's REPRESENTATION relationship with a `Party`, never a
 * second copy of that party's identity. Every read here joins the party for its
 * name and type; every identity write is `PartyService.update`, so identity has
 * exactly one writer.
 *
 * Three gates, in this order:
 *
 * 1. the functional permission (`client.view` / `client.create` / `client.update`
 *    / `client.archive`), checked by the route guard and re-checked here for the
 *    two operations that widen or narrow a dossier's client list, so the rule
 *    survives a controller refactor;
 * 2. the cabinet — every query runs inside `PrismaService.withTenant`, so RLS
 *    confines it and possessing a client id is never authorization to read it;
 * 3. for anything touching a dossier, access to THAT dossier, resolved through
 *    {@link DossierAccessResolver}. A client the caller may read can be involved
 *    in files they may not open, and that list — like any count derived from it
 *    — must never disclose those.
 *
 * Being linked to a client grants NO dossier access: nothing here feeds
 * `DossierAccessContext`. An assistant who may see a client still sees only the
 * files their access mode, assignments, and explicit rules allow.
 *
 * WHICH DOSSIERS A CLIENT HAS is not stored on the client. It is
 * `CaseParty.isFirmClient` on the client's party — the single source of truth
 * for موكل المكتب since ADR 0009 — and the link operations below write exactly
 * that flag inside one transaction. There is no second table to disagree.
 */

export interface ClientContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export interface ClientSummary {
  id: string;
  partyId: string;
  reference: string | null;
  status: ClientStatus;
  clientSince: Date | null;
  notes: string | null;
  archivedAt: Date | null;
  /** Read from the linked party. Never stored on the client row. */
  displayName: string;
  partyType: string;
}

/** One dossier a client is the firm's client in, as returned to the caller. */
export interface ClientDossierSummary {
  dossierId: string;
  casePartyId: string;
  internalReference: string;
  title: string;
  status: string;
  stage: string;
  role: string;
  roleLabel: string | null;
}

export interface ClientDetail extends ClientSummary {
  /**
   * ONLY the dossiers the caller may access. A client may be involved in files
   * the caller cannot open, and neither those rows nor a count derived from them
   * may leak.
   */
  dossiers: ClientDossierSummary[];
}

export interface ClientPage {
  items: ClientSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export type CreateClientOutcome =
  | { status: "OK"; client: ClientSummary; restored: boolean }
  /** No such party in this cabinet, or it is archived. */
  | { status: "PARTY_NOT_FOUND" }
  /** This party is already an active client of this cabinet. */
  | { status: "CONFLICT" }
  /** Another client in this cabinet already uses this reference. */
  | { status: "REFERENCE_CONFLICT" };

export type UpdateClientOutcome =
  | { status: "OK"; client: ClientSummary }
  | { status: "NOT_FOUND" }
  | { status: "REFERENCE_CONFLICT" };

export type ArchiveClientOutcome = { status: "OK" | "NOT_FOUND" };

export type ListClientDossiersOutcome =
  | { status: "OK"; dossiers: ClientDossierSummary[] }
  | { status: "NOT_FOUND" };

export type LinkClientDossierOutcome =
  | { status: "OK"; dossier: ClientDossierSummary }
  | { status: "NOT_FOUND" }
  | { status: "DOSSIER_NOT_ACCESSIBLE" }
  /** The client is archived: the firm no longer represents them. */
  | { status: "CLIENT_ARCHIVED" }
  /** This client is already the firm's client in this dossier. */
  | { status: "CONFLICT" }
  | { status: "PERMISSION_DENIED" };

export type UnlinkClientDossierOutcome = {
  status: "OK" | "NOT_FOUND" | "DOSSIER_NOT_ACCESSIBLE" | "PERMISSION_DENIED";
};

export type ListDossierClientsOutcome =
  | { status: "OK"; clients: DossierClientSummary[] }
  | { status: "DOSSIER_NOT_ACCESSIBLE" };

/** A dossier's client, as seen from the dossier workspace. */
export interface DossierClientSummary {
  /** Null when the party is flagged موكل المكتب but not registered as a client. */
  clientId: string | null;
  partyId: string;
  casePartyId: string;
  displayName: string;
  partyType: string;
  role: string;
  roleLabel: string | null;
  reference: string | null;
  status: ClientStatus | null;
}

const CLIENT_SELECT = {
  id: true,
  partyId: true,
  reference: true,
  status: true,
  clientSince: true,
  notes: true,
  archivedAt: true,
  party: { select: { displayName: true, type: true } },
} satisfies Prisma.ClientSelect;

type ClientRow = Prisma.ClientGetPayload<{ select: typeof CLIENT_SELECT }>;

function toSummary(row: ClientRow): ClientSummary {
  const { party, ...client } = row;
  return { ...client, displayName: party.displayName, partyType: party.type };
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

@Injectable()
export class ClientService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  /**
   * Registers a party as this cabinet's client.
   *
   * A second registration of the same party is a CONFLICT, not a second
   * relationship — unlike `Party`, where a suspected duplicate is only advisory
   * because names and identifiers are unreliable. Here the party id is exact, so
   * a duplicate is unambiguous and the database enforces it under concurrency.
   *
   * Registering a party whose client row was archived REVIVES that row instead
   * of inserting a second one, so the relationship keeps one continuous history
   * and the audit trail shows the firm took the client back on.
   */
  async create(context: ClientContext, input: ClientCreate): Promise<CreateClientOutcome> {
    let outcome: CreateClientOutcome;
    try {
      outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        // Tenant-scoped: a party id from another cabinet finds no row here, so a
        // caller cannot adopt a foreign identity by guessing. The composite
        // foreign key refuses it a second time at the database level.
        const party = await tx.party.findFirst({
          where: { id: input.partyId, deletedAt: null },
          select: { id: true },
        });
        if (!party) return { status: "PARTY_NOT_FOUND" } as const;

        const existing = await tx.client.findFirst({
          where: { partyId: party.id },
          select: { id: true, archivedAt: true },
        });

        if (existing && !existing.archivedAt) return { status: "CONFLICT" } as const;

        // Checked here rather than left to the unique constraint alone: under
        // the `dossier_app` role Postgres does not expose the violated
        // constraint's name to Prisma, so a caught P2002 cannot be attributed to
        // one uniqueness or the other. The constraint still backs this against
        // a concurrent insert; the catch below re-reads to classify that race.
        if (input.reference !== undefined) {
          const clash = await tx.client.findFirst({
            where: {
              reference: input.reference,
              ...(existing ? { NOT: { id: existing.id } } : {}),
            },
            select: { id: true },
          });
          if (clash) return { status: "REFERENCE_CONFLICT" } as const;
        }

        if (existing) {
          const restored = await tx.client.update({
            where: { id: existing.id },
            data: {
              reference: input.reference ?? null,
              status: input.status,
              clientSince: input.clientSince ?? null,
              notes: input.notes ?? null,
              archivedAt: null,
              archivedBy: null,
              version: { increment: 1 },
              updatedBy: context.actorUserId,
            },
            select: CLIENT_SELECT,
          });
          return { status: "OK", client: toSummary(restored), restored: true } as const;
        }

        const created = await tx.client.create({
          data: {
            cabinetId: context.cabinetId,
            partyId: party.id,
            reference: input.reference,
            status: input.status,
            clientSince: input.clientSince,
            notes: input.notes,
            createdBy: context.actorUserId,
            updatedBy: context.actorUserId,
          },
          select: CLIENT_SELECT,
        });
        return { status: "OK", client: toSummary(created), restored: false } as const;
      });
    } catch (error) {
      // Only reachable when a concurrent insert beat the checks above. Postgres
      // does not tell the `dossier_app` role which constraint fired, so the race
      // is classified by re-reading what now exists.
      if (isUniqueViolation(error)) return this.classifyCreateConflict(context, input);
      throw error;
    }

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: outcome.restored ? "client.restored" : "client.created",
        requestId: context.requestId,
        // Ids and closed vocabulary only — never the client's name, reference,
        // or notes, which are identity and confidential content (§6).
        metadata: {
          clientId: outcome.client.id,
          partyId: outcome.client.partyId,
          status: outcome.client.status,
        },
      });
    }

    return outcome;
  }

  /**
   * Paginated client list, bounded by the schema. Search runs in the database
   * against the party's indexed, accent-folded columns, never by loading rows
   * and filtering in memory. Archived clients are excluded unless asked for.
   */
  async list(context: ClientContext, query: ClientListQuery): Promise<ClientPage> {
    const filters: Prisma.ClientWhereInput[] = [];
    if (!query.includeArchived) filters.push({ archivedAt: null });
    if (query.status) filters.push({ status: query.status });
    if (query.search) {
      const search = query.search.trim();
      filters.push({
        OR: [
          { reference: { equals: search } },
          { party: { searchName: { contains: normalizePartyName(search) } } },
          { party: { nationalId: { equals: search } } },
          { party: { registrationNumber: { equals: search } } },
          { party: { iceNumber: { equals: search } } },
        ],
      });
    }

    const where: Prisma.ClientWhereInput = filters.length > 0 ? { AND: filters } : {};
    const skip = (query.page - 1) * query.pageSize;

    const [rows, total] = await this.prisma.withTenant(context.cabinetId, (tx) =>
      Promise.all([
        tx.client.findMany({
          where,
          select: CLIENT_SELECT,
          orderBy: [{ party: { displayName: "asc" } }, { id: "asc" }],
          skip,
          take: query.pageSize,
        }),
        tx.client.count({ where }),
      ]),
    );

    return {
      items: rows.map(toSummary),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /**
   * Reads one client with the dossiers the caller is allowed to see. A client in
   * another cabinet is null here, indistinguishable from one that never existed.
   */
  async findById(context: ClientContext, clientId: string): Promise<ClientDetail | null> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const client = await tx.client.findFirst({
        where: { id: clientId },
        select: CLIENT_SELECT,
      });
      if (!client) return null;

      const dossiers = await this.resolveDossiers(tx, context, client.partyId);
      return { ...toSummary(client), dossiers };
    });
  }

  /**
   * Updates the RELATIONSHIP — reference, status, since-date, notes. It cannot
   * reach the party's identity (that is `PATCH /parties/:id`), the party link
   * itself, or the archive fields; the schema does not declare them and rejects
   * them rather than ignoring them.
   */
  async update(
    context: ClientContext,
    clientId: string,
    update: ClientUpdate,
  ): Promise<UpdateClientOutcome> {
    let outcome: UpdateClientOutcome;
    try {
      outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        const existing = await tx.client.findFirst({
          where: { id: clientId },
          select: { id: true },
        });
        if (!existing) return { status: "NOT_FOUND" } as const;

        const client = await tx.client.update({
          where: { id: existing.id },
          data: { ...update, version: { increment: 1 }, updatedBy: context.actorUserId },
          select: CLIENT_SELECT,
        });
        return { status: "OK", client: toSummary(client) } as const;
      });
    } catch (error) {
      // `reference` is the only uniqueness an update can violate — the schema
      // does not let it reach `partyId` — so this needs no classification.
      if (isUniqueViolation(error)) return { status: "REFERENCE_CONFLICT" };
      throw error;
    }

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "client.updated",
        requestId: context.requestId,
        // Field NAMES, never their values: `notes` is confidential relationship
        // content and `reference` is business data (§6).
        metadata: {
          clientId,
          partyId: outcome.client.partyId,
          fields: Object.keys(update),
          status: outcome.client.status,
        },
      });
    }

    return outcome;
  }

  /**
   * Archives a client — the only removal a client has, matching the dossier
   * convention. `archivedAt` and `status = ARCHIVED` are written together
   * because a CHECK constraint refuses to let them disagree.
   *
   * The party, its case links, and every `isFirmClient` flag are untouched: the
   * firm no longer represents this client going forward, and the record of who
   * it acted for in a past matter is legal history.
   */
  async archive(context: ClientContext, clientId: string): Promise<ArchiveClientOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await tx.client.findFirst({
        where: { id: clientId },
        select: { id: true, partyId: true, archivedAt: true },
      });
      if (!existing) return { status: "NOT_FOUND", changed: false } as const;
      // Archiving twice is not an error; it is the state the caller asked for.
      if (existing.archivedAt) return { status: "OK", changed: false } as const;

      await tx.client.update({
        where: { id: existing.id },
        data: {
          status: "ARCHIVED",
          archivedAt: new Date(),
          archivedBy: context.actorUserId,
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
      });
      return { status: "OK", changed: true, partyId: existing.partyId } as const;
    });

    if (outcome.changed) {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "client.archived",
        requestId: context.requestId,
        metadata: { clientId, partyId: outcome.partyId },
      });
    }

    return { status: outcome.status };
  }

  /** The client's dossiers, filtered to the ones this caller may open. */
  async listDossiers(context: ClientContext, clientId: string): Promise<ListClientDossiersOutcome> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const client = await tx.client.findFirst({
        where: { id: clientId },
        select: { partyId: true },
      });
      if (!client) return { status: "NOT_FOUND" } as const;

      return { status: "OK", dossiers: await this.resolveDossiers(tx, context, client.partyId) };
    });
  }

  /**
   * Records that the firm acts for this client in this dossier.
   *
   * The write lands on `CaseParty` with `isFirmClient = true`, because that flag
   * is the single source of truth for موكل المكتب (ADR 0009). There is nothing
   * else to keep in sync, which is the whole reason no link table exists.
   *
   * Four gates: `client.update` on the caller (re-checked here, as the route
   * guard is not the last line of defence), the client must exist and not be
   * archived, the dossier must be one the caller can actually open, and the same
   * client must not already be the firm's client in it.
   *
   * A party already in the file under this role has their existing link REVIVED
   * and flagged, rather than a second row inserted — matching
   * `CasePartyService.linkToDossier`, and required by the
   * `(dossier, party, role)` unique constraint.
   */
  async linkDossier(
    context: ClientContext,
    clientId: string,
    input: ClientDossierLink,
  ): Promise<LinkClientDossierOutcome> {
    if (!hasPermission(context.actorSubject, "client.update")) {
      return { status: "PERMISSION_DENIED" };
    }

    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const client = await tx.client.findFirst({
        where: { id: clientId },
        select: { id: true, partyId: true, archivedAt: true },
      });
      if (!client) return { status: "NOT_FOUND" } as const;
      if (client.archivedAt) return { status: "CLIENT_ARCHIVED" } as const;

      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        input.dossierId,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

      // Already our client in this file — under any role. Silently re-flagging
      // would tell the caller nothing changed when they believe it did.
      const alreadyClient = await tx.caseParty.findFirst({
        where: {
          dossierId: input.dossierId,
          partyId: client.partyId,
          isFirmClient: true,
          deletedAt: null,
        },
        select: { id: true },
      });
      if (alreadyClient) return { status: "CONFLICT" } as const;

      const existingLink = await tx.caseParty.findFirst({
        where: { dossierId: input.dossierId, partyId: client.partyId, role: input.role },
        select: { id: true },
      });

      const data = {
        role: input.role,
        roleLabel: input.roleLabel ?? null,
        isFirmClient: true,
        notes: input.notes ?? null,
        updatedBy: context.actorUserId,
      };

      const caseParty = existingLink
        ? await tx.caseParty.update({
            where: { id: existingLink.id },
            data: { ...data, deletedAt: null, deletedBy: null, version: { increment: 1 } },
            select: { id: true, role: true, roleLabel: true },
          })
        : await tx.caseParty.create({
            data: {
              ...data,
              cabinetId: context.cabinetId,
              dossierId: input.dossierId,
              partyId: client.partyId,
              createdBy: context.actorUserId,
            },
            select: { id: true, role: true, roleLabel: true },
          });

      const dossier = await tx.dossier.findFirstOrThrow({
        where: { id: input.dossierId },
        select: { id: true, internalReference: true, title: true, status: true, stage: true },
      });

      return {
        status: "OK",
        partyId: client.partyId,
        dossier: {
          dossierId: dossier.id,
          casePartyId: caseParty.id,
          internalReference: dossier.internalReference,
          title: dossier.title,
          status: dossier.status,
          stage: dossier.stage,
          role: caseParty.role,
          roleLabel: caseParty.roleLabel,
        },
      } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "client.linked_to_dossier",
        requestId: context.requestId,
        metadata: {
          clientId,
          partyId: outcome.partyId,
          dossierId: outcome.dossier.dossierId,
          casePartyId: outcome.dossier.casePartyId,
          role: outcome.dossier.role,
        },
      });
      return { status: "OK", dossier: outcome.dossier };
    }

    return outcome;
  }

  /**
   * Ends the representation IN ONE DOSSIER: `isFirmClient` is cleared on the
   * client's links in that file.
   *
   * The party is deliberately NOT removed from the dossier. They were involved
   * in the matter and that record is legal history; what changed is that the
   * firm no longer acts for them in it. Removing them from the file entirely is
   * `DELETE /dossiers/:dossierId/parties/:casePartyId`, a different act with a
   * different permission.
   */
  async unlinkDossier(
    context: ClientContext,
    clientId: string,
    dossierId: string,
  ): Promise<UnlinkClientDossierOutcome> {
    if (!hasPermission(context.actorSubject, "client.update")) {
      return { status: "PERMISSION_DENIED" };
    }

    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const client = await tx.client.findFirst({
        where: { id: clientId },
        select: { partyId: true },
      });
      if (!client) return { status: "NOT_FOUND" } as const;

      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

      const links = await tx.caseParty.findMany({
        where: { dossierId, partyId: client.partyId, isFirmClient: true, deletedAt: null },
        select: { id: true },
      });
      if (links.length === 0) return { status: "NOT_FOUND" } as const;

      await tx.caseParty.updateMany({
        where: { id: { in: links.map((link) => link.id) } },
        data: { isFirmClient: false, updatedBy: context.actorUserId, version: { increment: 1 } },
      });

      return {
        status: "OK",
        partyId: client.partyId,
        casePartyIds: links.map((l) => l.id),
      } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "client.unlinked_from_dossier",
        requestId: context.requestId,
        metadata: {
          clientId,
          partyId: outcome.partyId,
          dossierId,
          casePartyIds: outcome.casePartyIds,
        },
      });
    }

    return { status: outcome.status };
  }

  /**
   * The clients of one dossier, for the dossier workspace.
   *
   * Derived from `case_parties.is_firm_client` and joined to `clients` where a
   * registration exists. `clientId` is null for a party flagged موكل المكتب who
   * has not been registered as a client — data from before this model existed,
   * or a party linked through the party API. That is a real state, and reporting
   * it honestly is better than hiding the row or inventing a client for it.
   */
  async listForDossier(
    context: ClientContext,
    dossierId: string,
  ): Promise<ListDossierClientsOutcome> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_ACCESSIBLE" } as const;

      // One query with the party and its client registration joined: the
      // workspace needs the name beside the role, and fetching per link is an
      // N+1.
      const links = await tx.caseParty.findMany({
        where: { dossierId, isFirmClient: true, deletedAt: null },
        select: {
          id: true,
          partyId: true,
          role: true,
          roleLabel: true,
          party: {
            select: {
              displayName: true,
              type: true,
              clients: { select: { id: true, reference: true, status: true } },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      });

      return {
        status: "OK",
        clients: links.map((link) => {
          // At most one by the (cabinet, party) unique constraint.
          const registration = link.party.clients[0];
          return {
            clientId: registration?.id ?? null,
            partyId: link.partyId,
            casePartyId: link.id,
            displayName: link.party.displayName,
            partyType: link.party.type,
            role: link.role,
            roleLabel: link.roleLabel,
            reference: registration?.reference ?? null,
            status: registration?.status ?? null,
          };
        }),
      } as const;
    });
  }

  /**
   * Which uniqueness a concurrent insert violated. The party registration is
   * reported in preference to the reference: it is the more fundamental of the
   * two, and it is the one the caller cannot resolve by picking another number.
   */
  private async classifyCreateConflict(
    context: ClientContext,
    input: ClientCreate,
  ): Promise<CreateClientOutcome> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const byParty = await tx.client.findFirst({
        where: { partyId: input.partyId },
        select: { id: true },
      });
      if (byParty) return { status: "CONFLICT" } as const;
      return { status: "REFERENCE_CONFLICT" } as const;
    });
  }

  /**
   * The dossiers a party is the firm's client in, narrowed to the ones this
   * caller may open. Runs inside an existing tenant transaction.
   */
  private async resolveDossiers(
    tx: Prisma.TransactionClient,
    context: ClientContext,
    partyId: string,
  ): Promise<ClientDossierSummary[]> {
    const links = await tx.caseParty.findMany({
      where: { partyId, isFirmClient: true, deletedAt: null },
      select: {
        id: true,
        dossierId: true,
        role: true,
        roleLabel: true,
        dossier: {
          select: { internalReference: true, title: true, status: true, stage: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    if (links.length === 0) return [];

    const visible = await this.dossierAccess.accessibleDossierIds(
      tx,
      context.actorSubject,
      context.actorMembershipId,
      links.map((link) => link.dossierId),
    );

    return links
      .filter((link) => visible.has(link.dossierId))
      .map((link) => ({
        dossierId: link.dossierId,
        casePartyId: link.id,
        internalReference: link.dossier.internalReference,
        title: link.dossier.title,
        status: link.dossier.status,
        stage: link.dossier.stage,
        role: link.role,
        roleLabel: link.roleLabel,
      }));
  }
}
