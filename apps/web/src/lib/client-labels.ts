import { CLIENT_STATUSES, type ClientStatus } from "@dossier-calm/contracts";

/**
 * The single mapping from the backend's client-status vocabulary to the
 * Arabic catalogue, mirroring `lib/party-labels.ts`. No component switches on
 * a raw status string.
 */
export const clientStatusKey = (status: ClientStatus): string => `client.status.${status}`;

export const CLIENT_STATUS_FILTERS: readonly { value: ClientStatus | null; labelKey: string }[] = [
  { value: null, labelKey: "clients.filter.all" },
  { value: "PROSPECT", labelKey: "clients.filter.prospect" },
  { value: "ACTIVE", labelKey: "clients.filter.active" },
  { value: "INACTIVE", labelKey: "clients.filter.inactive" },
  { value: "ARCHIVED", labelKey: "clients.filter.archived" },
];

export function clientStatusTone(status: ClientStatus): "success" | "neutral" | "navy" | "warning" {
  switch (status) {
    case "ACTIVE":
      return "success";
    case "PROSPECT":
      return "navy";
    case "ARCHIVED":
      return "warning";
    case "INACTIVE":
    default:
      return "neutral";
  }
}

export { CLIENT_STATUSES };
export type { ClientStatus };
