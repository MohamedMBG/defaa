import { z } from "zod";

import type { ClientStatus } from "./clients.js";

/**
 * الأطراف — parties and their case-specific involvement (AGENTS.md §2).
 *
 * Two concepts, deliberately separate:
 *
 * - **Party (الطرف)** — a reusable identity inside one cabinet: a person, a
 *   company, an association, or a public administration. Identity only. A party
 *   carries no legal role, because a role is never a property of a person.
 * - **CaseParty** — one party's involvement in one dossier: the legal role,
 *   whether they are the firm's own client (موكل المكتب), and case notes. The
 *   same person is مدعى عليه in one dossier and مستأنف in another, so the role
 *   lives here and only here.
 *
 * A dossier may carry any number of parties in any combination of roles: two
 * plaintiffs, four defendants, an intervening party, a company, and an
 * administration is an ordinary file, not an edge case.
 *
 * This module is pure and side-effect free: schemas and normalisation shared by
 * the API (enforcement) and, later, the web app. Controllers parse input with
 * these schemas before touching a service, so client-supplied cabinet, id, or
 * audit fields can never be mass-assigned.
 */

// --- Party types ------------------------------------------------------------

export const PARTY_TYPES = [
  "PERSON",
  "COMPANY",
  "ORGANIZATION",
  "ADMINISTRATION",
  "OTHER",
] as const;

export const partyTypeSchema = z.enum(PARTY_TYPES);
export type PartyType = z.infer<typeof partyTypeSchema>;

/** Types whose identity is a commercial/administrative registration, not a CIN. */
const ENTITY_TYPES: readonly PartyType[] = ["COMPANY", "ORGANIZATION", "ADMINISTRATION"];

export function isEntityPartyType(type: PartyType): boolean {
  return ENTITY_TYPES.includes(type);
}

// --- Party roles ------------------------------------------------------------

/**
 * Legal roles a party can hold in a dossier, covering the civil, appeal,
 * administrative, and criminal vocabularies of Moroccan practice.
 *
 * Modelled as a closed enum rather than a lookup table: the vocabulary is stable
 * legal terminology, an enum gives compile-time exhaustiveness in both the API
 * and the (future) UI, and it matches how every other closed vocabulary in this
 * codebase is stored (RolePreset, DossierAccessMode, InvitationStatus). `OTHER`
 * plus the free-text `roleLabel` on CaseParty absorbs the rare role the list
 * does not name, so an unusual matter never blocks on a migration. Adding a
 * value later is an additive enum migration; existing rows stay valid.
 */
export const PARTY_ROLES = [
  "PLAINTIFF",
  "DEFENDANT",
  "APPELLANT",
  "RESPONDENT",
  "APPLICANT",
  "RESPONDING_PARTY",
  "COMPLAINANT",
  "ACCUSED",
  "VICTIM",
  "INTERVENING_PARTY",
  "CIVIL_RESPONSIBLE_PARTY",
  "OTHER",
] as const;

export const partyRoleSchema = z.enum(PARTY_ROLES);
export type PartyRole = z.infer<typeof partyRoleSchema>;

/**
 * The Arabic name of each role, for text the SERVER writes — a party's capacity
 * printed into a procedural request («محمد العلوي — مدعى عليه»).
 *
 * The web app resolves the same roles through its own `party.role.*` catalogue,
 * which is where a label shown in the interface comes from. This map exists
 * because a generated document is produced by the API, where that catalogue is
 * not available, and a request that named a party's capacity in English would
 * not be filable. The two must agree; `parties.test.ts` asserts this one covers
 * every role.
 */
export const PARTY_ROLE_LABELS_AR: Record<PartyRole, string> = {
  PLAINTIFF: "مدعٍ",
  DEFENDANT: "مدعى عليه",
  APPELLANT: "مستأنف",
  RESPONDENT: "مستأنف عليه",
  APPLICANT: "طالب",
  RESPONDING_PARTY: "مطلوب",
  COMPLAINANT: "مشتكي",
  ACCUSED: "متهم",
  VICTIM: "ضحية",
  INTERVENING_PARTY: "طرف متدخل",
  CIVIL_RESPONSIBLE_PARTY: "مسؤول مدني",
  OTHER: "طرف آخر",
};

