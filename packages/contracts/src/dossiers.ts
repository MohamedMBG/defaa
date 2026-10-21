import { z } from "zod";

import { checkPartyRoleLabel, partyCreateSchema, partyRoleSchema } from "./parties.js";

/**
 * الملف — dossiers and their assignments (AGENTS.md §2, ADR 0010).
 *
 * A dossier is the legal matter itself: reference, court, stage, status, and the
 * explicit next action. It deliberately carries NO identity fields — who is
 * involved, including the firm's own client (موكل المكتب), lives in
 * Party/CaseParty, so one human is never stored twice (ADR 0009).
 *
 * Pure and side-effect free: schemas and helpers shared by the API (enforcement)
 * and, later, the web app. Controllers parse input with these schemas before
 * touching a service, so a client-supplied cabinet, id, version, or archive
 * field can never be mass-assigned.
 *
 * Messages here are developer-facing. The Arabic text a user reads is chosen by
 * the web app from the stable `code` in the problem-details body, so the API
 * never becomes a second translation catalogue.
 */

// --- Vocabularies -----------------------------------------------------------

/**
 * Lifecycle of a matter. ARCHIVED is terminal and is the dossier's only soft
 * delete; it is deliberately NOT settable through create or update (see
 * `dossierCreateSchema`), because archiving also stamps `archivedAt` and the two
 * must never disagree.
 */
export const DOSSIER_STATUSES = ["DRAFT", "ACTIVE", "STAYED", "CLOSED", "ARCHIVED"] as const;

export const dossierStatusSchema = z.enum(DOSSIER_STATUSES);
export type DossierStatus = z.infer<typeof dossierStatusSchema>;

/** Statuses a caller may set directly. Archiving is `DELETE /dossiers/:id`. */
export const dossierWritableStatusSchema = z.enum(["DRAFT", "ACTIVE", "STAYED", "CLOSED"]);
export type DossierWritableStatus = z.infer<typeof dossierWritableStatusSchema>;

export const DOSSIER_CATEGORIES = [
  "CIVIL",
  "COMMERCIAL",
  "CRIMINAL",
  "FAMILY",
  "ADMINISTRATIVE",
  "LABOR",
  "REAL_ESTATE",
  "PRESIDENT_URGENT",
  "PRESIDENT_PAYMENT_ORDER",
  "PRESIDENT_REQUEST_ORDER",
  "PRESIDENT_PRECAUTIONARY_ATTACHMENT",
  "PRESIDENT_THIRD_PARTY_ATTACHMENT",
  "PRESIDENT_PRELIMINARY_REGISTRATION",
  "PRESIDENT_REAL_ESTATE_WARNING",
  "PRESIDENT_RENT_WARNING",
  "PRESIDENT_REFERRAL",
  "PRESIDENT_COUNSEL_CHAMBER",
  "PRESIDENT_OTHER",
  "OTHER",
] as const;

export const dossierCategorySchema = z.enum(DOSSIER_CATEGORIES);
export type DossierCategory = z.infer<typeof dossierCategorySchema>;

/**
 * Procedural position, independent of `status`: a STAYED matter still sits at
 * PLEADING. Closed enum for the same reason PARTY_ROLES is one — stable legal
 * vocabulary, compile-time exhaustiveness — with OTHER as the escape hatch so an
 * unusual procedure never blocks on a migration.
 */
export const DOSSIER_STAGES = [
  "INTAKE",
  "INVESTIGATION",
  "PLEADING",
  "DELIBERATION",
  "JUDGMENT",
  "APPEAL",
  "CASSATION",
  "ENFORCEMENT",
  "OTHER",
] as const;

export const dossierStageSchema = z.enum(DOSSIER_STAGES);
export type DossierStage = z.infer<typeof dossierStageSchema>;

/**
 * A validation issue in the shape controllers turn into problem-details errors.
 * Re-exported so consumers need no direct zod dependency of their own.
 */
export type DossierValidationIssue = z.ZodIssue;

// --- Dossier schemas --------------------------------------------------------

const optionalText = (max: number) => z.string().trim().min(1).max(max).optional();

const dossierFields = {
  /** The cabinet's own file number. Unique per cabinet, never globally. */
  internalReference: z.string().trim().min(1).max(64).optional(),
  /** The tribunal's reference — assigned later and often absent. */
  courtReference: optionalText(120),
  title: z.string().trim().min(1).max(300),
  category: dossierCategorySchema.default("OTHER"),
  stage: dossierStageSchema.default("INTAKE"),
  status: dossierWritableStatusSchema.default("DRAFT"),
  court: optionalText(200),
  city: optionalText(120),
  chamber: optionalText(120),
  openedAt: z.coerce.date().optional(),
  /** The explicit next legal action, in the firm's own words (AGENTS.md §2). */
  nextActionText: optionalText(500),
  nextActionAt: z.coerce.date().optional(),
  /**
   * Confidentiality flag the authorization evaluator reads. Setting or clearing
   * it additionally requires `dossier.restrict`, which the API enforces — the
   * schema only says the field exists.
   */
  isRestricted: z.boolean().default(false),
  notes: optionalText(2000),
} as const;

