import {
  PARTY_ROLES,
  PARTY_TYPES,
  isEntityPartyType,
  type PartyDuplicateSignal,
  type PartyRole,
  type PartyType,
} from "@dossier-calm/contracts";

/**
 * The single mapping from backend party vocabularies to the Arabic catalogue.
 *
 * The vocabularies themselves come from `@dossier-calm/contracts` — the same
 * source the API and the database enums use — so a role added there surfaces
 * here instead of drifting into a hand-maintained second list. Nothing in the UI
 * may switch on a raw type or role string; every component resolves its label
 * through these helpers.
 */

export const partyTypeKey = (type: PartyType): string => `party.type.${type}`;
export const partyRoleKey = (role: PartyRole): string => `party.role.${role}`;
export const duplicateReasonKey = (reason: PartyDuplicateSignal["reason"]): string =>
  `party.duplicate.${reason}`;

/** Party types in the order they are offered in forms and filters. */
export const PARTY_TYPE_OPTIONS: readonly PartyType[] = PARTY_TYPES;

/** Legal roles in the order they are offered when linking a party to a file. */
export const PARTY_ROLE_OPTIONS: readonly PartyRole[] = PARTY_ROLES;

/** Type filters on the parties list. `null` means "all types". */
export const PARTY_TYPE_FILTERS: readonly { value: PartyType | null; labelKey: string }[] = [
  { value: null, labelKey: "parties.filter.all" },
  { value: "PERSON", labelKey: "parties.filter.person" },
  { value: "COMPANY", labelKey: "parties.filter.company" },
  { value: "ORGANIZATION", labelKey: "parties.filter.organization" },
  { value: "ADMINISTRATION", labelKey: "parties.filter.administration" },
];

/**
 * Which identifier represents this party in a list: a person is identified by a
 * CIN, a legal entity by its commercial registration. Prevents the UI from
 * offering a company a national identity number, which the API rejects anyway.
 */
export function identifierFor(party: {
  type: PartyType;
  nationalId?: string | null;
  registrationNumber?: string | null;
}): string | null {
  return isEntityPartyType(party.type)
    ? (party.registrationNumber ?? null)
    : (party.nationalId ?? null);
}

/** The name field is labelled differently for a human and for an entity. */
export function nameFieldKey(type: PartyType): string {
  return isEntityPartyType(type) ? "party.field.entityName" : "party.field.displayName";
}

export { isEntityPartyType };
export type { PartyRole, PartyType };
