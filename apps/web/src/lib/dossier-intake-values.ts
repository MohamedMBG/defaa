import type { DossierCategory, DossierStage, PartyRole } from "@dossier-calm/contracts";

/**
 * Pure form state for opening a file, and the payload it becomes.
 *
 * Two concepts travel together here, and only two: the matter itself and الموكل
 * it is opened for. The dossier and the `CaseParty` naming its client are one
 * write server-side (`DossierService.create`), and `dossierCreateSchema`
 * requires `client`, so a file with no client is not a state this form can
 * produce.
 *
 * الأطراف are deliberately absent. The people and organizations the client's
 * matter is against or with are a different concept with their own endpoint
 * (`POST /dossiers/:id/parties`), added from the file workspace once the file
 * exists — not folded into intake as a second kind of "person on this dossier".
 *
 * Kept out of the dialog component so it can be tested directly: Radix's Select
 * cannot be driven from jsdom, so the shape of what leaves the form is checked
 * against `dossierCreateSchema` rather than through a click sequence.
 */

/** Statuses a new dossier may carry. ARCHIVED is `DELETE /dossiers/:id`, never a form value. */
export const CREATABLE_DOSSIER_STATUSES = ["DRAFT", "ACTIVE", "STAYED", "CLOSED"] as const;
export type CreatableDossierStatus = (typeof CREATABLE_DOSSIER_STATUSES)[number];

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
  /** الموكل the file is opened for — an existing client of the cabinet. */
  clientId: string;
  /** The client's legal role in THIS file: مدعٍ، مدعى عليه… */
  clientRole: PartyRole;
  clientRoleLabel: string;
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
  clientId: "",
  // A file is most often opened for the person bringing the claim; the lawyer
  // changes it when the firm defends. Never inferred — the firm's client is the
  // plaintiff in one matter and the defendant in the next (ADR 0009).
  clientRole: "PLAINTIFF",
  clientRoleLabel: "",
};

/** Empty optional text is absent, not an empty string — the schema rejects `""`. */
function optional(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

export function toDossierCreateInput(values: DossierIntakeValues): unknown {
  return {
    client: {
      clientId: values.clientId,
      role: values.clientRole,
      // A free-text label is only valid with role OTHER — the API rejects it otherwise.
      roleLabel: values.clientRole === "OTHER" ? optional(values.clientRoleLabel) : undefined,
    },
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
