import {
  DOSSIER_CATEGORIES,
  DOSSIER_STAGES,
  DOSSIER_STATUSES,
  type DossierCategory,
  type DossierStage,
  type DossierStatus,
} from "@dossier-calm/contracts";

/**
 * The single mapping from the backend's dossier vocabularies to the Arabic
 * catalogue, mirroring `lib/client-labels.ts`. No component switches on a raw
 * status/category/stage string.
 */
export const dossierStatusKey = (status: DossierStatus): string => `dossier.status.${status}`;
export const dossierCategoryKey = (category: DossierCategory): string =>
  `dossier.category.${category}`;
export const dossierStageKey = (stage: DossierStage): string => `dossier.stage.${stage}`;

export const DOSSIER_STATUS_FILTERS: readonly { value: DossierStatus | null; labelKey: string }[] =
  [
    { value: null, labelKey: "dossiers.filter.all" },
    { value: "DRAFT", labelKey: "dossier.status.DRAFT" },
    { value: "ACTIVE", labelKey: "dossier.status.ACTIVE" },
    { value: "STAYED", labelKey: "dossier.status.STAYED" },
    { value: "CLOSED", labelKey: "dossier.status.CLOSED" },
    { value: "ARCHIVED", labelKey: "dossier.status.ARCHIVED" },
  ];

export function dossierStatusTone(
  status: DossierStatus,
): "success" | "neutral" | "navy" | "warning" | "danger" {
  switch (status) {
    case "ACTIVE":
      return "success";
    case "DRAFT":
      return "navy";
    case "STAYED":
      return "warning";
    case "ARCHIVED":
      return "warning";
    case "CLOSED":
    default:
      return "neutral";
  }
}

export { DOSSIER_CATEGORIES, DOSSIER_STAGES, DOSSIER_STATUSES };
export type { DossierCategory, DossierStage, DossierStatus };
