import type { DossierSummary } from "./api/dossiers";

/**
 * الإجراء القادم — the explicit next legal action a file is waiting for
 * (AGENTS.md §2). It is a field of the dossier, not a record of its own, so
 * there is no endpoint to filter or sort by it: the list route answers the
 * caller's accessible dossiers and this pure selector picks the ones that
 * actually name an action.
 *
 * That means the thread reflects the page of dossiers it was given, not the
 * whole cabinet. Callers ask for the ACTIVE files, whose next action is the
 * only one worth chasing, and every screen using it links to the file itself so
 * the full list is one click away.
 */
export interface NextAction {
  dossierId: string;
  internalReference: string;
  text: string;
  /** `null` when the action has no date yet — it is still real work to do. */
  at: Date | null;
}

/**
 * The dossiers that name a next action, soonest first.
 *
 * Undated actions sort last rather than first: a file whose next step has no
 * date is not more urgent than one due tomorrow, and putting it at the top
 * would push a dated action off the panel.
 */
export function selectNextActions(
  dossiers: readonly DossierSummary[],
  limit = Number.POSITIVE_INFINITY,
): NextAction[] {
  return dossiers
    .filter((dossier): dossier is DossierSummary & { nextActionText: string } =>
      Boolean(dossier.nextActionText),
    )
    .map((dossier) => ({
      dossierId: dossier.id,
      internalReference: dossier.internalReference,
      text: dossier.nextActionText,
      at: dossier.nextActionAt,
    }))
    .sort((left, right) => {
      if (left.at && right.at) return left.at.getTime() - right.at.getTime();
      if (left.at) return -1;
      if (right.at) return 1;
      return 0;
    })
    .slice(0, limit);
}
