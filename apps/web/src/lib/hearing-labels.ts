import {
  HEARING_PURPOSES,
  HEARING_STATUSES,
  type HearingPurpose,
  type HearingStatus,
} from "@dossier-calm/contracts";

/**
 * The single mapping from the backend's hearing vocabulary to the Arabic
 * catalogue, mirroring `lib/dossier-labels.ts`. No component switches on a raw
 * status or purpose string, and no component hard-codes a label.
 */
export const hearingStatusKey = (status: HearingStatus): string => `hearing.status.${status}`;
export const hearingPurposeKey = (purpose: HearingPurpose): string => `hearing.purpose.${purpose}`;

/**
 * What the sitting is for, as the user should read it.
 *
 * A free-text `purposeLabel` is only ever stored with purpose `OTHER` — the
 * contract and a database CHECK constraint both refuse the pair otherwise — so
 * with any named purpose the catalogue label is the whole truth. When the label
 * is present it is the firm's own wording and is rendered verbatim.
 */
export function hearingPurposeText(
  hearing: { purpose: HearingPurpose; purposeLabel: string | null },
  t: (key: string) => string,
): string {
  if (hearing.purpose === "OTHER" && hearing.purposeLabel) return hearing.purposeLabel;
  return t(hearingPurposeKey(hearing.purpose));
}

/**
 * Tone for a `StatusChip`. Never the only signal: every caller renders the
 * Arabic label beside it, and an icon where the state matters (AGENTS.md §4).
 */
export function hearingStatusTone(
  status: HearingStatus,
): "success" | "neutral" | "navy" | "warning" | "gold" {
  switch (status) {
    case "SCHEDULED":
      return "navy";
    case "HELD":
      return "success";
    case "POSTPONED":
      return "warning";
    case "ADJOURNED_FOR_DELIBERATION":
      return "gold";
    case "CANCELLED":
    default:
      return "neutral";
  }
}

/** A hearing whose outcome has been recorded is no longer pending on the calendar. */
export function isSettledHearing(status: HearingStatus): boolean {
  return status !== "SCHEDULED";
}

export { HEARING_PURPOSES, HEARING_STATUSES };
export type { HearingPurpose, HearingStatus };
