import {
  DEADLINE_KINDS,
  DEADLINE_STATUSES,
  DEADLINE_URGENCIES,
  type DeadlineKind,
  type DeadlineStatus,
  type DeadlineUrgency,
} from "@dossier-calm/contracts";

/**
 * The single mapping from the backend's deadline vocabulary to the Arabic
 * catalogue, mirroring `lib/dossier-labels.ts`.
 *
 * Urgency is NOT a stored field: callers derive it with `deadlineUrgency` from
 * `@dossier-calm/contracts`, passing their own instant and the cabinet
 * timezone, and only then ask for its label here.
 */
export const deadlineKindKey = (kind: DeadlineKind): string => `deadline.kind.${kind}`;
export const deadlineStatusKey = (status: DeadlineStatus): string => `deadline.status.${status}`;
export const deadlineUrgencyKey = (urgency: DeadlineUrgency): string =>
  `deadline.urgency.${urgency}`;

/**
 * What to write on a deadline's chip.
 *
 * `SETTLED` collapses two very different facts — the work was done, or the
 * period no longer applies — so a settled deadline is labelled by its status
 * instead. Every other urgency is about the date, and the urgency label is the
 * one that carries the meaning.
 */
export function deadlineStateKey(status: DeadlineStatus, urgency: DeadlineUrgency): string {
  return urgency === "SETTLED" ? deadlineStatusKey(status) : deadlineUrgencyKey(urgency);
}

/**
 * Tone for a `StatusChip`. Colour is never the only signal of urgency
 * (AGENTS.md §4): every caller pairs this with an icon AND the Arabic label,
 * so a member who cannot distinguish the hues still reads "متأخر".
 */
export function deadlineUrgencyTone(
  urgency: DeadlineUrgency,
): "danger" | "warning" | "navy" | "neutral" {
  switch (urgency) {
    case "OVERDUE":
      return "danger";
    case "DUE_TODAY":
      return "warning";
    case "UPCOMING":
      return "navy";
    case "SETTLED":
    default:
      return "neutral";
  }
}

export { DEADLINE_KINDS, DEADLINE_STATUSES, DEADLINE_URGENCIES };
export type { DeadlineKind, DeadlineStatus, DeadlineUrgency };
