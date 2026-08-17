import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Link as LinkIcon } from "lucide-react";

import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CasePartyRoleBadge, FirmClientBadge, PartyTypeBadge } from "@/components/party-type-badge";
import { listDossierParties } from "@/lib/api/parties";
import { ApiError } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

/**
 * الأطراف inside one file — read-only. `GET /dossiers/:dossierId/parties`
 * already returns only the caller's accessible set with the identity flattened
 * onto the link (`displayName`/`type`), so nothing here re-derives access or
 * joins a separate party fetch.
 *
 * Linking, editing a role, or unlinking a party is not wired yet; those
 * actions stay off this panel rather than simulate a write that the server
 * does not perform.
 */
export function CasePartiesPanel({ dossierId }: { dossierId: string }) {
  const { t } = useI18n();
  const canView = can("party.view");
  const canManage = can("party.manage");

  const query = useQuery({
    queryKey: ["dossiers", "parties", dossierId] as const,
    queryFn: ({ signal }) => listDossierParties(dossierId, signal),
    enabled: canView,
  });

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("caseParties.title")}
        </h3>
        {canManage && (
          <Button
            size="sm"
            disabled
            title={t("parties.write.soon")}
            aria-disabled="true"
            className="bg-gold text-gold-foreground hover:bg-gold/90"
          >
            <LinkIcon className="me-1.5 h-4 w-4" /> {t("caseParties.add")}
          </Button>
        )}
      </div>

      {!canView && (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {t("caseParties.unauthorized")}
        </p>
      )}

      {canView && query.isPending && (
        <div className="space-y-3 p-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      )}

      {canView && query.isError && (
        <div className="px-4 py-10 text-center">
          <AlertTriangle className="mx-auto h-6 w-6 text-destructive" />
          <p className="mt-3 text-sm text-foreground">
            {query.error instanceof ApiError && query.error.code === "AUTHORIZATION_DENIED"
              ? t("caseParties.unauthorized")
              : t("caseParties.error.load")}
          </p>
          <Button variant="outline" size="sm" className="mt-4" onClick={() => query.refetch()}>
            {t("parties.retry")}
          </Button>
        </div>
      )}

      {canView && query.isSuccess && query.data.length === 0 && (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {t("caseParties.empty")}
        </p>
      )}

      {canView && query.isSuccess && query.data.length > 0 && (
        <ul className="divide-y divide-border">
          {query.data.map((link) => (
            <li key={link.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <Link
                  to="/parties/$id"
                  params={{ id: link.partyId }}
                  className="truncate text-sm font-medium text-foreground hover:underline"
                >
                  {link.displayName}
                </Link>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <PartyTypeBadge type={link.type} />
                  <CasePartyRoleBadge role={link.role} roleLabel={link.roleLabel ?? undefined} />
                  {link.isFirmClient && <FirmClientBadge />}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