/**
 * A next-action date with no action is a reminder nobody can act on, and a
 * deadline the system cannot explain is worse than none (AGENTS.md §2). Both
 * fields therefore travel together in one payload; the UI submits them from one
 * form, so this costs a caller nothing.
 *
 * Exported because the post-hearing workflow writes the same two dossier columns
 * (`hearingResultSchema`) and must enforce the identical rule — one invariant,
 * one implementation.
 */
export function checkNextAction(
  value: { nextActionText?: string | null; nextActionAt?: Date | null },
  ctx: z.RefinementCtx,
): void {
  if (value.nextActionAt != null && value.nextActionText == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["nextActionText"],
      message: "A next-action date requires the next action itself.",
    });
  }
}

/**
 * Requires exactly one of the named identity sources on an intake entry.
 *
 * Naming a person twice (an id AND a new identity) is ambiguous — the server
 * would have to guess which one the lawyer meant — and naming nobody is an
 * entry about no one. The issue lands on `path` so a form can point at the
 * field group, not at the whole payload.
 */
function exactlyOneSource<K extends string>(keys: readonly K[], path: K) {
  return (value: Partial<Record<K, unknown>>, ctx: z.RefinementCtx): void => {
    const supplied = keys.filter((key) => value[key] !== undefined);
    if (supplied.length === 1) return;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [path],
      message:
        supplied.length === 0
          ? `Name the party with exactly one of: ${keys.join(", ")}.`
          : `Only one of ${keys.join(", ")} may be supplied; received ${supplied.join(", ")}.`,
    });
  };
}

/**
 * The firm's own client in the matter being opened.
 *
 * A dossier exists because a client asked the firm to act, so a file with no
 * client is not an incomplete record — it is a record of nothing. The link is
 * therefore part of `dossierCreateSchema` and cannot be omitted: the dossier
 * and the `CaseParty` naming its client are written together or not at all.
 *
 * The client is named by exactly ONE of:
 *
 * - `clientId` — an existing, non-archived client of the cabinet;
 * - `partyId` — an existing party; the server reuses that party's client row,
 *   or registers the party as a client (needs `client.create`);
 * - `party` — a brand-new identity typed at intake; the server creates the
 *   party and its client row in the same transaction (needs `party.manage`
 *   and `client.create`).
 *
 * The write lands on `CaseParty.isFirmClient`, the single source of truth for
 * موكل المكتب (ADR 0009), which is why a legal role is required here for the
 * same reason `clientDossierLinkSchema` requires one: the client is the مدعي or
 * the مدعى عليه in the matter, and the file's party list has to say which.
 *
 * The other parties of the matter — opponents, intervening parties — travel in
 * `dossierCreateSchema.parties` and land in the same transaction. Adding a
 * second firm client later stays an operation on the dossier's party list.
 */
export const dossierClientSchema = z
  .object({
    /** An existing, non-archived client of the cabinet. */
    clientId: z.string().uuid().optional(),
    /** An existing party; its client row is reused or created. */
    partyId: z.string().uuid().optional(),
    /** A brand-new identity; the server creates the party and the client. */
    party: partyCreateSchema.optional(),
    role: partyRoleSchema,
    /** Free-text role, allowed only with role OTHER. */
    roleLabel: optionalText(120),
    /** Case-specific notes stored on the party link, not on the client. */
    notes: optionalText(2000),
  })
  .strict()
  .superRefine(exactlyOneSource(["clientId", "partyId", "party"], "clientId"))
  .superRefine(checkPartyRoleLabel);

export type DossierClient = z.infer<typeof dossierClientSchema>;

/**
 * One further party named at intake — an opponent, a co-defendant, an
 * intervening party. Never the firm's client: that is `client`, and the
 * server writes these links with `isFirmClient = false`.
 *
 * Named by exactly one of `partyId` (an existing party of the cabinet) or
 * `party` (a new identity created in the same transaction). Linking any party
 * at intake needs `party.manage`, the permission behind
 * `POST /dossiers/:id/parties`, so intake is not a side door around it.
 */
export const dossierIntakePartySchema = z
  .object({
    partyId: z.string().uuid().optional(),
    party: partyCreateSchema.optional(),
    role: partyRoleSchema,
    /** Free-text role, allowed only with role OTHER. */
    roleLabel: optionalText(120),
    /** Case-specific notes stored on the party link. */
    notes: optionalText(2000),
  })
  .strict()
  .superRefine(exactlyOneSource(["partyId", "party"], "partyId"))
  .superRefine(checkPartyRoleLabel);

export type DossierIntakeParty = z.infer<typeof dossierIntakePartySchema>;

