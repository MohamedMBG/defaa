import {
  type AuthzSubject,
  type PartyClientLink,
  type PartyCreate,
  type PartyDuplicateSignal,
  type PartyListQuery,
  type PartyType,
  type PartyUpdate,
  type PartyValidationIssue,
  hasPermission,
  normalizePartyName,
  validatePartyUpdateForType,
} from "@defaa/contracts";
import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { PrismaService } from "../prisma.service.js";
import { DossierAccessResolver } from "./dossier-access.resolver.js";

/**
 * Party (الطرف) identity management, tenant-scoped.
 *
 * Every read and write goes through `PrismaService.withTenant`, so RLS confines
 * it to the caller's cabinet. No method takes a cabinetId from the caller's
 * payload: it comes from the authenticated session, and possessing a party id is
 * never authorization to read it.
 */

export interface PartyContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export interface PartySummary {
  id: string;
  type: PartyType;
  displayName: string;
  nationalId: string | null;
  registrationNumber: string | null;
  iceNumber: string | null;
  legalRepresentative: string | null;
  phone: string | null;
  email: string | null;
  addressLine: string | null;
  city: string | null;
  notes: string | null;
}

/** A party's involvement in one dossier, as returned to the caller. */
export interface CasePartySummary {
  id: string;
  dossierId: string;
  partyId: string;
  role: string;
  roleLabel: string | null;
  isFirmClient: boolean;
  notes: string | null;
}

/**
 * A party as read back through `GET /parties` and `GET /parties/:id`.
 *
 * `client` is the party's CURRENT representation relationship (ADR 0013): the
 * non-archived Client row, or null when there is none or it was archived. The
 * key is ABSENT — not null — for a member without `client.view`, because "the
 * firm represents this person" is client data the party permission does not
 * cover, and a null would itself read as "not a client".
 */
export interface PartyListItem extends PartySummary {
  client?: PartyClientLink | null;
}

export interface PartyDetail extends PartyListItem {
  /**
   * ONLY the dossiers the caller may access. A party the caller may read can be
   * involved in files they may not, and this list — like any count derived from
   * it — must never disclose those.
   */
  caseParties: CasePartySummary[];
}

