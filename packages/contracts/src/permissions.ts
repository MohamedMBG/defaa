import { z } from "zod";

/**
 * Authorization core (Master Plan §8).
 *
 * Pure, side-effect-free evaluation shared by the API (enforcement) and the web
 * app (UI affordances). This module NEVER performs the enforcement itself — it
 * returns decisions with a machine-readable reason so callers can audit them and
 * tests can assert the exact deny path. Hiding UI is not authorization; the API
 * must call these same functions server-side on every request.
 */

// --- Functional permissions -------------------------------------------------

export const FUNCTIONAL_PERMISSIONS = [
  "cabinet.manage",
  "team.view",
  "team.invite",
  "team.manage_roles",
  "team.manage_access",
  "client.view",
  "client.create",
  "client.update",
  "client.archive",
  "dossier.view",
  "dossier.create",
  "dossier.update",
  "dossier.restrict",
  "dossier.archive",
  /**
   * Assign a colleague to a dossier and remove that assignment. Separate from
   * `dossier.update` because an assignment widens who can open the file under
   * ASSIGNED_ONLY, while editing the file does not. An assistant who may edit a
   * matter must not thereby be able to hand a colleague access to it.
   */
  "dossier.assign",
  /**
   * Write explicit per-membership ALLOW/DENY rules on a dossier. Dossier-scoped
   * and held by the presets that run matters, so a lawyer can open a
   * confidential file to a colleague without cabinet-wide team administration.
   * `team.manage_access` (OWNER/ADMINISTRATOR only) also satisfies this — see
   * `canManageDossierAccessRule`.
   */
  "dossier.manage_access",
  "party.view",
  "party.manage",
  "document.view",
  "document.upload",
  "document.download",
  "document.review",
  "document.approve",
  "document.submit",
  "document.view_internal",
  "notification_file.view",
  "notification_file.manage",
  "enforcement.view",
  "enforcement.manage",
  /**
   * المقرر القضائي — read and record the judgments, rulings, and orders a
   * dossier holds. Separate from `document.*`: uploading the PDF of a judgment
   * and recording that the judgment exists, with its number and its operative
   * part, are different acts, and the second is what every procedural request
   * is built from.
   */
  "decision.view",
  "decision.manage",
  /**
   * الوثائق الإجرائية — طلب تبليغ / طلب تنفيذ. Split four ways because the acts
   * differ in weight: preparing a draft is routine, approving its wording is
   * the lawyer's own act, and exporting it into the dossier's documents makes
   * it filable. `finalize` is deliberately withheld from the assistant presets.
   */
  "procedural_document.view",
  "procedural_document.create",
  "procedural_document.update",
  "procedural_document.finalize",
  "procedural_document.export",
  "hearing.view",
  "hearing.manage",
  "hearing.record_result",
  "deadline.view",
  "deadline.manage",
  "deadline.verify",
  "task.view",
  "task.manage",
  "task.complete",
  "invoice.view",
  "invoice.manage",
  "finance.view",
  "finance.manage",
  "template.manage",
  "report.view",
  "export.create",
  "audit.view",
] as const;

export const functionalPermissionSchema = z.enum(FUNCTIONAL_PERMISSIONS);
export type FunctionalPermission = z.infer<typeof functionalPermissionSchema>;

// --- Role presets -----------------------------------------------------------

export const ROLE_PRESETS = [
  "OWNER",
  "ADMINISTRATOR",
  "LAWYER",
  "ASSOCIATE_LAWYER",
  "LEGAL_ASSISTANT",
  "SECRETARY",
  "TRAINEE",
  "FINANCE_EMPLOYEE",
  "READ_ONLY_AUDITOR",
  "CUSTOM",
] as const;

export const rolePresetSchema = z.enum(ROLE_PRESETS);
export type RolePreset = z.infer<typeof rolePresetSchema>;

const ALL_PERMISSIONS: readonly FunctionalPermission[] = FUNCTIONAL_PERMISSIONS;

const VIEW_PERMISSIONS: readonly FunctionalPermission[] = FUNCTIONAL_PERMISSIONS.filter(
  (p): p is FunctionalPermission => p.endsWith(".view"),
);

/**
 * Default grants per preset. Presets are DEFAULTS only — a membership's real
 * grants are stored explicitly and may diverge (§8). New sensitive roles get
 * least privilege.
 */
