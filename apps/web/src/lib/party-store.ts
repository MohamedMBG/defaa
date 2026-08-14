import {
  canAccessDossier,
  normalizePartyName,
  type AuthzSubject,
  type CasePartyCreate,
  type CasePartyUpdate,
  type PartyCreate,
  type PartyDuplicateSignal,
  type PartyListQuery,
  type PartyType,
  type PartyUpdate,
} from "@dossier-calm/contracts";

import {
  caseParties as seedCaseParties,
  dossiers,
  parties as seedParties,
  type CaseParty,
  type Dossier,
  type Party,
} from "./mock-data";
import { currentSubject } from "./session";

/**
 * The الأطراف data-access seam.
 *
 * This module is the ONLY place the party UI reads or writes party data, and it
 * mirrors `PartyService`/`CasePartyService` in `apps/api` operation for
 * operation: the same paginated search shape, the same advisory duplicate
 * signals, the same soft unlink, and the same per-dossier filtering evaluated by
 * the real `canAccessDossier` from `@dossier-calm/contracts`.
 *
 * It resolves against the prototype's in-memory fixtures because the web app has
 * no HTTP/session layer yet (no login flow, and dossiers are keyed by reference
 * rather than the UUID the API expects). Wiring the UI to the live API is
 * therefore a replacement of this one module, not a rewrite of the screens.
 *
 * Mutations are in-memory and last for the browser session, exactly like every
 * other interaction in this prototype.
 */

let parties: Party[] = [...seedParties];
let caseParties: CaseParty[] = [...seedCaseParties];
let sequence = 0;

const nextId = (prefix: string) => `${prefix}-local-${(sequence += 1)}`;

/** Reference date of the prototype; a real backend would stamp `updatedAt`. */
const TODAY = "28 يوليوز 2026";

