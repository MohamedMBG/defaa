import { isEntityPartyType } from "@defaa/contracts";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ExternalLink, UserPlus, Users } from "lucide-react";
import { useState } from "react";

import { AppLayout } from "@/components/app-layout";
import { EditPartyDialog } from "@/components/edit-party-dialog";
import { CasePartyRoleBadge, FirmClientBadge, PartyTypeBadge } from "@/components/party-type-badge";
import { RegisterClientDialog } from "@/components/register-client-dialog";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getParty } from "@/lib/api/parties";
import { ApiError } from "@/lib/api/errors";
import { clientStatusKey, clientStatusTone } from "@/lib/client-labels";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

export const Route = createFileRoute("/parties/$id")({
  head: ({ params }) => ({
    meta: [
      { title: `الطرف ${params.id} — دفاع` },
      { name: "description", content: "معلومات الطرف والملفات المرتبطة به." },
      { property: "og:title", content: "الطرف — دفاع" },
      { property: "og:description", content: "معلومات الطرف والملفات المرتبطة به." },
    ],
  }),
  component: PartyDetailPage,
});

/** One labelled value; omitted entirely when empty, never rendered as "—". */
function InfoRow({ label, value, ltr }: { label: string; value?: string | null; ltr?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
      <dt className="w-44 shrink-0 text-xs uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd className="min-w-0 text-sm text-foreground" {...(ltr ? { dir: "ltr" } : {})}>
        {value}
      </dd>
    </div>
  );
}

export function PartyDetailPage() {
  const { t } = useI18n();
  const { id } = Route.useParams();
  const canView = can("party.view");
  const canManage = can("party.manage");
  // Offered only when the API said "not a client" (`client: null`); an absent
  // field means the member cannot see client data at all.
  const canRegisterClient = can("client.create");
  const [editOpen, setEditOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);

  const query = useQuery({
    queryKey: ["parties", "detail", id] as const,
    queryFn: ({ signal }) => getParty(id, signal),
    enabled: canView,
  });
  const party = query.data;

  if (!canView) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <Users className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">{t("parties.unauthorized")}</p>
        </div>
      </AppLayout>
    );
  }

  if (query.isPending) {
    return (
      <AppLayout>
        <div className="app-page-detail space-y-4">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </AppLayout>
    );
  }

  if (query.isError) {
    // A missing party and one the caller cannot access read identically — the
    // API itself never discloses which (AGENTS.md §2).
    const notFound = query.error instanceof ApiError && query.error.code === "RESOURCE_NOT_FOUND";
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <p className="text-sm text-muted-foreground">
            {notFound ? t("party.notFound") : t("party.error.load")}
          </p>
          {notFound ? (
            <Link
              to="/parties"
              className="mt-4 inline-block text-sm font-medium text-teal underline-offset-4 hover:underline"
            >
              {t("party.back")}
            </Link>
          ) : (
            <Button variant="outline" size="sm" className="mt-4" onClick={() => query.refetch()}>
              {t("parties.retry")}
            </Button>
          )}
        </div>
      </AppLayout>
    );
  }

  if (!party) return null;

  const entity = isEntityPartyType(party.type);

  return (
    <AppLayout>
      <div className="app-page-detail">
        <Link
          to="/parties"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4 rtl-flip" /> {t("party.back")}
        </Link>

        <div className="mt-4 rounded-lg border border-border bg-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-display text-3xl text-foreground md:text-4xl">
                {party.displayName}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <PartyTypeBadge type={party.type} />
                {/* `client` is absent without client.view: nothing is shown,
                    rather than a misleading "not a client". */}
                {party.client && (
                  <>
                    <StatusChip tone={clientStatusTone(party.client.status)}>
                      {t("directory.clientChip", {
                        status: t(clientStatusKey(party.client.status)),
                      })}
                    </StatusChip>
                    <Link
                      to="/clients/$id"
                      params={{ id: party.client.id }}
                      className="text-sm font-medium text-teal underline-offset-4 hover:underline"
                    >
                      {t("directory.openClient")}
                    </Link>
                  </>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {party.client === null && canRegisterClient && (
                <Button
                  className="bg-teal text-teal-foreground hover:bg-teal/90"
                  onClick={() => setRegisterOpen(true)}
                >
                  <UserPlus className="me-2 h-4 w-4" aria-hidden />
                  {t("directory.client.register")}
                </Button>
              )}
              {canManage && (
                <Button variant="outline" onClick={() => setEditOpen(true)}>
                  {t("common.edit")}
                </Button>
              )}
            </div>
          </div>
        </div>

        <section className="mt-6 rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("party.section.info")}
          </h2>
          <dl className="divide-y divide-border px-4 py-2">
            {/* Only the fields this party actually has — no wall of dashes. */}
            {!entity && (
              <InfoRow label={t("party.field.nationalId")} value={party.nationalId} ltr />
            )}
            {entity && (
              <>
                <InfoRow
                  label={t("party.field.registrationNumber")}
                  value={party.registrationNumber}
                  ltr
                />
                <InfoRow label={t("party.field.iceNumber")} value={party.iceNumber} ltr />
                <InfoRow
                  label={t("party.field.legalRepresentative")}
                  value={party.legalRepresentative}
                />
              </>
            )}
            <InfoRow label={t("party.field.phone")} value={party.phone} ltr />
            <InfoRow label={t("party.field.email")} value={party.email} ltr />
            <InfoRow label={t("party.field.addressLine")} value={party.addressLine} />
            <InfoRow label={t("party.field.city")} value={party.city} />
            <InfoRow label={t("party.field.notes")} value={party.notes} />
          </dl>
        </section>

        <section className="mt-6 rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("party.section.dossiers")}
          </h2>
          {party.caseParties.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              {t("party.noDossiers")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {party.caseParties.map((link) => (
                <li key={link.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <Link
                    to="/dossiers/$id"
                    params={{ id: link.dossierId }}
                    className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium text-navy hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{t("party.openDossier")}</span>
                  </Link>
                  <div className="flex flex-wrap items-center gap-2">
                    <CasePartyRoleBadge role={link.role} roleLabel={link.roleLabel ?? undefined} />
                    {link.isFirmClient && <FirmClientBadge />}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {canManage && party && (
        <EditPartyDialog party={party} open={editOpen} onOpenChange={setEditOpen} />
      )}
      {canRegisterClient && party.client === null && (
        <RegisterClientDialog party={party} open={registerOpen} onOpenChange={setRegisterOpen} />
      )}
    </AppLayout>
  );
}