// --- Name normalisation -----------------------------------------------------

const ARABIC_DIACRITICS = /[ً-ْٰـ]/g;

/**
 * Folds a party name into a comparable search key. Lowercases, collapses
 * whitespace, strips Arabic diacritics and tatweel, and unifies the letter
 * variants Moroccan records spell inconsistently (أ إ آ → ا, ى → ي, ة → ه).
 *
 * Stored alongside the display name so search and duplicate detection are
 * tolerant of spelling variation without a full-text engine. It is a search aid,
 * never an identity: two parties may legitimately normalise to the same key.
 */
export function normalizePartyName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(ARABIC_DIACRITICS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[.,'"`_-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// --- Party schemas ----------------------------------------------------------

const optionalText = (max: number) => z.string().trim().min(1).max(max).optional();

const partyFields = {
  type: partyTypeSchema,
  /** Full name of a person, or the registered name of a legal entity. */
  displayName: z.string().trim().min(1).max(300),
  /** CIN / passport — persons only. */
  nationalId: optionalText(64),
  /** RC — legal entities only. */
  registrationNumber: optionalText(64),
  /** ICE — legal entities only. */
  iceNumber: optionalText(32),
  /** Named representative of a legal entity. */
  legalRepresentative: optionalText(300),
  phone: optionalText(40),
  email: z.string().trim().email().max(320).optional(),
  addressLine: optionalText(500),
  city: optionalText(120),
  notes: optionalText(2000),
} as const;

/**
 * A validation issue in the shape controllers turn into problem-details errors.
 * Re-exported here so consumers do not need a direct zod dependency of their own.
 */
export type PartyValidationIssue = z.ZodIssue;

/**
 * Identifier rules by party type. A company has no CIN and a person has no RC or
 * ICE, so supplying one is a validation error rather than silently stored noise.
 * Nothing is *required*: a party met through an opposing filing is often known
 * only by name, and refusing to record them would be worse than a thin record.
 */
function checkIdentifiers(
  value: {
    type: PartyType;
    nationalId?: string;
    registrationNumber?: string;
    iceNumber?: string;
    legalRepresentative?: string;
  },
  ctx: z.RefinementCtx,
): void {
  if (value.type === "PERSON") {
    for (const field of ["registrationNumber", "iceNumber", "legalRepresentative"] as const) {
      if (value[field] !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field],
          message: "Only a legal entity carries this identifier.",
        });
      }
    }
    return;
  }

  if (isEntityPartyType(value.type) && value.nationalId !== undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["nationalId"],
      message: "Only a person carries a national identity number.",
    });
  }
}

export const partyCreateSchema = z.object(partyFields).strict().superRefine(checkIdentifiers);
export type PartyCreate = z.infer<typeof partyCreateSchema>;

/**
 * Party updates change GLOBAL identity only. A party's role in a dossier is
 * never reachable from here — that is a CaseParty update (see
 * `casePartyUpdateSchema`), so editing an address can never silently rewrite a
 * legal role.
 *
 * `type` is immutable: turning a person into a company would strand the
 * identifiers validated against the original type. Record a new party instead.
 */
export const partyUpdateSchema = z
  .object({
    displayName: partyFields.displayName.optional(),
    nationalId: partyFields.nationalId,
    registrationNumber: partyFields.registrationNumber,
    iceNumber: partyFields.iceNumber,
    legalRepresentative: partyFields.legalRepresentative,
    phone: partyFields.phone,
    email: partyFields.email,
    addressLine: partyFields.addressLine,
    city: partyFields.city,
    notes: partyFields.notes,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one party field must be updated.",
  });

export type PartyUpdate = z.infer<typeof partyUpdateSchema>;

/**
 * Applies an update to a party's stored type for identifier validation. The
 * stored type is authoritative (the client cannot send one), so the API resolves
 * it from the row and validates the merged result here.
 */
export function validatePartyUpdateForType(
  type: PartyType,
  update: PartyUpdate,
): { valid: true } | { valid: false; issues: z.ZodIssue[] } {
  const merged = partyCreateSchema.safeParse({ type, displayName: "x", ...update });
  if (merged.success) return { valid: true };
  return { valid: false, issues: merged.error.issues };
}

