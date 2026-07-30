export const fictionalCabinetId = "cab_00000000-0000-7000-8000-000000000001";

export function fictionalDossierRef(sequence = 1): string {
  return `CIV-2026-${sequence.toString().padStart(4, "0")}`;
}
