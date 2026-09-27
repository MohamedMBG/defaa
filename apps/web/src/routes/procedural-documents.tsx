import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { FileText, Gavel, RefreshCw, Send } from "lucide-react";

import { AppLayout } from "@/components/app-layout";
import { ProceduralDocumentWorkspace } from "@/components/procedural-document-workspace";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { listNotificationFiles, notificationFileExportUrl } from "@/lib/api/notification-files";
import { listEnforcementFiles, enforcementFileExportUrl } from "@/lib/api/enforcement-files";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

export const Route = createFileRoute("/procedural-documents")({
  head: () => ({ meta: [{ title: "التبليغ والتنفيذ — دفاع" }] }),
  component: ProceduralDocumentsPage,
});

function ProceduralDocumentsPage() {
  const { t } = useI18n();
  const canViewProcedural = can("procedural_document.view");
  const canViewNotification = can("notification_file.view");
  const canViewEnforcement = can("enforcement.view");

  return (
    <AppLayout>
      <div className="app-page space-y-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="eyebrow">{t("proceduralDocuments.eyebrow")}</p>
            <h1 className="page-title">{t("nav.proceduralDocuments")}</h1>
            <p className="page-subtitle">{t("proceduralDocuments.globalDescription")}</p>
          </div>
        </div>

        {canViewProcedural && <ProceduralDocumentWorkspace source="sidebar" />}
        {!canViewProcedural && (
          <div className="rounded-lg border border-border bg-surface px-5 py-8 text-center text-sm text-muted-foreground">
            {t("proceduralDocuments.denied")}
          </div>
        )}

        {(canViewNotification || canViewEnforcement) && (
          <LegacyProcedureRecords
            canViewNotification={canViewNotification}
            canViewEnforcement={canViewEnforcement}
          />
        )}
      </div>
    </AppLayout>
  );
}

function LegacyProcedureRecords({
  canViewNotification,
  canViewEnforcement,
}: {
  canViewNotification: boolean;
  canViewEnforcement: boolean;
}) {
  const { t } = useI18n();
  const notificationQuery = useQuery({
    queryKey: ["notification-files", "unified-page"],
    queryFn: ({ signal }) => listNotificationFiles(signal),
    enabled: canViewNotification,
  });
  const enforcementQuery = useQuery({
    queryKey: ["enforcement-files", "unified-page"],
    queryFn: ({ signal }) => listEnforcementFiles(signal),
    enabled: canViewEnforcement,
  });

  const loading =
    (canViewNotification && notificationQuery.isPending) ||
    (canViewEnforcement && enforcementQuery.isPending);
  const error =
    (canViewNotification && notificationQuery.isError) ||
    (canViewEnforcement && enforcementQuery.isError);
  const refresh = () => {
    if (canViewNotification) void notificationQuery.refetch();
    if (canViewEnforcement) void enforcementQuery.refetch();
  };

  return (
    <section className="space-y-4" aria-labelledby="legacy-procedure-records-heading" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="legacy-procedure-records-heading" className="text-base font-semibold">
            {t("proceduralDocuments.legacyHeading")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("proceduralDocuments.legacyDescription")}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={refresh} disabled={loading}>
          <RefreshCw className="ms-2 h-4 w-4" />
          {t("proceduralDocuments.refresh")}
        </Button>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-5 text-sm text-destructive">
          {t("proceduralDocuments.legacyError")}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b bg-muted/40">
              <tr>
                <th className="px-4 py-3 text-start">{t("proceduralDocuments.typeColumn")}</th>
                <th className="px-4 py-3 text-start">{t("proceduralDocuments.fileColumn")}</th>
                <th className="px-4 py-3 text-start">{t("proceduralDocuments.clientColumn")}</th>
                <th className="px-4 py-3 text-start">{t("proceduralDocuments.partyColumn")}</th>
                <th className="px-4 py-3 text-start">{t("proceduralDocuments.statusColumn")}</th>
                <th className="px-4 py-3 text-start">{t("proceduralDocuments.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {canViewNotification &&
                notificationQuery.data?.items.map((file) => (
                  <tr key={`notification-${file.id}`} className="border-b last:border-0">
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-teal/10 px-2.5 py-1 text-xs font-medium text-teal-800">
                        <Send className="h-3.5 w-3.5" />
                        {t("proceduralDocuments.type.notification")}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        className="font-medium text-primary hover:underline"
                        to="/dossiers/$id"
                        params={{ id: file.dossierId }}
                      >
                        {file.subject}
                      </Link>
                    </td>
                    <td className="px-4 py-3">{file.clientName}</td>
                    <td className="px-4 py-3">{file.partyToNotifyName}</td>
                    <td className="px-4 py-3">{t(`notificationFiles.status.${file.status}`)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <a
                          className="text-xs text-primary hover:underline"
                          href={notificationFileExportUrl(file.id, "pdf")}
                        >
                          PDF
                        </a>
                        <a
                          className="text-xs text-primary hover:underline"
                          href={notificationFileExportUrl(file.id, "word")}
                        >
                          Word
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              {canViewEnforcement &&
                enforcementQuery.data?.items.map((file) => (
                  <tr key={`enforcement-${file.id}`} className="border-b last:border-0">
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-gold/20 px-2.5 py-1 text-xs font-medium text-amber-900">
                        <Gavel className="h-3.5 w-3.5" />
                        {t("proceduralDocuments.type.enforcement")}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        className="font-medium text-primary hover:underline"
                        to="/dossiers/$id"
                        params={{ id: file.dossierId }}
                      >
                        {file.subject}
                      </Link>
                    </td>
                    <td className="px-4 py-3">{file.clientName}</td>
                    <td className="px-4 py-3">{file.debtorName}</td>
                    <td className="px-4 py-3">{t(`enforcementFiles.status.${file.status}`)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <a
                          className="text-xs text-primary hover:underline"
                          href={enforcementFileExportUrl(file.id, "pdf")}
                        >
                          PDF
                        </a>
                        <a
                          className="text-xs text-primary hover:underline"
                          href={enforcementFileExportUrl(file.id, "word")}
                        >
                          Word
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              {!notificationQuery.data?.items.length && !enforcementQuery.data?.items.length && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-muted-foreground">
                    {t("proceduralDocuments.legacyEmpty")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