export const ROLE_PRESET_PERMISSIONS: Record<RolePreset, readonly FunctionalPermission[]> = {
  OWNER: ALL_PERMISSIONS,
  ADMINISTRATOR: ALL_PERMISSIONS,
  LAWYER: [
    "team.view",
    "client.view",
    "client.create",
    "client.update",
    "client.archive",
    "dossier.view",
    "dossier.create",
    "dossier.update",
    "dossier.restrict",
    "dossier.archive",
    // A lawyer runs their own files, staffs them, and decides who may open a
    // confidential one — all without cabinet-wide team administration.
    "dossier.assign",
    "dossier.manage_access",
    "party.view",
    "party.manage",
    "document.view",
    "document.upload",
    "document.download",
    "document.review",
    "document.approve",
    "document.submit",
    "document.view_internal",
    "notification_file.view",
    "notification_file.manage",
    "enforcement.view",
    "enforcement.manage",
    "decision.view",
    "decision.manage",
    "procedural_document.view",
    "procedural_document.create",
    "procedural_document.update",
    "procedural_document.finalize",
    "procedural_document.export",
    "hearing.view",
    "hearing.manage",
    "hearing.record_result",
    "deadline.view",
    "deadline.manage",
    "deadline.verify",
    "task.view",
    "task.manage",
    "task.complete",
    "invoice.view",
    "invoice.manage",
    "finance.view",
    "template.manage",
    "report.view",
    "export.create",
  ],
  ASSOCIATE_LAWYER: [
    "team.view",
    "client.view",
    "client.create",
    "client.update",
    "dossier.view",
    "dossier.create",
    "dossier.update",
    "party.view",
    "party.manage",
    "document.view",
    "document.upload",
    "document.download",
    "document.review",
    "document.approve",
    "document.submit",
    "document.view_internal",
    "notification_file.view",
    "notification_file.manage",
    "enforcement.view",
    "enforcement.manage",
    "decision.view",
    "decision.manage",
    "procedural_document.view",
    "procedural_document.create",
    "procedural_document.update",
    "procedural_document.finalize",
    "procedural_document.export",
    "hearing.view",
    "hearing.manage",
    "hearing.record_result",
    "deadline.view",
    "deadline.manage",
    "deadline.verify",
    "task.view",
    "task.manage",
    "task.complete",
    "invoice.view",
    "invoice.manage",
    "finance.view",
    "report.view",
  ],
  LEGAL_ASSISTANT: [
    "team.view",
    "client.view",
    "client.create",
    "client.update",
    "dossier.view",
    "dossier.create",
    "dossier.update",
    "party.view",
    "party.manage",
    "document.view",
    "document.upload",
    "document.download",
    "document.review",
    "notification_file.view",
    "notification_file.manage",
    "enforcement.view",
    "enforcement.manage",
    "decision.view",
    "decision.manage",
    "procedural_document.view",
    "procedural_document.create",
    "procedural_document.update",
    "procedural_document.export",
    "hearing.view",
    "hearing.manage",
    "deadline.view",
    "deadline.manage",
    "task.view",
    "task.manage",
    "task.complete",
    "invoice.view",
  ],
  SECRETARY: [
    "team.view",
    "client.view",
    "client.create",
    "dossier.view",
    "party.view",
    "document.view",
    "document.upload",
    "notification_file.view",
    "enforcement.view",
    "decision.view",
    "procedural_document.view",
    "hearing.view",
    "deadline.view",
    "task.view",
    "invoice.view",
  ],
  TRAINEE: [
    "client.view",
    "dossier.view",
    "party.view",
    "document.view",
    "decision.view",
    "procedural_document.view",
    "hearing.view",
    "deadline.view",
    "task.view",
    "task.complete",
  ],
  FINANCE_EMPLOYEE: [
    "client.view",
    "dossier.view",
    "invoice.view",
    "invoice.manage",
    "finance.view",
    "finance.manage",
    "report.view",
    "export.create",
  ],
  READ_ONLY_AUDITOR: [...VIEW_PERMISSIONS, "audit.view"],
  CUSTOM: [],
};

// --- Dossier access ---------------------------------------------------------

export const DOSSIER_ACCESS_MODES = [
  "ALL_NON_RESTRICTED",
  "ASSIGNED_ONLY",
  "SELECTED_ONLY",
  "ALL_EXCEPT_DENIED",
  "NONE",
] as const;

export const dossierAccessModeSchema = z.enum(DOSSIER_ACCESS_MODES);
export type DossierAccessMode = z.infer<typeof dossierAccessModeSchema>;

export const MEMBERSHIP_STATUSES = ["INVITED", "ACTIVE", "SUSPENDED", "DEACTIVATED"] as const;
export const membershipStatusSchema = z.enum(MEMBERSHIP_STATUSES);
export type MembershipStatus = z.infer<typeof membershipStatusSchema>;

export const signupSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(320),
    password: z.string().min(12).max(128),
    displayName: z.string().trim().min(2).max(160),
    cabinetName: z.string().trim().min(2).max(200),
    inviteToken: z.string().uuid().optional(),
  })
  .strict();
export type SignupInput = z.infer<typeof signupSchema>;

