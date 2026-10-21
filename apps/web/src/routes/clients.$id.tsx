import { isEntityPartyType } from "@defaa/contracts";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Pencil,
  Plus,
  User,
} from "lucide-react";
import { useState } from "react";

import { AppLayout } from "@/components/app-layout";
import { AttachDossierDialog } from "@/components/attach-dossier-dialog";
import { ClientArchiveAction } from "@/components/client-archive-action";
import { ClientDossierUnlinkAction } from "@/components/client-dossier-unlink-action";
import { ClientEditDialog } from "@/components/client-edit-dialog";
import { CasePartyRoleBadge, PartyTypeBadge } from "@/components/party-type-badge";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getClient, type ClientDossier } from "@/lib/api/clients";
import { ApiError } from "@/lib/api/errors";
import { clientStatusKey, clientStatusTone } from "@/lib/client-labels";
import { dossierStageKey, dossierStatusKey, dossierStatusTone } from "@/lib/dossier-labels";
import { useI18n, uiLocale } from "@/lib/i18n";
import { can } from "@/lib/session";

export const Route = createFileRoute("/clients/$id")({
  head: () => ({
    meta: [
      { title: "بطاقة الموكل — دفاع" },
      { name: "description", content: "بطاقة الموكل وملفاته لدى المكتب." },
      { property: "og:title", content: "الموكل — دفاع" },
      { property: "og:description", content: "بطاقة الموكل وملفاته لدى المكتب." },
    ],
  }),
  component: ClientDetailPage,
});

type TFn = ReturnType<typeof useI18n>["t"];

/** One labelled value; omitted when empty rather than rendered as a dash. */
function InfoRow({ label, value, ltr }: { label: string; value?: string | null; ltr?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
      <dt className="w-40 shrink-0 text-xs uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd className="min-w-0 text-sm text-foreground" {...(ltr ? { dir: "ltr" } : {})}>
        {value}
      </dd>
    </div>
  );
}

function DossierRow({
  dossier,
  clientId,
  canManage,
  t,
}: {
  dossier: ClientDossier;
  clientId: string;
  canManage: boolean;
  t: TFn;
}) {
  return (
    <li className="flex items-stretch">
      <Link
        to="/dossiers/$id"
        params={{ id: dossier.dossierId }}
        aria-label={t("dossiers.open", { ref: dossier.internalReference })}
        className="group flex flex-1 flex-wrap items-center gap-3 px-4 py-3.5 transition-colors hover:bg-accent/60"
      >
        <div className="min-w-0 flex-1">
          <span className="font-mono text-xs font-semibold text-navy">
            {dossier.internalReference}
          </span>
          <div className="truncate text-sm font-medium text-foreground">{dossier.title}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* The client's legal role in THIS file, not a property of the client. */}
          <CasePartyRoleBadge role={dossier.role} roleLabel={dossier.roleLabel ?? undefined} />
          <StatusChip tone="navy">{t(dossierStageKey(dossier.stage))}</StatusChip>
          <StatusChip tone={dossierStatusTone(dossier.status)}>
            {t(dossierStatusKey(dossier.status))}
          </StatusChip>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground rtl-flip transition-transform group-hover:translate-x-0.5" />
      </Link>
      {canManage && (
        <div className="flex items-center pe-2">
          <ClientDossierUnlinkAction clientId={clientId} dossier={dossier} />
        </div>
      )}
    </li>
  );
}