/** Upper bound on parties named in one intake; more are linked afterwards. */
export const DOSSIER_INTAKE_PARTIES_MAX = 20;

export const dossierCreateSchema = z
  .object({
    ...dossierFields,
    client: dossierClientSchema,
    parties: z.array(dossierIntakePartySchema).max(DOSSIER_INTAKE_PARTIES_MAX).default([]),
  })
  .strict()
  .superRefine(checkNextAction)
  .superRefine((value, ctx) => {
    if (value.openedAt && value.nextActionAt && value.nextActionAt < value.openedAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["nextActionAt"],
        message: "The next action cannot fall before the dossier was opened.",
      });
    }
  })
  .superRefine((value, ctx) => {
    // One existing party named twice is a duplicate entry, not two people. A
    // party holding two roles in one matter is real, but it is recorded on the
    // dossier's party list afterwards, deliberately, not by a doubled intake row.
    const seen = new Set<string>();
    if (value.client.partyId) seen.add(value.client.partyId);
    value.parties.forEach((entry, index) => {
      if (!entry.partyId) return;
      if (seen.has(entry.partyId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["parties", index, "partyId"],
          message: "This party is already named in this dossier intake.",
        });
      }
      seen.add(entry.partyId);
    });
  });

export type DossierCreate = z.infer<typeof dossierCreateSchema>;

/**
 * Partial update of the matter itself. It cannot reach the parties involved
 * (that is `casePartyUpdateSchema`), the archive fields, the cabinet, the
 * version, or the audit columns — none of them are declared here, and `.strict()`
 * rejects them rather than silently ignoring them.
 *
 * `status` cannot be set to ARCHIVED: archiving is `DELETE /dossiers/:id`, which
 * stamps `archivedAt` in the same write so the database CHECK constraint holds.
 *
 * Optional details a lawyer may need to take back — a mistyped court reference,
 * a chamber that turned out to be wrong — accept `null` to clear the stored
 * value (each is a nullable column). Omitting a field leaves it untouched. The
 * internal reference and the title are identity and stay non-nullable.
 */
export const dossierUpdateSchema = z
  .object({
    internalReference: dossierFields.internalReference.optional(),
    courtReference: dossierFields.courtReference.nullable(),
    title: dossierFields.title.optional(),
    category: dossierCategorySchema.optional(),
    stage: dossierStageSchema.optional(),
    status: dossierWritableStatusSchema.optional(),
    court: dossierFields.court.nullable(),
    city: dossierFields.city.nullable(),
    chamber: dossierFields.chamber.nullable(),
    openedAt: dossierFields.openedAt.nullable(),
    nextActionText: dossierFields.nextActionText.nullable(),
    nextActionAt: dossierFields.nextActionAt.nullable(),
    isRestricted: z.boolean().optional(),
    notes: dossierFields.notes.nullable(),
  })
  .strict()
  .superRefine(checkNextAction)
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one dossier field must be updated.",
  });

export type DossierUpdate = z.infer<typeof dossierUpdateSchema>;

/**
 * Does this update touch the confidentiality flag? The API asks before allowing
 * it, because restricting a file — or un-restricting one — is a separate
 * permission (`dossier.restrict`) from editing it.
 */
export function updateChangesRestriction(update: DossierUpdate): boolean {
  return update.isRestricted !== undefined;
}

export const DOSSIER_PAGE_SIZE_DEFAULT = 25;
export const DOSSIER_PAGE_SIZE_MAX = 100;

/**
 * Bounded, server-side dossier search. Never returns an unpaginated result set,
 * and never widens beyond the caller's accessible dossiers — that filtering is
 * the service's job, not the query's.
 *
 * Archived files are hidden unless asked for: the daily view is the open work.
 */
export const dossierListQuerySchema = z
  .object({
    /** Matches title, internal reference, or court reference. */
    search: z.string().trim().min(1).max(200).optional(),
    status: dossierStatusSchema.optional(),
    category: dossierCategorySchema.optional(),
    stage: dossierStageSchema.optional(),
    includeArchived: z.coerce.boolean().default(false),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(DOSSIER_PAGE_SIZE_MAX)
      .default(DOSSIER_PAGE_SIZE_DEFAULT),
  })
  .strict();

export type DossierListQuery = z.infer<typeof dossierListQuerySchema>;

// --- Assignment schemas -----------------------------------------------------

/**
 * Assigns one cabinet membership to one dossier. The dossier comes from the
 * route and the cabinet from the session, so the body carries only who.
 *
 * An assignment is what `ASSIGNED_ONLY` reads: it makes a member responsible for
 * a file and, in that mode, able to open it. It is never an override — an
 * explicit DENY still wins, and a restricted dossier still needs an explicit
 * ALLOW (`canAccessDossier`).
 */
export const dossierAssignmentCreateSchema = z
  .object({
    membershipId: z.string().uuid(),
  })
  .strict();

export type DossierAssignmentCreate = z.infer<typeof dossierAssignmentCreateSchema>;