export interface PartyPage {
  items: PartyListItem[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * `CLIENT_VIEW_REQUIRED`: the caller filtered on `isClient` without holding
 * `client.view`. Refused rather than ignored — silently dropping the filter
 * would return a list the caller would misread as filtered.
 */
export type ListPartiesOutcome =
  | { status: "OK"; page: PartyPage }
  | { status: "CLIENT_VIEW_REQUIRED" };

export type CreatePartyOutcome = {
  status: "OK";
  party: PartySummary;
  /** Advisory duplicate hints; the create already succeeded. */
  duplicates: PartyDuplicateSignal[];
};

export type UpdatePartyOutcome =
  | { status: "OK"; party: PartySummary }
  | { status: "NOT_FOUND" }
  | { status: "INVALID"; issues: PartyValidationIssue[] };

const PARTY_SELECT = {
  id: true,
  type: true,
  displayName: true,
  nationalId: true,
  registrationNumber: true,
  iceNumber: true,
  legalRepresentative: true,
  phone: true,
  email: true,
  addressLine: true,
  city: true,
  notes: true,
} satisfies Prisma.PartySelect;

const CASE_PARTY_SELECT = {
  id: true,
  dossierId: true,
  partyId: true,
  role: true,
  roleLabel: true,
  isFirmClient: true,
  notes: true,
} satisfies Prisma.CasePartySelect;

/**
 * The party's live representation relationship, fetched as a relation select on
 * the party query itself — one statement for the whole page, never a lookup per
 * row. `Client` is unique per (cabinet, party), so `take: 1` only bounds the
 * shape; archiving keeps the row (ADR 0013), hence the `archivedAt` filter.
 */
const CLIENT_LINK_ARGS = {
  where: { archivedAt: null },
  select: { id: true, status: true, reference: true },
  take: 1,
} satisfies Prisma.Party$clientsArgs;

/** Collapses the relation array into the single `client` field of the contract. */
function withClientLink<T extends { clients: PartyClientLink[] }>({
  clients,
  ...party
}: T): Omit<T, "clients"> & { client: PartyClientLink | null } {
  return { ...party, client: clients[0] ?? null };
}

function canSeeClients(context: PartyContext): boolean {
  return hasPermission(context.actorSubject, "client.view");
}

@Injectable()
export class PartyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  /**
   * Creates a party. Never blocks on a suspected duplicate: names are not unique
   * and identifiers are often missing, so a possible match is reported back for
   * a human to merge rather than used to refuse a legitimate record.
   */
  async create(context: PartyContext, input: PartyCreate): Promise<CreatePartyOutcome> {
    const searchName = normalizePartyName(input.displayName);

    const { party, duplicates } = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const candidates = await this.findDuplicates(tx, input, searchName);
      const created = await tx.party.create({
        data: {
          cabinetId: context.cabinetId,
          type: input.type,
          displayName: input.displayName,
          searchName,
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
        },
        select: PARTY_SELECT,
      });
      return { party: created, duplicates: candidates };
    });

    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "party.created",
      requestId: context.requestId,
      // Ids and type only — never the party's name or identifiers (§6).
      metadata: { partyId: party.id, type: party.type, duplicateCandidates: duplicates.length },
    });

    return { status: "OK", party, duplicates };
  }

  /**
   * Updates GLOBAL party identity. It cannot reach a party's role in any
   * dossier: that is `CasePartyService.updateLink`, so correcting an address can
   * never silently rewrite a legal role. The stored `type` drives identifier
   * validation and is itself immutable.
   */
  async update(
    context: PartyContext,
    partyId: string,
    update: PartyUpdate,
  ): Promise<UpdatePartyOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await tx.party.findFirst({
        where: { id: partyId, deletedAt: null },
        select: { id: true, type: true },
      });
      if (!existing) return { status: "NOT_FOUND" } as const;

      const validation = validatePartyUpdateForType(existing.type, update);
      if (!validation.valid) return { status: "INVALID", issues: validation.issues } as const;

      const party = await tx.party.update({
        where: { id: existing.id },
        data: {
          ...update,
          ...(update.displayName !== undefined
            ? { searchName: normalizePartyName(update.displayName) }
            : {}),
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
        select: PARTY_SELECT,
      });
      return { status: "OK", party } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "party.updated",
        requestId: context.requestId,
        metadata: { partyId, fields: Object.keys(update) },
      });
    }

    return outcome;
  }

  /**
   * Reads one party with the dossier links the caller is allowed to see.
   * A party in another cabinet is NOT_FOUND, indistinguishable from one that
   * does not exist.
   */
  async findById(context: PartyContext, partyId: string): Promise<PartyDetail | null> {
    const includeClient = canSeeClients(context);

    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const where = { id: partyId, deletedAt: null };
      const select = {
        ...PARTY_SELECT,
        caseParties: { where: { deletedAt: null }, select: CASE_PARTY_SELECT },
      };
      // Two typed branches rather than a conditional select: for a member
      // without client.view the relationship is never read at all.
      const party = includeClient
        ? await tx.party
            .findFirst({ where, select: { ...select, clients: CLIENT_LINK_ARGS } })
            .then((row) => (row ? withClientLink(row) : null))
        : await tx.party.findFirst({ where, select });
      if (!party) return null;

      const visible = await this.dossierAccess.accessibleDossierIds(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        party.caseParties.map((link) => link.dossierId),
      );

      return {
        ...party,
        caseParties: party.caseParties.filter((link) => visible.has(link.dossierId)),
      };
    });
  }

  /**
   * Paginated party search. Bounded by construction — the schema caps `pageSize`
   * — so no caller can ask for the whole table. Matching runs in the database
   * against indexed columns, never by loading rows and filtering in memory.
   *
   * With `client.view`, each item carries its live client relationship and the
   * list can be narrowed with `isClient`; the filter and the count share one
   * `where`, so `total` always describes the filtered set.
   */
  async list(context: PartyContext, query: PartyListQuery): Promise<ListPartiesOutcome> {
    const includeClient = canSeeClients(context);
    if (query.isClient !== undefined && !includeClient) {
      return { status: "CLIENT_VIEW_REQUIRED" };
    }

    const where: Prisma.PartyWhereInput = { deletedAt: null };
    if (query.type) where.type = query.type;
    if (query.search) {
      const search = query.search.trim();
      where.OR = [
        { searchName: { contains: normalizePartyName(search) } },
        { nationalId: { equals: search } },
        { registrationNumber: { equals: search } },
        { iceNumber: { equals: search } },
        { phone: { contains: search } },
      ];
    }
    // An archived client is a former client: on the "not represented" side.
    if (query.isClient === true) where.clients = { some: { archivedAt: null } };
    if (query.isClient === false) where.clients = { none: { archivedAt: null } };

    const page = {
      where,
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    } satisfies Prisma.PartyFindManyArgs;

    const [items, total] = await this.prisma.withTenant(context.cabinetId, (tx) =>
      Promise.all([
        includeClient
          ? tx.party
              .findMany({ ...page, select: { ...PARTY_SELECT, clients: CLIENT_LINK_ARGS } })
              .then((rows): PartyListItem[] => rows.map(withClientLink))
          : tx.party.findMany({ ...page, select: PARTY_SELECT }),
        tx.party.count({ where }),
      ]),
    );

    return {
      status: "OK",
      page: { items, total, page: query.page, pageSize: query.pageSize },
    };
  }

  /**
   * Archives a party (soft delete). Its case links are left intact: a party is
   * removed from a dossier one link at a time, and archiving the identity must
   * not rewrite the history of who was involved in a file.
   */
  async archive(context: PartyContext, partyId: string): Promise<{ status: "OK" | "NOT_FOUND" }> {
    const found = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await tx.party.findFirst({
        where: { id: partyId, deletedAt: null },
        select: { id: true },
      });
      if (!existing) return false;

      await tx.party.update({
        where: { id: existing.id },
        data: {
          deletedAt: new Date(),
          deletedBy: context.actorUserId,
          version: { increment: 1 },
        },
      });
      return true;
    });

    if (!found) return { status: "NOT_FOUND" };

    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "party.archived",
      requestId: context.requestId,
      metadata: { partyId },
    });

    return { status: "OK" };
  }

  /**
   * Advisory duplicate hints, strongest signal first. Runs inside the caller's
   * tenant transaction, so it can only ever match parties in the same cabinet.
   */
  private async findDuplicates(
    tx: Prisma.TransactionClient,
    input: PartyCreate,
    searchName: string,
  ): Promise<PartyDuplicateSignal[]> {
    const identifierMatches: { field: PartyDuplicateSignal["reason"]; value?: string }[] = [
      { field: "NATIONAL_ID", value: input.nationalId },
      { field: "REGISTRATION_NUMBER", value: input.registrationNumber },
      { field: "ICE", value: input.iceNumber },
    ];

    const where: Prisma.PartyWhereInput[] = [{ searchName }];
    if (input.nationalId) where.push({ nationalId: input.nationalId });
    if (input.registrationNumber) where.push({ registrationNumber: input.registrationNumber });
    if (input.iceNumber) where.push({ iceNumber: input.iceNumber });

    const rows = await tx.party.findMany({
      where: { deletedAt: null, OR: where },
      select: {
        id: true,
        searchName: true,
        nationalId: true,
        registrationNumber: true,
        iceNumber: true,
      },
      take: 10,
    });

    return rows.map((row) => {
      for (const { field, value } of identifierMatches) {
        const stored =
          field === "NATIONAL_ID"
            ? row.nationalId
            : field === "REGISTRATION_NUMBER"
              ? row.registrationNumber
              : row.iceNumber;
        if (value && stored === value) return { partyId: row.id, reason: field };
      }
      return { partyId: row.id, reason: "NORMALIZED_NAME" as const };
    });
  }
}