export function ClientDetailPage() {
  const { t } = useI18n();
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const canView = can("client.view");
  const canViewParty = can("party.view");
  const canUpdate = can("client.update");

  const [editOpen, setEditOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);

  const query = useQuery({
    queryKey: ["clients", "detail", id] as const,
    queryFn: ({ signal }) => getClient(id, signal),
    enabled: canView,
  });
  const client = query.data;

  if (!canView) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <p className="text-sm text-muted-foreground">{t("clients.unauthorized")}</p>
        </div>
      </AppLayout>
    );
  }

  if (query.isPending) {
    return (
      <AppLayout>
        <div className="app-page-detail space-y-4" data-testid="client-detail-skeleton">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </AppLayout>
    );
  }

  if (query.isError) {
    // An unreachable client and one that does not exist are the same 404 by
    // design, and the page says the same thing for both.
    const notFound = query.error instanceof ApiError && query.error.code === "RESOURCE_NOT_FOUND";
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <p className="text-sm text-muted-foreground">
            {notFound ? t("client.notFound") : t("clients.error.load")}
          </p>
          {notFound ? (
            <Link
              to="/clients"
              className="mt-4 inline-block text-sm font-medium text-teal underline-offset-4 hover:underline"
            >
              {t("client.back")}
            </Link>
          ) : (
            <Button variant="outline" size="sm" className="mt-4" onClick={() => query.refetch()}>
              {t("clients.retry")}
            </Button>
          )}
        </div>
      </AppLayout>
    );
  }

  if (!client) return null;

  return (
    <AppLayout>
      <div className="app-page-detail">
        <Link
          to="/clients"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4 rtl-flip" /> {t("client.back")}
        </Link>

        <div className="mt-4 rounded-lg border border-border bg-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-navy/8 text-navy">
                {isEntityPartyType(client.partyType) ? (
                  <Building2 className="h-5 w-5" />
                ) : (
                  <User className="h-5 w-5" />
                )}
              </span>
              <div className="min-w-0">
                <h1 className="text-display text-3xl text-foreground md:text-4xl">
                  {client.displayName}
                </h1>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <PartyTypeBadge type={client.partyType} />
                  <StatusChip tone={clientStatusTone(client.status)}>
                    {t(clientStatusKey(client.status))}
                  </StatusChip>
                  {/*
                   * No separate "archived" chip: the API writes `archivedAt` and
                   * `status = ARCHIVED` together under a CHECK constraint, so the
                   * status chip above already says it once.
                   */}
                  <StatusChip tone="navy">
                    {t("client.dossierCount", { count: client.dossiers.length })}
                  </StatusChip>
                </div>
              </div>
            </div>

            {/*
             * Identity — name, CIN/RC/ICE, contact — belongs to the party (ADR
             * 0013). The edit dialog writes it to the party itself (with
             * `party.manage`) and the relationship to the client (with
             * `client.update`), so no second copy can drift; archive is a soft
             * delete guarded by its own permission.
             */}
            <div className="flex flex-wrap items-center gap-2">
              {(canUpdate || can("party.manage")) && (
                <Button variant="outline" onClick={() => setEditOpen(true)}>
                  <Pencil className="me-2 h-4 w-4" aria-hidden /> {t("client.edit.action")}
                </Button>
              )}
              {canViewParty && (
                <Button variant="outline" asChild>
                  <Link to="/parties/$id" params={{ id: client.partyId }}>
                    <ExternalLink className="me-2 h-4 w-4" /> {t("client.viewParty")}
                  </Link>
                </Button>
              )}
              <ClientArchiveAction
                client={client}
                onArchived={() => navigate({ to: "/clients" })}
              />
            </div>
          </div>
        </div>

        <section className="mt-6 rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("client.section.info")}
          </h2>
          <dl className="divide-y divide-border px-4 py-2">
            <InfoRow label={t("client.field.reference")} value={client.reference} ltr />
            <InfoRow
              label={t("client.field.since")}
              value={client.clientSince?.toLocaleDateString(uiLocale)}
            />
            {/* Status is not repeated here — the header chip already carries it. */}
            {/* Notes about the REPRESENTATION, not about the party's identity. */}
            <InfoRow label={t("client.field.notes")} value={client.notes} />
          </dl>
          {!client.reference && !client.clientSince && !client.notes && (
            <p className="px-4 pb-4 text-sm text-muted-foreground">{t("client.noInfo")}</p>
          )}
        </section>

        <section className="mt-6 rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t("client.section.dossiers")}
            </h2>
            {canUpdate && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setAttachOpen(true)}
                disabled={client.status === "ARCHIVED"}
              >
                <Plus className="me-1.5 h-4 w-4" aria-hidden /> {t("client.dossier.attach.action")}
              </Button>
            )}
          </div>
          {client.dossiers.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              {t("client.noDossiers")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {client.dossiers.map((dossier) => (
                <DossierRow
                  key={dossier.casePartyId}
                  dossier={dossier}
                  clientId={client.id}
                  canManage={canUpdate}
                  t={t}
                />
              ))}
            </ul>
          )}
        </section>
      </div>

      <ClientEditDialog client={client} open={editOpen} onOpenChange={setEditOpen} />
      <AttachDossierDialog clientId={client.id} open={attachOpen} onOpenChange={setAttachOpen} />
    </AppLayout>
  );
}
