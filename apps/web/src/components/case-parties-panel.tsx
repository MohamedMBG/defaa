import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Link as LinkIcon } from "lucide-react";
import { useState } from "react";

import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CasePartyRoleBadge, PartyTypeBadge } from "@/components/party-type-badge";
import { LinkPartyDialog } from "@/components/link-party-dialog";
import { listDossierParties } from "@/lib/api/parties";
import { ApiError } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

/**
 * الأطراف inside one file: the people and organizations the firm's client is in
 * dispute — or in a matter — with. `GET /dossiers/:dossierId/parties` already
 * returns only the caller's accessible set with the identity flattened onto the
 * link (`displayName`/`type`), so nothing here re-derives access or joins a
 * separate party fetch.
 *
 * THE FIRM'S OWN CLIENT IS NOT LISTED HERE. Rows flagged `isFirmClient` — موكل
 * المكتب, the single source of truth (ADR 0009) — belong to
 * `DossierClientPanel` above. Client and party are different business concepts,
 * so they get different sections rather than one list distinguished by a badge:
 * a lawyer must see من نمثل and من هم الأطراف as two answers, not one table to
 * scan.
 */
export function CasePartiesPanel({ dossierId }: { dossierId: string }) {
  const { t } = useI18n();
  const canView = can("party.view");
  const canManage = can("party.manage");
  const [linkOpen, setLinkOpen] = useState(false);

  // Shared cache key with DossierClientPanel: both sections read one request.
  const query = useQuery({
    queryKey: ["dossiers", "parties", dossierId] as const,
    queryFn: ({ signal }) => listDossierParties(dossierId, signal),
    enabled: canView,
  });

  const parties = (query.data ?? []).filter((link) => !link.isFirmClient);

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("caseParties.title")}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">{t("caseParties.hint")}</p>
        </div>
        {canManage && (
          <Button
            size="sm"
            onClick={() => setLinkOpen(true)}
            className="bg-teal text-teal-foreground hover:bg-teal/90"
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

      {canView && query.isSuccess && parties.length === 0 && (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {t("caseParties.empty")}
        </p>
      )}

      {canView && query.isSuccess && parties.length > 0 && (
        <ul className="divide-y divide-border">
          {parties.map((link) => (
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
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {canManage && (
        <LinkPartyDialog dossierId={dossierId} open={linkOpen} onOpenChange={setLinkOpen} />
      )}
    </section>
  );
}