export const PARTY_PAGE_SIZE_DEFAULT = 25;
export const PARTY_PAGE_SIZE_MAX = 100;

/**
 * Bounded, server-side party search. Never returns an unpaginated result set.
 *
 * `isClient` filters on the representation relationship (ADR 0013): `true`
 * keeps only parties the cabinet currently represents (a non-archived Client
 * row), `false` keeps everyone else — no Client row, or only an archived one.
 * It arrives as a query string, so only the literals "true" and "false" are
 * accepted: `z.coerce.boolean` would read "false" as true. Using it requires
 * `client.view`; the API refuses the filter otherwise, because the result set
 * would disclose who the firm represents.
 */
export const partyListQuerySchema = z
  .object({
    /** Matches normalised name, national id, registration number, ICE, or phone. */
    search: z.string().trim().min(1).max(200).optional(),
    type: partyTypeSchema.optional(),
    isClient: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(PARTY_PAGE_SIZE_MAX)
      .default(PARTY_PAGE_SIZE_DEFAULT),
  })
  .strict();

export type PartyListQuery = z.infer<typeof partyListQuerySchema>;

/**
 * A party's CURRENT representation relationship, as attached to each item of
 * `GET /parties` and to `GET /parties/:id`. `null` means the cabinet does not
 * represent the party — no Client row, or only an archived one. The whole field
 * is absent (not null) for a member without `client.view`: whether the firm
 * represents someone is client data, not party identity.
 */
export interface PartyClientLink {
  id: string;
  status: ClientStatus;
  /** The cabinet's own client number (رقم الموكل), when one was assigned. */
  reference: string | null;
}

// --- CaseParty schemas ------------------------------------------------------

const roleLabelField = optionalText(120);

/**
 * A free-text role label only makes sense with role OTHER; with a named role it
 * is a second, contradictory statement of the same fact. Exported because the
 * client-to-dossier link (clients.ts) writes the same CaseParty row and must
 * enforce the identical rule.
 */
export function checkPartyRoleLabel(
  value: { role?: PartyRole; roleLabel?: string },
  ctx: z.RefinementCtx,
): void {
  if (value.roleLabel !== undefined && value.role !== undefined && value.role !== "OTHER") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["roleLabel"],
      message: "A free-text role label is only allowed with role OTHER.",
    });
  }
}

/**
 * Links an existing party to a dossier. `dossierId` comes from the route, and
 * the cabinet from the authenticated session — never from the body.
 *
 * `isFirmClient` marks موكل المكتب. It is explicit rather than inferred from the
 * role, because the firm's client is the plaintiff in one matter and the
 * defendant in the next.
 */
export const casePartyCreateSchema = z
  .object({
    partyId: z.string().uuid(),
    role: partyRoleSchema,
    roleLabel: roleLabelField,
    isFirmClient: z.boolean().default(false),
    notes: optionalText(2000),
  })
  .strict()
  .superRefine(checkPartyRoleLabel);

export type CasePartyCreate = z.infer<typeof casePartyCreateSchema>;

/**
 * Changes one party's involvement in one dossier — role, firm-client flag, or
 * notes. It cannot reach the party's global identity, and it cannot move the
 * link to a different party or dossier: unlink and link instead, so the history
 * of who was involved stays readable.
 */
export const casePartyUpdateSchema = z
  .object({
    role: partyRoleSchema.optional(),
    roleLabel: roleLabelField,
    isFirmClient: z.boolean().optional(),
    notes: optionalText(2000),
  })
  .strict()
  .superRefine(checkPartyRoleLabel)
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one case-party field must be updated.",
  });

export type CasePartyUpdate = z.infer<typeof casePartyUpdateSchema>;

/**
 * Signals that a new party may duplicate an existing record. Advisory only —
 * returned to the caller so a human can merge, never used to block a create.
 * Names are not unique and identifiers are frequently missing or malformed in
 * historical files, so a hard constraint would reject legitimate records.
 */
export interface PartyDuplicateSignal {
  partyId: string;
  /** Why the record looks like a duplicate, strongest signal first. */
  reason: "NATIONAL_ID" | "REGISTRATION_NUMBER" | "ICE" | "NORMALIZED_NAME";
}
