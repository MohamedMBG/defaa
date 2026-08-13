import { z } from "zod";

import { checkPartyRoleLabel, partyRoleSchema } from "./parties.js";

/**
 * الموكل — the law firm's own client (AGENTS.md §1.3, §2, ADR 0013).
 *
 * A **Client** is a representation relationship, not an identity. The identity
 * lives on `Party` (ADR 0009) and is never copied here: no name, CIN, RC, ICE,
 * phone, or address. A client row says "this cabinet represents this party", and
 * carries only what is true of the relationship itself — the cabinet's own
 * client reference, the relationship status, since when, and relationship notes.
 *
 * Consequences of that split:
 *
 * - the same human is a client of one cabinet and an ordinary opposing party in
 *   another, with one identity row per cabinet and no duplication;
 * - a client exists before any dossier does — intake precedes the file;
 * - correcting a client's phone number is a `PATCH /parties/:id`, not a client
 *   update, so identity has exactly one writer.
 *
 * WHICH DOSSIERS A CLIENT HAS is deliberately **not** a column or a second
 * table. It is `CaseParty.isFirmClient` — the flag ADR 0009 made authoritative
 * for موكل المكتب — read through the client's party. A dedicated link table
 * would be a second, disagreeing answer to the same question. The client-side
 * link endpoints write exactly that flag.
 *
 * Pure and side-effect free: schemas shared by the API (enforcement) and, later,
 * the web app. Controllers parse input with these schemas before touching a
 * service, so a client-supplied cabinet, id, version, or archive field can never
 * be mass-assigned. Messages are developer-facing; the Arabic a user reads is
 * chosen by the web app from the stable `code` in the problem-details body.
 */

// --- Vocabulary -------------------------------------------------------------

/**
 * State of the representation relationship, not of the person.
 *
 * `ARCHIVED` is terminal and is the client's only soft delete, mirroring
 * `DossierStatus`: it is deliberately NOT settable through create or update,
 * because archiving also stamps `archivedAt` and a database CHECK constraint
 * refuses to let the two disagree. Archiving is `DELETE /clients/:id`.
 */
export const CLIENT_STATUSES = ["PROSPECT", "ACTIVE", "INACTIVE", "ARCHIVED"] as const;

export const clientStatusSchema = z.enum(CLIENT_STATUSES);
export type ClientStatus = z.infer<typeof clientStatusSchema>;

/** Statuses a caller may set directly. Archiving is `DELETE /clients/:id`. */
export const clientWritableStatusSchema = z.enum(["PROSPECT", "ACTIVE", "INACTIVE"]);
export type ClientWritableStatus = z.infer<typeof clientWritableStatusSchema>;

/**
 * A validation issue in the shape controllers turn into problem-details errors.
 * Re-exported so consumers need no direct zod dependency of their own.
 */
export type ClientValidationIssue = z.ZodIssue;

// --- Client schemas ---------------------------------------------------------

const optionalText = (max: number) => z.string().trim().min(1).max(max).optional();

const clientFields = {
  /**
   * The party this cabinet represents. Required, and immutable afterwards:
   * repointing a client at a different identity would silently rewrite who the
   * firm acts for, along with every dossier link derived from it.
   */
  partyId: z.string().uuid(),
  /**
   * The cabinet's own client number (رقم الموكل). Optional — many firms number
   * files but not clients — and unique inside the cabinet when present.
   */
  reference: optionalText(64),
  status: clientWritableStatusSchema.default("ACTIVE"),
  /** When the representation began. Not the party's creation date. */
  clientSince: z.coerce.date().optional(),
  /**
   * Notes about the RELATIONSHIP — engagement terms, billing arrangement,
   * contact preferences. Distinct from `Party.notes`, which describes the
   * identity and is visible wherever that party appears, including in a file
   * where they are the opponent.
   */
  notes: optionalText(2000),
} as const;

export const clientCreateSchema = z.object(clientFields).strict();
export type ClientCreate = z.infer<typeof clientCreateSchema>;

/**
 * Partial update of the relationship. It cannot reach the party's identity
 * (that is `partyUpdateSchema`), the party link itself, the archive fields, the
 * cabinet, the version, or the audit columns — none are declared here, and
 * `.strict()` rejects them rather than silently ignoring them.
 */
export const clientUpdateSchema = z
  .object({
    reference: clientFields.reference,
    status: clientWritableStatusSchema.optional(),
    clientSince: clientFields.clientSince,
    notes: clientFields.notes,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one client field must be updated.",
  });

export type ClientUpdate = z.infer<typeof clientUpdateSchema>;

export const CLIENT_PAGE_SIZE_DEFAULT = 25;
export const CLIENT_PAGE_SIZE_MAX = 100;

/**
 * Bounded, server-side client search. Never returns an unpaginated result set.
 * `search` matches the linked party's folded name and identifiers, plus the
 * client reference — the clerk looking someone up knows the name, not the id.
 *
 * Archived clients are hidden unless asked for: the daily view is live work.
 */
export const clientListQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(200).optional(),
    status: clientStatusSchema.optional(),
    includeArchived: z.coerce.boolean().default(false),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(CLIENT_PAGE_SIZE_MAX)
      .default(CLIENT_PAGE_SIZE_DEFAULT),
  })
  .strict();

export type ClientListQuery = z.infer<typeof clientListQuerySchema>;

// --- Client ↔ dossier link --------------------------------------------------

/**
 * Records that the firm acts for this client in this dossier.
 *
 * The write lands on `CaseParty` — `isFirmClient = true` on the client's party
 * for that dossier — because that flag is the single source of truth for موكل
 * المكتب (ADR 0009). A legal role is therefore required: a client is never
 * merely "attached" to a matter, they are the مدعي or the مدعى عليه in it, and
 * the file's party list has to say which.
 *
 * The client comes from the route and the cabinet from the session, so the body
 * carries only the dossier and the role.
 */
export const clientDossierLinkSchema = z
  .object({
    dossierId: z.string().uuid(),
    role: partyRoleSchema,
    /** Free-text role, allowed only with role OTHER. */
    roleLabel: optionalText(120),
    /** Case-specific notes stored on the party link, not on the client. */
    notes: optionalText(2000),
  })
  .strict()
  .superRefine(checkPartyRoleLabel);

export type ClientDossierLink = z.infer<typeof clientDossierLinkSchema>;
