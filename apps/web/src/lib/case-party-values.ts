import type { PartyRole } from "@dossier-calm/contracts";

/**
 * Pure form state for a party's involvement in ONE file: the legal role, whether
 * the firm represents them here, and notes. Deliberately carries no identity
 * field — changing a phone number is a party edit, changing مدعى عليه to
 * مستأنف عليه is this.
 */

export type CasePartyValues = {
  role: PartyRole;
  roleLabel: string;
  isFirmClient: boolean;
  notes: string;
};

export const emptyCasePartyValues: CasePartyValues = {
  role: "DEFENDANT",
  roleLabel: "",
  isFirmClient: false,
  notes: "",
};

export function toCasePartyInput(values: CasePartyValues) {
  const trimmed = (value: string) => (value.trim() === "" ? undefined : value.trim());
  return {
    role: values.role,
    // A free-text label is only valid with role OTHER — the API rejects it otherwise.
    roleLabel: values.role === "OTHER" ? trimmed(values.roleLabel) : undefined,
    isFirmClient: values.isFirmClient,
    notes: trimmed(values.notes),
  };
}
