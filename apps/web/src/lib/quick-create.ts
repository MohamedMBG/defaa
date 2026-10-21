import { can } from "@/lib/session";

export type QuickCreateKind = "client" | "party" | "dossier" | "hearing" | "task" | "document";

/**
 * Sidebar sections that own a create flow, keyed by their nav route. The
 * permission is the same one the section page checks before rendering its own
 * create button; hiding the «+» is only an affordance — the API refuses the
 * write server-side regardless (AGENTS.md §6).
 */
export const QUICK_CREATE_BY_ROUTE: Readonly<
  Record<string, { kind: QuickCreateKind; permission: Parameters<typeof can>[0] }>
> = {
  // «الموكلون والأطراف» opens the unified identity dialog («موكل لدى المكتب»
  // unticked). `/clients` is that entry's target only for a member without
  // `party.view`, who registers an existing identity as a client.
  "/parties": { kind: "party", permission: "party.manage" },
  "/clients": { kind: "client", permission: "client.create" },
  "/dossiers": { kind: "dossier", permission: "dossier.create" },
  "/calendrier": { kind: "hearing", permission: "hearing.manage" },
  "/taches": { kind: "task", permission: "task.manage" },
  "/documents": { kind: "document", permission: "document.upload" },
};

/** The create flow a nav route offers to this member, if any. */
export function quickCreateFor(to: string): QuickCreateKind | null {
  const entry = QUICK_CREATE_BY_ROUTE[to];
  if (to === "/clients" && !can("party.manage") && !can("party.view")) return null;
  return entry && can(entry.permission) ? entry.kind : null;
}