export interface PartyPage {
  items: Party[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}

/** A party's involvement in one dossier, joined with what the UI displays. */
export interface CasePartyView extends CaseParty {
  party: Party;
}

/** A dossier a party is involved in, as shown on the party detail page. */
export interface PartyDossierView {
  caseParty: CaseParty;
  dossier: Dossier;
}

export interface PartyDetail {
  party: Party;
  /** ONLY the dossiers the subject may access — see `accessibleDossierRefs`. */
  dossiers: PartyDossierView[];
}

function matchesSearch(party: Party, search: string): boolean {
  const term = search.trim();
  if (!term) return true;
  const normalized = normalizePartyName(term);
  return (
    normalizePartyName(party.displayName).includes(normalized) ||
    party.nationalId?.toLowerCase() === term.toLowerCase() ||
    party.registrationNumber?.toLowerCase().includes(term.toLowerCase()) ||
    party.iceNumber?.includes(term) ||
    (party.phone?.replace(/\s/g, "").includes(term.replace(/\s/g, "")) ?? false)
  );
}

/**
 * The dossier references the subject may see, evaluated with the production
 * authorization core. `isRestricted` maps to the prototype's `confidential`
 * flag and `isAssigned` to being the responsible member — the same two inputs
 * the API will read from the Dossier model once it exists.
 *
 * Every count and list that mentions a dossier must be filtered through this.
 * Reporting "2 ملفات مرتبطة" when one is restricted discloses the restricted
 * file just as surely as naming it.
 */
export function accessibleDossierRefs(
  refs: readonly string[],
  subject: AuthzSubject = currentSubject,
  memberName?: string,
): Set<string> {
  const visible = new Set<string>();
  for (const ref of new Set(refs)) {
    const dossier = dossiers.find((d) => d.ref === ref);
    if (!dossier) continue;
    const decision = canAccessDossier(subject, {
      isRestricted: dossier.confidential === true,
      isAssigned: memberName !== undefined && dossier.responsible === memberName,
      isExplicitlyAllowed: false,
      isExplicitlyDenied: false,
    });
    if (decision.granted) visible.add(ref);
  }
  return visible;
}

/** Paginated, filtered party search. Never returns the whole table. */
export function listParties(query: PartyListQuery): PartyPage {
  const filtered = parties.filter(
    (party) =>
      (query.type === undefined || party.type === query.type) &&
      matchesSearch(party, query.search ?? ""),
  );

  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.min(query.page, pages);
  const start = (page - 1) * query.pageSize;

  return {
    items: filtered
      .slice()
      .sort((a, b) => a.displayName.localeCompare(b.displayName, "ar"))
      .slice(start, start + query.pageSize),
    total,
    page,
    pageSize: query.pageSize,
    pages,
  };
}

/** How many of a party's dossiers this subject may see. Never the raw total. */
export function accessibleDossierCount(
  partyId: string,
  subject: AuthzSubject = currentSubject,
  memberName?: string,
): number {
  const refs = caseParties.filter((cp) => cp.partyId === partyId).map((cp) => cp.dossierRef);
  return accessibleDossierRefs(refs, subject, memberName).size;
}

export function findParty(partyId: string): Party | undefined {
  return parties.find((p) => p.id === partyId);
}

/**
 * A party with the involvements the subject is allowed to see. A party is
 * deliberately reachable across matters, so this is the disclosure boundary.
 */
export function partyDetail(
  partyId: string,
  subject: AuthzSubject = currentSubject,
  memberName?: string,
): PartyDetail | null {
  const party = findParty(partyId);
  if (!party) return null;

  const links = caseParties.filter((cp) => cp.partyId === partyId);
  const visible = accessibleDossierRefs(
    links.map((cp) => cp.dossierRef),
    subject,
    memberName,
  );

  const related: PartyDossierView[] = [];
  for (const caseParty of links) {
    if (!visible.has(caseParty.dossierRef)) continue;
    const dossier = dossiers.find((d) => d.ref === caseParty.dossierRef);
    if (dossier) related.push({ caseParty, dossier });
  }

  return { party, dossiers: related };
}

/**
 * Advisory duplicate hints, strongest identifier first — mirrors
 * `PartyService.findDuplicates`. Never blocks a create: names are not unique and
 * identifiers are routinely missing from historical files.
 */
export function duplicateCandidates(input: {
  displayName: string;
  nationalId?: string;
  registrationNumber?: string;
  iceNumber?: string;
}): PartyDuplicateSignal[] {
  const searchName = normalizePartyName(input.displayName);
  const signals: PartyDuplicateSignal[] = [];

  for (const party of parties) {
    if (input.nationalId && party.nationalId === input.nationalId) {
      signals.push({ partyId: party.id, reason: "NATIONAL_ID" });
    } else if (input.registrationNumber && party.registrationNumber === input.registrationNumber) {
      signals.push({ partyId: party.id, reason: "REGISTRATION_NUMBER" });
    } else if (input.iceNumber && party.iceNumber === input.iceNumber) {
      signals.push({ partyId: party.id, reason: "ICE" });
    } else if (normalizePartyName(party.displayName) === searchName) {
      signals.push({ partyId: party.id, reason: "NORMALIZED_NAME" });
    }
  }

  return signals.slice(0, 5);
}

export function createParty(input: PartyCreate): {
  party: Party;
  duplicates: PartyDuplicateSignal[];
} {
  const duplicates = duplicateCandidates(input);
  const party: Party = { id: nextId("pt"), updatedAt: TODAY, ...input };
  parties = [party, ...parties];
  return { party, duplicates };
}

/**
 * Updates GLOBAL party identity only. A party's role in a dossier is not
 * reachable from here — that is `updateCaseParty` — so correcting an address can
 * never silently rewrite a legal role. `type` is immutable, as in the API.
 */
export function updateParty(partyId: string, update: PartyUpdate): Party | null {
  const existing = findParty(partyId);
  if (!existing) return null;

  const updated: Party = { ...existing, ...update, updatedAt: TODAY };
  parties = parties.map((p) => (p.id === partyId ? updated : p));
  return updated;
}

/** A dossier's parties, ordered with the firm's own client first. */
export function casePartiesForDossier(dossierRef: string): CasePartyView[] {
  return caseParties
    .filter((cp) => cp.dossierRef === dossierRef)
    .map((cp) => ({ ...cp, party: findParty(cp.partyId)! }))
    .filter((cp) => cp.party !== undefined)
    .sort((a, b) => Number(b.isFirmClient) - Number(a.isFirmClient));
}

/**
 * Links a party to a dossier. Re-adding a party under a role it already holds
 * updates that link rather than creating a second one, matching the API's
 * `(dossier, party, role)` uniqueness.
 */
export function linkPartyToDossier(dossierRef: string, input: CasePartyCreate): CasePartyView {
  const existing = caseParties.find(
    (cp) => cp.dossierRef === dossierRef && cp.partyId === input.partyId && cp.role === input.role,
  );

  const link: CaseParty = {
    id: existing?.id ?? nextId("cp"),
    dossierRef,
    partyId: input.partyId,
    role: input.role,
    roleLabel: input.roleLabel,
    isFirmClient: input.isFirmClient,
    notes: input.notes,
  };

  caseParties = existing
    ? caseParties.map((cp) => (cp.id === existing.id ? link : cp))
    : [...caseParties, link];

  return { ...link, party: findParty(link.partyId)! };
}

/** Changes a party's involvement in one dossier. Touches no global identity. */
export function updateCaseParty(
  casePartyId: string,
  update: CasePartyUpdate,
): CasePartyView | null {
  const existing = caseParties.find((cp) => cp.id === casePartyId);
  if (!existing) return null;

  const updated: CaseParty = {
    ...existing,
    ...update,
    // A free-text label only survives while the role is OTHER.
    roleLabel:
      (update.role ?? existing.role) === "OTHER"
        ? (update.roleLabel ?? existing.roleLabel)
        : undefined,
  };
  caseParties = caseParties.map((cp) => (cp.id === casePartyId ? updated : cp));
  return { ...updated, party: findParty(updated.partyId)! };
}

/**
 * Removes a party FROM a dossier. The party record and its other involvements
 * are untouched — this is an unlink, never a delete.
 */
export function unlinkPartyFromDossier(casePartyId: string): boolean {
  const before = caseParties.length;
  caseParties = caseParties.filter((cp) => cp.id !== casePartyId);
  return caseParties.length !== before;
}

/** Test seam: restores the fixtures so cases do not leak into each other. */
export function resetPartyStore(): void {
  parties = [...seedParties];
  caseParties = [...seedCaseParties];
  sequence = 0;
}

export type { PartyType };
