import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, IdCard, UserPlus, UserRound } from "lucide-react";
import { useState } from "react";

import { AttachClientDialog } from "@/components/attach-client-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CasePartyRoleBadge, PartyTypeBadge } from "@/components/party-type-badge";
import { listDossierClients } from "@/lib/api/clients";
import { listDossierParties } from "@/lib/api/parties";
import { ApiError } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

/**
 * الموكل of one file — who the firm acts FOR — kept in its own section, never
 * mixed into the الأطراف list beside the people the client is in dispute with.
 * A lawyer opening a dossier must be able to answer "من هو موكلي؟" without
 * reading badges off a combined table.
 *
 * TWO SOURCES, ONE ANSWER. موكل المكتب is `CaseParty.isFirmClient` (ADR 0009),
 * so the authoritative rows come from the dossier's party list, which needs only
 * `party.view` — the permission that already reveals them today. When the caller
 * also holds `client.view`, `GET /dossiers/:id/clients` adds the representation
 * registration on top: the client id to link to, the cabinet's client number,
 * and the relationship status. Without that permission the section still names
 * the client and links to the identity, so removing a permission never hides who
 * the file is for.
 *
 * A party flagged موكل المكتب with no client registration is a real state
 * (`clientId: null`) and is shown as such rather than dropped.
 */
export function DossierClientPanel({ dossierId }: { dossierId: string }) {
  const { t } = useI18n();
  const canViewParties = can("party.view");
  const canViewClients = can("client.view");
  const canAttachClient = can("client.update");
  const [attachOpen, setAttachOpen] = useState(false);

  // Shared cache key with CasePartiesPanel: both sections read one request.
  const partiesQuery = useQuery({
    queryKey: ["dossiers", "parties", dossierId] as const,
    queryFn: ({ signal }) => listDossierParties(dossierId, signal),
    enabled: canViewParties,
  });

  const clientsQuery = useQuery({
    queryKey: ["dossiers", "clients", dossierId] as const,
    queryFn: ({ signal }) => listDossierClients(dossierId, signal),
    enabled: canViewClients,
  });

  const firmClients = (partiesQuery.data ?? []).filter((link) => link.isFirmClient);

  // Keyed by party, because that is what the two endpoints agree on: the client
  // list is the same CaseParty rows joined to the registration.
  const registrationByParty = new Map(
    (clientsQuery.data ?? []).map((client) => [client.partyId, client]),
  );

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex-1">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t("dossierClient.title")}
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">{t("dossierClient.hint")}</p>
          </div>
          {canViewParties && canAttachClient && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAttachOpen(true)}
              title={t("dossierClient.attach")}
            >
              <UserPlus className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {!canViewParties && (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">
          {t("dossierClient.unauthorized")}
        </p>
      )}

      {canViewParties && partiesQuery.isPending && (
        <div className="p-4">
          <Skeleton className="h-10 w-full" />
        </div>
      )}

      {canViewParties && partiesQuery.isError && (
        <div className="px-4 py-8 text-center">
          <AlertTriangle className="mx-auto h-6 w-6 text-destructive" />
          <p className="mt-3 text-sm text-foreground">
            {partiesQuery.error instanceof ApiError &&
            partiesQuery.error.code === "AUTHORIZATION_DENIED"
              ? t("dossierClient.unauthorized")
              : t("dossierClient.error.load")}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={() => partiesQuery.refetch()}
          >
            {t("parties.retry")}
          </Button>
        </div>
      )}

      {canViewParties && partiesQuery.isSuccess && firmClients.length === 0 && (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">
          {t("dossierClient.empty")}
        </p>
      )}

      {canViewParties && partiesQuery.isSuccess && firmClients.length > 0 && (
        <ul className="divide-y divide-border">
          {firmClients.map((link) => {
            const registration = registrationByParty.get(link.partyId);
            return (
              <li key={link.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal/10 text-teal">
                  <UserRound className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-foreground">
                    {link.displayName}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <PartyTypeBadge type={link.type} />
                    <CasePartyRoleBadge role={link.role} roleLabel={link.roleLabel ?? undefined} />
                    {registration?.reference && (
                      <span className="text-xs text-muted-foreground" dir="ltr">
                        {registration.reference}
                      </span>
                    )}
                  </div>
                </div>
                {/*
                  The client card when the party is registered as a client, the
                  identity card otherwise — never a link to a client record that
                  does not exist.
                */}
                {registration?.clientId ? (
                  <Button asChild variant="outline" size="sm">
                    <Link to="/clients/$id" params={{ id: registration.clientId }}>
                      <IdCard className="me-1.5 h-4 w-4" />
                      {t("dossierClient.view")}
                    </Link>
                  </Button>
                ) : (
                  <Button asChild variant="outline" size="sm">
                    <Link to="/parties/$id" params={{ id: link.partyId }}>
                      <IdCard className="me-1.5 h-4 w-4" />
                      {t("dossierClient.viewParty")}
                    </Link>
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canAttachClient && (
        <AttachClientDialog dossierId={dossierId} open={attachOpen} onOpenChange={setAttachOpen} />
      )}
    </section>
  );
}