export const nativeLoginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(320),
    password: z.string().min(1).max(128),
  })
  .strict();
export type NativeLoginInput = z.infer<typeof nativeLoginSchema>;

/**
 * The authorization subject: a resolved membership. `permissions` is the
 * membership's EXPLICIT grant set (seeded from a preset, then edited), not the
 * preset name — the preset is only a starting point.
 */
export interface AuthzSubject {
  membershipStatus: MembershipStatus;
  permissions: ReadonlySet<FunctionalPermission>;
  accessMode: DossierAccessMode;
}

/** A dossier as seen relative to the subject, for a discovery/access decision. */
export interface DossierAccessContext {
  isRestricted: boolean;
  /** Subject is a responsible/assigned member of this dossier. */
  isAssigned: boolean;
  /** An explicit DossierAccessRule ALLOWs this membership on this dossier. */
  isExplicitlyAllowed: boolean;
  /** An explicit DossierAccessRule DENIEs this membership on this dossier. */
  isExplicitlyDenied: boolean;
  /**
   * Cabinet owner emergency-access policy grants entry to a restricted dossier
   * without an explicit allow. Such access MUST be audited and visibly
   * justified by the caller (§8).
   */
  ownerEmergencyAccess?: boolean;
}

export type DenyReason =
  | "MEMBERSHIP_INACTIVE"
  | "MISSING_PERMISSION"
  | "EXPLICIT_DENY"
  | "RESTRICTED_NO_ALLOW"
  | "ACCESS_MODE_NONE"
  | "NOT_ASSIGNED"
  | "NOT_SELECTED";

export type AuthzDecision =
  | { granted: true; reason: "ALLOWED" | "OWNER_EMERGENCY" }
  | { granted: false; reason: DenyReason };

function isActive(subject: AuthzSubject): boolean {
  return subject.membershipStatus === "ACTIVE";
}

/** Does the subject hold a functional permission? Inactive membership => never. */
export function hasPermission(subject: AuthzSubject, permission: FunctionalPermission): boolean {
  return isActive(subject) && subject.permissions.has(permission);
}

/**
 * Can the subject DISCOVER/access a specific dossier? Evaluates access mode plus
 * explicit allow/deny. Explicit deny always wins; a restricted dossier requires
 * an explicit allow (or audited owner emergency access). Same result gates
 * discovery surfaces (search, counts, calendar, direct URL) and direct access.
 */
export function canAccessDossier(subject: AuthzSubject, ctx: DossierAccessContext): AuthzDecision {
  if (!isActive(subject)) return { granted: false, reason: "MEMBERSHIP_INACTIVE" };

  // Explicit deny overrides role, assignment, allow, and mode.
  if (ctx.isExplicitlyDenied) return { granted: false, reason: "EXPLICIT_DENY" };

  if (subject.accessMode === "NONE") return { granted: false, reason: "ACCESS_MODE_NONE" };

  // Restricted dossiers require an explicit allow or audited owner emergency access.
  if (ctx.isRestricted && !ctx.isExplicitlyAllowed) {
    if (ctx.ownerEmergencyAccess) return { granted: true, reason: "OWNER_EMERGENCY" };
    return { granted: false, reason: "RESTRICTED_NO_ALLOW" };
  }

  switch (subject.accessMode) {
    case "ALL_EXCEPT_DENIED":
      return { granted: true, reason: "ALLOWED" };
    case "ALL_NON_RESTRICTED":
      // Restricted case already handled above (needs explicit allow).
      return { granted: true, reason: "ALLOWED" };
    case "ASSIGNED_ONLY":
      return ctx.isAssigned || ctx.isExplicitlyAllowed
        ? { granted: true, reason: "ALLOWED" }
        : { granted: false, reason: "NOT_ASSIGNED" };
    case "SELECTED_ONLY":
      return ctx.isExplicitlyAllowed
        ? { granted: true, reason: "ALLOWED" }
        : { granted: false, reason: "NOT_SELECTED" };
    default:
      // Exhaustive: NONE handled above.
      return { granted: false, reason: "ACCESS_MODE_NONE" };
  }
}

/**
 * Full pipeline for a dossier-scoped action (§8): functional permission first,
 * then dossier access. Returns the first failing gate so the caller can audit
 * the precise reason. A denied result must map to a non-disclosing response.
 */
export function canPerformOnDossier(
  subject: AuthzSubject,
  permission: FunctionalPermission,
  ctx: DossierAccessContext,
): AuthzDecision {
  if (!isActive(subject)) return { granted: false, reason: "MEMBERSHIP_INACTIVE" };
  if (!subject.permissions.has(permission)) return { granted: false, reason: "MISSING_PERMISSION" };
  return canAccessDossier(subject, ctx);
}
