import {
  DOSSIER_INTAKE_PARTIES_MAX,
  type DossierCategory,
  type DossierStage,
  type PartyRole,
  type PartyType,
} from "@defaa/contracts";

/**
 * Pure form state for opening a file, and the payload it becomes.
 *
 * Two concepts travel together here: the matter itself and الأطراف — everyone
 * the matter is about, the firm's own client included. The lawyer adds the
 * people involved once, in one list, and then marks which of them the firm
 * represents. That mark is the only thing that makes a party الموكل; a party is
 * never a client merely because it was added first or because of its role (the
 * firm's client is the مدعي in one matter and the مدعى عليه in the next, ADR
 * 0009).
 *
 * The marked row becomes `client` in `dossierCreateSchema` and every other row
 * becomes an entry of `parties`. The dossier, the client link (and the Client
 * record when the chosen party is not one yet), every new party identity and
 * every `CaseParty` row are one atomic write server-side, so a half-opened file
 * with its client but without its opponent is not a state the API can leave.
 *
 * A row is either an existing identity (`partyId`, and `clientId` when the
 * cabinet already represents it) or a name typed in the picker, which the API
 * records as a new party. Nothing here decides permissions: the API refuses a
 * new party without `party.manage` and a new client without `client.create`.
 *
 * Kept out of the dialog component so it can be tested directly: Radix's Select
 * cannot be driven from jsdom, so the shape of what leaves the form is checked
 * against `dossierCreateSchema` rather than through a click sequence.
 */

/** Statuses a new dossier may carry. ARCHIVED is `DELETE /dossiers/:id`, never a form value. */
export const CREATABLE_DOSSIER_STATUSES = ["DRAFT", "ACTIVE", "STAYED", "CLOSED"] as const;
export type CreatableDossierStatus = (typeof CREATABLE_DOSSIER_STATUSES)[number];

/**
 * The API accepts at most this many parties besides the client in one intake
 * write; further parties are linked from the file workspace.
 */
export const MAX_INTAKE_OTHER_PARTIES = DOSSIER_INTAKE_PARTIES_MAX;

/** Something the picker offers: an existing identity, or a name to record. */
export interface IntakePartyCandidate {
  /** Existing party identity. Absent for a name typed in the picker. */
  partyId?: string;
  /** Present when the cabinet already represents this party. */
  clientId?: string;
  displayName: string;
  type: PartyType;
}

/** One row of the الأطراف list. */
export interface IntakeParty extends IntakePartyCandidate {
  /** Stable row key: the party id for an existing identity, a local id otherwise. */
  key: string;
  /** This party's legal role in THIS file. */
  role: PartyRole;
  /** Free text, only meaningful with role OTHER. */
  roleLabel: string;
}

export interface DossierIntakeValues {
  internalReference: string;
  courtReference: string;
  title: string;
  category: DossierCategory;
  stage: DossierStage;
  status: CreatableDossierStatus;
  court: string;
  city: string;
  openedAt: string;
  /** Everyone involved in the matter, in the order the lawyer added them. */
  parties: IntakeParty[];
  /** The row the firm represents — الموكل. Empty until the lawyer marks one. */
  clientKey: string;
}

/** Mirrors `dossierCreateSchema`'s own defaults so the form opens where the API would land. */
export const emptyDossierIntakeValues: DossierIntakeValues = {
  internalReference: "",
  courtReference: "",
  title: "",
  category: "OTHER",
  stage: "INTAKE",
  status: "DRAFT",
  court: "",
  city: "",
  openedAt: "",
  parties: [],
  clientKey: "",
};

let localKeySequence = 0;

/** True when the list already holds this existing identity. */
export function hasIntakeParty(values: DossierIntakeValues, partyId: string): boolean {
  return values.parties.some((party) => party.partyId === partyId);
}

/**
 * Adds a party to the list.
 *
 * The first party is marked الموكل and defaults to PLAINTIFF, because a lawyer
 * almost always starts with the person who walked in; every later party
 * defaults to DEFENDANT, the usual other side. Both are only defaults the
 * lawyer changes in the row — never an inference about the matter.
 *
 * The same existing identity is never added twice: it would become two
 * `CaseParty` rows for one person in one file. `canMarkClient` is false when
 * the member could not turn this party into a client (no `client.create` and
 * the party is not one yet), so the automatic mark is not made on their behalf.
 */
