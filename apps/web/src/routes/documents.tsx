import { type DocumentSource, type DocumentStatus } from "@dossier-calm/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Download, FileText, Plus, RefreshCw, Search, ShieldAlert, X } from "lucide-react";
import { useMemo, useState } from "react";

import { AppLayout } from "@/components/app-layout";
import {
  DOCUMENT_SOURCES,
  DocumentUploadDialog,
  formatDocumentSize,
} from "@/components/document-upload-dialog";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DOCUMENT_PAGE_SIZE_DEFAULT,
  approveDocument,
  documentContentUrl,
  listDocuments,
  reviewDocument,
  submitDocument,
  type DocumentSummary,
} from "@/lib/api/documents";
import { DOSSIER_PAGE_SIZE_DEFAULT, listDossiers } from "@/lib/api/dossiers";
import { CABINET_DEFAULT_TIME_ZONE, formatZonedDate } from "@/lib/calendar-week";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";
import { toast } from "sonner";

export const Route = createFileRoute("/documents")({
  head: () => ({
    meta: [
      { title: "الوثائق — موكل" },
      {
        name: "description",
        content: "إدارة وثائق وملفات المكتب، مصنفة حسب الملف والمصدر.",
      },
      { property: "og:title", content: "الوثائق — موكل" },
      { property: "og:description", content: "إدارة وثائق وملفات المكتب." },
    ],
  }),
  component: DocumentsPage,
});

const sourceTone: Record<DocumentSource, "navy" | "gold" | "warning" | "success" | "neutral"> = {
  CABINET: "navy",
  ADVERSE: "warning",
  COURT: "gold",
  CLIENT: "success",
  INTERNAL: "neutral",
};

const statusTone: Record<DocumentStatus, "navy" | "gold" | "warning" | "success"> = {
  DRAFT: "warning",
  REVIEWED: "navy",
  APPROVED: "success",
  SUBMITTED: "gold",
};

