import { createFileRoute, Link } from "@tanstack/react-router";
import { Building2, ChevronLeft, ChevronRight, FolderPlus, Landmark, User } from "lucide-react";
import { toast } from "sonner";

import { AppLayout } from "@/components/app-layout";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { useI18n, uiLocale } from "@/lib/i18n";
import { clients, dossiers } from "@/lib/mock-data";
import { accessibleDossierRefs } from "@/lib/party-store";
import { can } from "@/lib/session";

export const Route = createFileRoute("/clients/$id")({
  head: ({ params }) => ({
    meta: [
      { title: `الموكل ${params.id} — مكتب الفجر` },
      { name: "description", content: "بطاقة الموكل وملفاته لدى المكتب." },
      { property: "og:title", content: "الموكل — مكتب الفجر" },
      { property: "og:description", content: "بطاقة الموكل وملفاته لدى المكتب." },
    ],
  }),
  component: ClientDetailPage,
});

/** One labelled value; omitted when empty rather than rendered as a dash. */
function InfoRow({ label, value, ltr }: { label: string; value?: string; ltr?: boolean }) {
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

function ClientDetailPage() {
  const { t } = useI18n();
  const { id } = Route.useParams();

  const client = clients.find((c) => c.id === id);
  const canCreateDossier = can("dossier.create");

  if (!client) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <p className="text-sm text-muted-foreground">{t("client.notFound")}</p>
          <Link
            to="/clients"
            className="mt-4 inline-block text-sm font-medium text-gold underline-offset-4 hover:underline"
          >
            {t("client.back")}
          </Link>
        </div>
      </AppLayout>
    );
  }

  // The client's files, filtered to the ones this member may open. A confidential
  // file they cannot access is absent — and absent from the count above it too.
  const owned = dossiers.filter((d) => d.clientId === client.id);
  const visible = accessibleDossierRefs(owned.map((d) => d.ref));
  const clientDossiers = owned.filter((d) => visible.has(d.ref));

  const isOrganization = client.type === "organization";

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1100px]">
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
                {isOrganization ? <Building2 className="h-5 w-5" /> : <User className="h-5 w-5" />}
              </span>
              <div className="min-w-0">
                <h1 className="text-display text-3xl text-foreground md:text-4xl">{client.name}</h1>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusChip tone="neutral">
                    {isOrganization ? t("clients.type.organization") : t("clients.type.individual")}
                  </StatusChip>
                  <StatusChip tone={client.status === "active" ? "success" : "neutral"}>
                    {client.status === "active" ? t("status.active") : t("status.inactive")}
                  </StatusChip>
                  <StatusChip tone="navy">
                    {t("client.dossierCount", { count: clientDossiers.length })}
                  </StatusChip>
                </div>
              </div>
            </div>
            {canCreateDossier && (
              <Button
                className="bg-gold text-gold-foreground hover:bg-gold/90"
                onClick={() => toast(t("new.toast.dossier"))}
              >
                <FolderPlus className="me-2 h-4 w-4" /> {t("new.dossier")}
              </Button>
            )}
          </div>
        </div>

        <section className="mt-6 rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("client.section.info")}
          </h2>
          <dl className="divide-y divide-border px-4 py-2">
            <InfoRow label={t("client.field.phone")} value={client.phone} ltr />
            <InfoRow label={t("client.field.email")} value={client.email} ltr />
            <InfoRow
              label={t("client.field.language")}
              value={client.language === "ar" ? t("clients.lang.ar") : t("clients.lang.fr")}
            />
            <InfoRow
              label={t("client.field.balance")}
              value={
                client.balanceMAD > 0
                  ? `${client.balanceMAD.toLocaleString(uiLocale)} MAD`
                  : undefined
              }
            />
          </dl>
        </section>

        <section className="mt-6 rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("client.section.dossiers")}
          </h2>
          {clientDossiers.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              {t("client.noDossiers")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {clientDossiers.map((dossier) => (
                <li key={dossier.id}>
                  <Link
                    to="/dossiers/$id"
                    params={{ id: dossier.id }}
                    className="group flex flex-wrap items-center gap-3 px-4 py-3.5 transition-colors hover:bg-accent/60"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-mono text-xs font-semibold text-navy">
                        {dossier.ref}
                      </span>
                      <div className="truncate text-sm font-medium text-foreground">
                        {dossier.title}
                      </div>
                      <div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                        <Landmark className="h-3 w-3 shrink-0" />
                        {dossier.court}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusChip tone="navy">{t(`stage.${dossier.stage}`)}</StatusChip>
                      <StatusChip
                        tone={
                          dossier.urgency === "high"
                            ? "danger"
                            : dossier.urgency === "medium"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {dossier.nextAction}
                      </StatusChip>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground rtl-flip transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppLayout>
  );
}