export function addIntakeParty(
  values: DossierIntakeValues,
  candidate: IntakePartyCandidate,
  { canMarkClient = true }: { canMarkClient?: boolean } = {},
): DossierIntakeValues {
  if (candidate.partyId && hasIntakeParty(values, candidate.partyId)) return values;
  const displayName = candidate.displayName.trim();
  if (displayName === "") return values;

  const isFirst = values.parties.length === 0;
  localKeySequence += 1;
  const row: IntakeParty = {
    ...candidate,
    displayName,
    key: candidate.partyId ?? `new-${localKeySequence}`,
    role: isFirst ? "PLAINTIFF" : "DEFENDANT",
    roleLabel: "",
  };
  const markAsClient = isFirst && (Boolean(candidate.clientId) || canMarkClient);

  return {
    ...values,
    parties: [...values.parties, row],
    clientKey: markAsClient ? row.key : values.clientKey,
  };
}

/**
 * Removes a row. Removing الموكل clears the mark rather than passing it to
 * another row: who the firm represents is a deliberate choice, so the lawyer is
 * asked again instead of the next name in the list silently becoming the client.
 */
export function removeIntakeParty(values: DossierIntakeValues, key: string): DossierIntakeValues {
  return {
    ...values,
    parties: values.parties.filter((party) => party.key !== key),
    clientKey: values.clientKey === key ? "" : values.clientKey,
  };
}

export function updateIntakeParty(
  values: DossierIntakeValues,
  key: string,
  patch: Partial<Pick<IntakeParty, "role" | "roleLabel">>,
): DossierIntakeValues {
  return {
    ...values,
    parties: values.parties.map((party) => (party.key === key ? { ...party, ...patch } : party)),
  };
}

/** Empty optional text is absent, not an empty string — the schema rejects `""`. */
function optional(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

/** The role pair every CaseParty write carries. */
function roleOf(party: IntakeParty) {
  return {
    role: party.role,
    // A free-text label is only valid with role OTHER — the API rejects it otherwise.
    roleLabel: party.role === "OTHER" ? optional(party.roleLabel) : undefined,
  };
}

/** A name typed in the picker: the API records it as a new identity. */
function newPartyOf(party: IntakeParty) {
  return { type: party.type, displayName: party.displayName.trim() };
}

/**
 * The client block: an existing client by `clientId`, an existing party the
 * firm starts representing by `partyId`, or a brand-new identity by `party`.
 * Exactly one of the three — the schema refuses more.
 */
function clientOf(party: IntakeParty) {
  if (party.clientId) return { clientId: party.clientId, ...roleOf(party) };
  if (party.partyId) return { partyId: party.partyId, ...roleOf(party) };
  return { party: newPartyOf(party), ...roleOf(party) };
}

function otherPartyOf(party: IntakeParty) {
  return party.partyId
    ? { partyId: party.partyId, ...roleOf(party) }
    : { party: newPartyOf(party), ...roleOf(party) };
}

/** The rows sent as `parties`, in list order — every row except الموكل. */
function otherParties(values: DossierIntakeValues): IntakeParty[] {
  return values.parties.filter((party) => party.key !== values.clientKey);
}

export function toDossierCreateInput(values: DossierIntakeValues): unknown {
  const client = values.parties.find((party) => party.key === values.clientKey);
  return {
    // No marked client produces no `client` key, which the schema refuses — the
    // dialog names that error itself before the schema runs.
    client: client ? clientOf(client) : undefined,
    parties: otherParties(values).map(otherPartyOf),
    internalReference: optional(values.internalReference),
    courtReference: optional(values.courtReference),
    title: values.title.trim(),
    category: values.category,
    stage: values.stage,
    status: values.status,
    court: optional(values.court),
    city: optional(values.city),
    openedAt: values.openedAt === "" ? undefined : new Date(values.openedAt),
    // `isRestricted` is deliberately not offered here: setting it needs
    // `dossier.restrict`, and confidentiality is a decision about an existing
    // matter rather than a checkbox on the intake form (ADR 0011).
  };
}

/**
 * Maps a validation issue path — from the schema or from the API's
 * `errors[].field` — onto the control that owns it.
 *
 * Dossier fields are top-level, so the last segment names the input. Party
 * issues are nested (`client.roleLabel`, `parties.1.party.displayName`) and
 * must land on the ROW the lawyer has to fix, so they become
 * `party:<row key>:<field>`; a message parked on "client" or "parties.1" would
 * point at nothing on screen.
 */
export function intakeFieldFor(
  values: DossierIntakeValues,
  path: readonly PropertyKey[] | string,
): string {
  const segments = (typeof path === "string" ? path.split(".") : path).map(String);
  const field = segments.at(-1) ?? "";

  if (segments[0] === "client" && segments.length > 1) {
    return values.clientKey ? `party:${values.clientKey}:${field}` : "client";
  }
  if (segments[0] === "parties") {
    const row = otherParties(values)[Number(segments[1])];
    return row ? `party:${row.key}:${field}` : "parties";
  }
  return field;
}