function DocumentsPage() {
  const { t } = useI18n();
  const canView = can("document.view");
  const canUpload = can("document.upload");
  const canDownload = can("document.download");

  const [open, setOpen] = useState(false);
  const [replaceDocument, setReplaceDocument] = useState<DocumentSummary | null>(null);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<DocumentSource | "all">("all");

  // Filtered server-side (AGENTS.md §8): the endpoint is paginated, so
  // narrowing the fetched page in the browser would silently hide matches that
  // live on a later page.
  const documentQuery = useQuery({
    queryKey: ["documents", { search, source: sourceFilter }],
    queryFn: ({ signal }) =>
      listDocuments(
        {
          ...(search ? { search } : {}),
          ...(sourceFilter === "all" ? {} : { source: sourceFilter }),
          page: 1,
          pageSize: DOCUMENT_PAGE_SIZE_DEFAULT,
        },
        signal,
      ),
    enabled: canView,
  });

  // A document belongs to exactly one dossier: the upload dialog needs the
  // files it can attach to, and the table needs their references to name the
  // dossier a document sits on.
  const dossierQuery = useQuery({
    queryKey: ["dossiers", "document-targets"],
    queryFn: ({ signal }) =>
      listDossiers({ includeArchived: true, page: 1, pageSize: DOSSIER_PAGE_SIZE_DEFAULT }, signal),
    enabled: canView,
    staleTime: 60_000,
  });

  const dossiers = useMemo(() => dossierQuery.data?.items ?? [], [dossierQuery.data]);
  const refs = useMemo(
    () => new Map(dossiers.map((dossier) => [dossier.id, dossier.internalReference])),
    [dossiers],
  );

  const items = documentQuery.data?.items ?? [];
  const total = documentQuery.data?.total ?? 0;

  return (
    <AppLayout>
      <div className="app-page">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-display text-3xl text-foreground md:text-4xl">
              {t("documents.title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("documents.subtitle")}{" "}
              {documentQuery.isSuccess && (
                <span className="text-muted-foreground/70">
                  ({t("documents.count", { count: total })})
                </span>
              )}
            </p>
          </div>
          {canUpload && (
            <Button
              className="bg-teal text-teal-foreground hover:bg-teal/90"
              disabled={dossiers.length === 0}
              title={dossiers.length === 0 ? t("documents.dialog.noDossier") : undefined}
              onClick={() => setOpen(true)}
            >
              <Plus className="me-2 h-4 w-4" /> {t("documents.upload")}
            </Button>
          )}
        </div>

        {!canView ? (
          <div className="mt-8 flex items-center gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm">
            <ShieldAlert className="h-4 w-4 text-warning" aria-hidden />
            {t("documents.denied")}
          </div>
        ) : (
          <>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-muted-foreground" />
                <Input
                  id="documents-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("documents.search")}
                  className="ps-9"
                  aria-label={t("documents.search")}
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute inset-y-0 end-3 my-auto text-muted-foreground hover:text-foreground"
                    aria-label={t("common.close")}
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <Select
                value={sourceFilter}
                onValueChange={(v) => setSourceFilter(v as DocumentSource | "all")}
              >
                <SelectTrigger className="w-[160px]" aria-label={t("documents.col.source")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("documents.filter.all")}</SelectItem>
                  {DOCUMENT_SOURCES.map((source) => (
                    <SelectItem key={source} value={source}>
                      {t(`documents.source.${source}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {documentQuery.isPending ? (
              <div className="mt-4 space-y-3" aria-label={t("documents.loading")}>
                {[1, 2, 3].map((row) => (
                  <Skeleton key={row} className="h-14 w-full" />
                ))}
              </div>
            ) : documentQuery.isError ? (
              <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/5 p-5 text-sm">
                <p>{t("documents.error.load")}</p>
                <Button className="mt-3" variant="outline" onClick={() => documentQuery.refetch()}>
                  {t("calendar.retry")}
                </Button>
              </div>
            ) : (
              <div className="mt-4 overflow-hidden rounded-lg border border-border bg-card">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-surface text-xs uppercase tracking-wider text-muted-foreground">
                      <th className="px-4 py-3 text-start font-medium">
                        {t("documents.col.name")}
                      </th>
                      <th className="px-4 py-3 text-start font-medium">
                        {t("documents.col.dossier")}
                      </th>
                      <th className="px-4 py-3 text-start font-medium">
                        {t("documents.col.source")}
                      </th>
                      <th className="px-4 py-3 text-start font-medium">
                        {t("documents.col.size")}
                      </th>
                      <th className="px-4 py-3 text-start font-medium">
                        {t("documents.col.date")}
                      </th>
                      <th className="px-4 py-3 text-end font-medium" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {items.length === 0 && (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-10 text-center text-sm text-muted-foreground"
                        >
                          {dossiers.length === 0
                            ? t("documents.empty.noDossiers")
                            : t("documents.empty")}
                        </td>
                      </tr>
                    )}
                    {items.map((document) => (
                      <DocumentRow
                        key={document.id}
                        document={document}
                        dossierRef={refs.get(document.dossierId) ?? "—"}
                        canDownload={canDownload}
                        canUpload={canUpload}
                        onReplace={(value) => {
                          setReplaceDocument(value);
                          setOpen(true);
                        }}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {total > DOCUMENT_PAGE_SIZE_DEFAULT && (
              <p className="mt-6 text-xs text-muted-foreground">
                {t("documents.truncated", { shown: DOCUMENT_PAGE_SIZE_DEFAULT, total })}
              </p>
            )}
          </>
        )}
      </div>

      {canUpload && (
        <DocumentUploadDialog
          open={open}
          onOpenChange={(value) => {
            setOpen(value);
            if (!value) setReplaceDocument(null);
          }}
          dossiers={dossiers}
          dossierId={replaceDocument?.dossierId}
          previousDocumentId={replaceDocument?.id}
        />
      )}
    </AppLayout>
  );
}

function DocumentRow({
  document,
  dossierRef,
  canDownload,
  canUpload,
  onReplace,
}: {
  document: DocumentSummary;
  dossierRef: string;
  canDownload: boolean;
  canUpload: boolean;
  onReplace: (document: DocumentSummary) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const transition = useMutation({
    mutationFn: () =>
      document.status === "DRAFT"
        ? reviewDocument(document.id)
        : document.status === "REVIEWED"
          ? approveDocument(document.id)
          : submitDocument(document.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["documents"] });
      toast.success(t("documents.toast.statusUpdated"));
    },
    onError: () => toast.error(t("documents.error.status")),
  });
  const nextPermission =
    document.status === "DRAFT"
      ? "document.review"
      : document.status === "REVIEWED"
        ? "document.approve"
        : "document.submit";
  const canTransition = document.status !== "SUBMITTED" && can(nextPermission);

  return (
    <tr className="hover:bg-accent/50">
      <td className="px-4 py-3">
        <div className="flex items-center gap-3">
          <FileText className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium text-foreground">{document.name}</span>
          {document.isInternal && (
            <StatusChip tone="neutral">{t("documents.internal.badge")}</StatusChip>
          )}
          <StatusChip tone={statusTone[document.status]}>
            {t(`documents.status.${document.status}`)}
          </StatusChip>
        </div>
      </td>
      <td className="px-4 py-3 font-mono text-xs text-navy">{dossierRef}</td>
      <td className="px-4 py-3">
        <StatusChip tone={sourceTone[document.source]}>
          {t(`documents.source.${document.source}`)}
        </StatusChip>
      </td>
      <td className="px-4 py-3 text-muted-foreground">{formatDocumentSize(document.sizeBytes)}</td>
      <td className="px-4 py-3 text-muted-foreground">
        {formatZonedDate(document.uploadedAt, CABINET_DEFAULT_TIME_ZONE)}
      </td>
      <td className="px-4 py-3 text-end">
        {canDownload && (
          <Button asChild variant="ghost" size="sm">
            {/* A plain link, not a fetch: the response is an attachment, so the
                browser downloads it directly and no copy passes through JS. */}
            <a href={documentContentUrl(document.id)} download={document.name}>
              <Download className="me-1 h-3.5 w-3.5" /> {t("documents.download")}
            </a>
          </Button>
        )}
        {canUpload && (
          <Button variant="ghost" size="sm" onClick={() => onReplace(document)}>
            <RefreshCw className="me-1 h-3.5 w-3.5" /> {t("documents.newVersion")}
          </Button>
        )}
        {canTransition && (
          <Button
            variant="ghost"
            size="sm"
            disabled={transition.isPending}
            onClick={() => transition.mutate()}
          >
            {t(`documents.action.${document.status}`)}
          </Button>
        )}
      </td>
    </tr>
  );
}
