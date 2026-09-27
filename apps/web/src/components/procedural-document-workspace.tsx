import {
  PROCEDURAL_DOCUMENT_REQUEST_TYPE_LABELS_AR,
  PROCEDURAL_DOCUMENT_STATUS_LABELS_AR,
  FIELD_SOURCE_LABELS_AR,
  type CollectedField,
  type ProceduralDocumentRequestType,
  type ProceduralDocumentView,
  type ValidationIssue,
} from "@defaa/contracts";
import { Link } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Download,
  Eye,
  FileText,
  Loader2,
  PenLine,
  Plus,
  Printer,
  Save,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import {
  approveProceduralDocument,
  downloadProceduralDocument,
  generateProceduralDocument,
  listProceduralDocuments,
  listProceduralTemplates,
  prepareProceduralDocument,
  updateProceduralDocument,
} from "@/lib/api/procedural-documents";
import { DOSSIER_PAGE_SIZE_DEFAULT, listDossiers, type DossierSummary } from "@/lib/api/dossiers";
import { uiLocale, useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

type ExportFormat = "pdf" | "docx";

export type ProceduralDocumentWorkspaceSource = "dossier" | "sidebar";

interface ProceduralDocumentWorkspaceProps {
  dossierId?: string;
  source?: ProceduralDocumentWorkspaceSource;
}

const REQUEST_TYPES: ProceduralDocumentRequestType[] = [
  "notification",
  "enforcement",
  "notification_and_enforcement",
];

const DEFAULT_TEMPLATE_BY_TYPE: Record<ProceduralDocumentRequestType, string> = {
  notification: "SERVICE_DECISION_REQUEST",
  enforcement: "ENFORCEMENT_TITLE_REQUEST",
  notification_and_enforcement: "SERVICE_AND_EXECUTORY_COPY_REQUEST",
};

export function ProceduralDocumentWorkspace({
  dossierId,
  source = dossierId ? "dossier" : "sidebar",
}: ProceduralDocumentWorkspaceProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const canView = can("procedural_document.view");
  const canCreate = can("procedural_document.create");
  const canUpdate = can("procedural_document.update");
  const canFinalize = can("procedural_document.finalize");
  const canExport = can("procedural_document.export");
  const [creating, setCreating] = useState(false);
  const [requestType, setRequestType] = useState<ProceduralDocumentRequestType | null>(null);
  const [templateCode, setTemplateCode] = useState<string | null>(null);
  const [selectedDossierId, setSelectedDossierId] = useState(dossierId ?? "");
  const [selectedDossier, setSelectedDossier] = useState<DossierSummary | null>(null);
  const [targetPartyIds, setTargetPartyIds] = useState<string[]>([]);
  const [dossierSearch, setDossierSearch] = useState("");
  const [decisionId, setDecisionId] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [acknowledgeWarnings, setAcknowledgeWarnings] = useState(false);
  const [previewDocumentId, setPreviewDocumentId] = useState<string | null>(null);
  const [editingDocumentId, setEditingDocumentId] = useState<string | null>(null);
  const [editedBody, setEditedBody] = useState("");
  const debouncedOverrides = useDebouncedValue(overrides, 250);
  const debouncedDossierSearch = useDebouncedValue(dossierSearch, 250);

  useEffect(() => {
    setSelectedDossierId(dossierId ?? "");
    setSelectedDossier(null);
  }, [dossierId]);

  const templatesQuery = useQuery({
    queryKey: ["procedural-document-templates"],
    queryFn: ({ signal }) => listProceduralTemplates(signal),
    enabled: canView && canCreate,
    staleTime: 60_000,
  });
  const historyQuery = useQuery({
    queryKey: ["procedural-documents", dossierId ?? "all"],
    queryFn: ({ signal }) =>
      listProceduralDocuments(
        { ...(dossierId ? { dossierId } : {}), page: 1, pageSize: 100 },
        signal,
      ),
    enabled: canView,
  });
  const dossiersQuery = useQuery({
    queryKey: ["dossiers", "procedural-request-targets", debouncedDossierSearch],
    queryFn: ({ signal }) =>
      listDossiers(
        {
          ...(debouncedDossierSearch.trim() ? { search: debouncedDossierSearch.trim() } : {}),
          page: 1,
          pageSize: DOSSIER_PAGE_SIZE_DEFAULT,
        },
        signal,
      ),
    enabled:
      source === "sidebar" &&
      creating &&
      !selectedDossierId &&
      debouncedDossierSearch.trim().length >= 2,
  });
  const preparationQuery = useQuery({
    queryKey: [
      "procedural-document-prepare",
      selectedDossierId,
      templateCode,
      decisionId,
      targetPartyIds,
      debouncedOverrides,
    ],
    queryFn: ({ signal }) =>
      prepareProceduralDocument(
        {
          dossierId: selectedDossierId,
          templateCode: templateCode!,
          ...(decisionId ? { decisionId } : {}),
          targetPartyIds,
          overrides: Object.entries(debouncedOverrides).map(([key, value]) => ({
            key,
            value,
            applyToRecord: false,
          })),
        },
        signal,
      ),
    enabled: creating && selectedDossierId.length > 0 && templateCode !== null,
    // Editing one field changes the preparation key. Keep the last complete
    // preparation on screen while the debounced server validation catches up;
    // otherwise the form briefly unmounts on every pause in typing and feels
    // like the whole page is refreshing.
    placeholderData: keepPreviousData,
  });

  const templates = useMemo(() => templatesQuery.data ?? [], [templatesQuery.data]);
  const typeTemplates = useMemo(
    () =>
      requestType === "notification_and_enforcement"
        ? templates.filter((template) => template.code === DEFAULT_TEMPLATE_BY_TYPE[requestType])
        : requestType === "notification"
          ? templates.filter(
              (template) =>
                template.code !== "SERVICE_AND_EXECUTORY_COPY_REQUEST" &&
                (template.requestType === "notification" || template.category === "SERVICE"),
            )
          : requestType === "enforcement"
            ? templates.filter((template) => template.requestType === "enforcement")
            : [],
    [requestType, templates],
  );
  const activeTemplate = templates.find((template) => template.code === templateCode) ?? null;
  const preparation = preparationQuery.data ?? null;
  const preparedEntry = preparation?.perParty[0] ?? null;
  const decisionOptions = preparation?.decisionOptions ?? [];
  const selectedDecisionId = decisionId ?? preparation?.selectedDecisionId ?? "";
  const reviewedDocumentDate =
    preparedEntry?.fields.find((field) => field.key === "documentDate")?.value ?? null;
  const generationOverrides = Object.entries(overrides);
  if (!Object.hasOwn(overrides, "documentDate") && reviewedDocumentDate) {
    // Freeze the date the lawyer actually reviewed so a request prepared just
    // before midnight cannot be generated with the following day's date.
    generationOverrides.push(["documentDate", reviewedDocumentDate]);
  }
  const issues = preparedEntry?.issues ?? [];
  const warnings = issues.filter((issue) => issue.severity === "WARNING");
  const previewBody = preparedEntry?.previewBody ?? "";
  const history = historyQuery.data?.items ?? [];
  const selectedDocument = history.find((document) => document.id === previewDocumentId) ?? null;
  const editingDocument = history.find((document) => document.id === editingDocumentId) ?? null;
  const visibleBody = creating
    ? previewBody
    : editingDocument
      ? editedBody
      : (selectedDocument?.bodyText ?? "");
  const visibleTitle = creating
    ? (preparation?.titleAr ?? activeTemplate?.titleAr ?? "")
    : (editingDocument?.titleAr ?? selectedDocument?.titleAr ?? "");
  const generationDisabled =
    !preparation?.canGenerate ||
    (warnings.length > 0 && !acknowledgeWarnings) ||
    preparingOrGenerating(templatesQuery.isPending, preparationQuery.isPending);

  const generateMutation = useMutation({
    mutationFn: () =>
      generateProceduralDocument({
        dossierId: selectedDossierId,
        templateCode: templateCode!,
        ...(selectedDecisionId ? { decisionId: selectedDecisionId } : {}),
        targetPartyIds,
        overrides: generationOverrides.map(([key, value]) => ({
          key,
          value,
          applyToRecord: false,
        })),
        acknowledgeWarnings,
      }),
    onSuccess: async (documents) => {
      setCreating(false);
      setRequestType(null);
      setTemplateCode(null);
      setDecisionId(null);
      setTargetPartyIds([]);
      setOverrides({});
      setAcknowledgeWarnings(false);
      setPreviewDocumentId(documents[0]?.id ?? null);
      await queryClient.invalidateQueries({ queryKey: ["procedural-documents"] });
      toast.success(t("proceduralDocuments.saved"));
    },
    onError: () => toast.error(t("proceduralDocuments.error.generate")),
  });

  const updateMutation = useMutation({
    mutationFn: () => updateProceduralDocument(editingDocumentId!, { bodyText: editedBody }),
    onSuccess: async (document) => {
      setEditingDocumentId(null);
      setPreviewDocumentId(document.id);
      await queryClient.invalidateQueries({ queryKey: ["procedural-documents"] });
      toast.success(t("proceduralDocuments.updated"));
    },
    onError: () => toast.error(t("proceduralDocuments.error.update")),
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => approveProceduralDocument(id),
    onSuccess: async (document) => {
      setPreviewDocumentId(document.id);
      await queryClient.invalidateQueries({ queryKey: ["procedural-documents"] });
      toast.success(t("proceduralDocuments.approved"));
    },
    onError: () => toast.error(t("proceduralDocuments.error.approve")),
  });

  useEffect(() => {
    if (templateCode) setAcknowledgeWarnings(false);
  }, [templateCode]);

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-surface px-5 py-8 text-center text-sm text-muted-foreground">
        {t("proceduralDocuments.denied")}
      </div>
    );
  }

  const startNewRequest = () => {
    setCreating(true);
    setRequestType(null);
    setTemplateCode(null);
    setDecisionId(null);
    setSelectedDossierId(dossierId ?? "");
    setTargetPartyIds([]);
    setDossierSearch("");
    setOverrides({});
    setAcknowledgeWarnings(false);
    setPreviewDocumentId(null);
    setEditingDocumentId(null);
  };

  const openEditor = (document: ProceduralDocumentView) => {
    setCreating(false);
    setRequestType(document.requestType);
    setTemplateCode(null);
    setDecisionId(null);
    setSelectedDossierId(document.dossierId);
    setTargetPartyIds([]);
    setPreviewDocumentId(document.id);
    setEditingDocumentId(document.id);
    setEditedBody(document.bodyText);
  };

  const closeEditor = () => {
    setCreating(false);
    setRequestType(null);
    setTemplateCode(null);
    setDecisionId(null);
    setTargetPartyIds([]);
    setEditingDocumentId(null);
    setOverrides({});
  };

  const exportDocument = async (document: ProceduralDocumentView, format: ExportFormat) => {
    try {
      const blob = await downloadProceduralDocument(document.id, format);
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = makeClientFilename(document, format);
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      toast.error(t("proceduralDocuments.error.export"));
    }
  };

  const printDocument = async (document: ProceduralDocumentView) => {
    // Open the tab while the click gesture is still active; waiting for the
    // authenticated download first makes browsers treat the popup as blocked.
    const printWindow = window.open("about:blank", "_blank");
    if (!printWindow) {
      toast.error(t("proceduralDocuments.error.print"));
      return;
    }
    try {
      const blob = await downloadProceduralDocument(document.id, "pdf");
      const url = URL.createObjectURL(blob);
      printWindow.location.href = url;
      printWindow.opener = null;
      let printed = false;
      const print = () => {
        if (printed) return;
        printed = true;
        printWindow.focus();
        printWindow.print();
      };
      printWindow.onload = print;
      // The fallback covers browsers that do not dispatch `load` for a blob
      // PDF in a newly opened tab.
      window.setTimeout(print, 1200);
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      printWindow.close();
      toast.error(t("proceduralDocuments.error.export"));
    }
  };

  const setField = (key: string, value: string) => {
    setOverrides((current) => ({ ...current, [key]: value }));
    setAcknowledgeWarnings(false);
  };

  const chooseRequestType = (value: ProceduralDocumentRequestType) => {
    setRequestType(value);
    setTemplateCode(DEFAULT_TEMPLATE_BY_TYPE[value]);
    setDecisionId(null);
    setTargetPartyIds([]);
    setOverrides({});
    setAcknowledgeWarnings(false);
  };

  const chooseDossier = (value: DossierSummary) => {
    setSelectedDossierId(value.id);
    setSelectedDossier(value);
    setTargetPartyIds([]);
    setDecisionId(null);
    setOverrides({});
    setAcknowledgeWarnings(false);
  };

  return (
    <section className="space-y-5" aria-labelledby="procedural-documents-heading" dir="rtl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="procedural-documents-heading" className="text-base font-semibold text-foreground">
            {t("proceduralDocuments.heading")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("proceduralDocuments.description")}
          </p>
        </div>
        {canCreate && !creating && !editingDocument && (
          <Button type="button" onClick={startNewRequest}>
            <Plus className="h-4 w-4" aria-hidden />
            {t(
              source === "sidebar" ? "proceduralDocuments.createNew" : "proceduralDocuments.create",
            )}
          </Button>
        )}
      </div>

      {creating && !requestType && (
        <div className="space-y-3 rounded-lg border border-border bg-surface p-4">
          <h3 className="text-sm font-semibold">{t("proceduralDocuments.chooseType")}</h3>
          {templatesQuery.isPending && <Skeleton className="h-10 w-full" />}
          {templatesQuery.isError && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-destructive">
              <span>{t("proceduralDocuments.error.templates")}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void templatesQuery.refetch()}
              >
                {t("proceduralDocuments.retry")}
              </Button>
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-3">
            {REQUEST_TYPES.map((value) => (
              <button
                key={value}
                type="button"
                className="rounded-lg border border-border bg-background p-4 text-start transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => chooseRequestType(value)}
              >
                <span className="block text-sm font-semibold text-foreground">
                  {PROCEDURAL_DOCUMENT_REQUEST_TYPE_LABELS_AR[value]}
                </span>
                <span className="mt-2 block text-xs leading-6 text-muted-foreground">
                  {t(
                    value === "notification_and_enforcement"
                      ? "proceduralDocuments.type.combinedDescription"
                      : `proceduralDocuments.type.${value}Description`,
                  )}
                </span>
              </button>
            ))}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={closeEditor}>
            {t("proceduralDocuments.cancel")}
          </Button>
        </div>
      )}

      {creating && requestType && source === "sidebar" && !selectedDossierId && (
        <div className="space-y-3 rounded-lg border border-border bg-surface p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold">{t("proceduralDocuments.chooseDossier")}</h3>
            <Button type="button" variant="ghost" size="sm" onClick={() => setRequestType(null)}>
              {t("proceduralDocuments.backToType")}
            </Button>
          </div>
          <Label htmlFor="procedural-dossier-search">
            {t("proceduralDocuments.dossierSearch")}
          </Label>
          <Input
            id="procedural-dossier-search"
            value={dossierSearch}
            onChange={(event) => setDossierSearch(event.target.value)}
            placeholder={t("proceduralDocuments.dossierSearchPlaceholder")}
            autoComplete="off"
          />
          {dossierSearch.trim().length < 2 ? (
            <p className="text-sm text-muted-foreground">
              {t("proceduralDocuments.dossierSearchHint")}
            </p>
          ) : dossiersQuery.isPending ? (
            <FormSkeleton />
          ) : dossiersQuery.isError ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-destructive">
              <span>{t("proceduralDocuments.dossierSearchError")}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void dossiersQuery.refetch()}
              >
                {t("proceduralDocuments.retry")}
              </Button>
            </div>
          ) : dossiersQuery.data?.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("proceduralDocuments.dossierSearchEmpty")}
            </p>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {dossiersQuery.data?.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-start hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => chooseDossier(item)}
                >
                  <span className="block text-sm font-medium">{item.title}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {item.internalReference}
                    {item.courtReference ? ` — ${item.courtReference}` : ""}
                    {item.court ? ` — ${item.court}` : ""}
                  </span>
                </button>
              ))}
            </div>
          )}
          <Button type="button" variant="outline" size="sm" onClick={closeEditor}>
            {t("proceduralDocuments.cancel")}
          </Button>
        </div>
      )}

      {(creating && requestType && selectedDossierId && templateCode) || editingDocument ? (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(330px,0.88fr)_minmax(0,1.12fr)]">
          <div className="space-y-4 rounded-lg border border-border bg-surface p-4">
            {creating ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold">{t("proceduralDocuments.form.heading")}</h3>
                  <Button type="button" variant="ghost" size="sm" onClick={closeEditor}>
                    {t("proceduralDocuments.cancel")}
                  </Button>
                </div>
                <p className="rounded-md bg-background px-3 py-2 text-sm font-medium">
                  {requestType ? PROCEDURAL_DOCUMENT_REQUEST_TYPE_LABELS_AR[requestType] : ""}
                  {selectedDossier && (
                    <span className="mt-1 block text-xs font-normal text-muted-foreground">
                      {t("proceduralDocuments.selectedDossier")}:{" "}
                      {selectedDossier.internalReference} — {selectedDossier.title}
                    </span>
                  )}
                </p>
                {typeTemplates.length > 1 && (
                  <div className="space-y-1.5">
                    <Label htmlFor="procedural-template">{t("proceduralDocuments.template")}</Label>
                    <select
                      id="procedural-template"
                      dir="rtl"
                      value={templateCode ?? ""}
                      onChange={(event) => {
                        setTemplateCode(event.target.value);
                        setDecisionId(null);
                        setTargetPartyIds([]);
                        setOverrides({});
                        setAcknowledgeWarnings(false);
                      }}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {typeTemplates.map((template) => (
                        <option key={template.code} value={template.code}>
                          {template.titleAr}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {preparationQuery.isPending && !preparedEntry && <FormSkeleton />}
                {preparationQuery.isError && (
                  <div className="flex flex-wrap items-center gap-2 text-sm text-destructive">
                    <span>{t("proceduralDocuments.error.prepare")}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void preparationQuery.refetch()}
                    >
                      {t("proceduralDocuments.retry")}
                    </Button>
                  </div>
                )}
                {preparedEntry && (
                  <>
                    {activeTemplate?.requiresTargetParty !== false && (
                      <div className="space-y-1.5">
                        <Label htmlFor="procedural-target-party">
                          {t("proceduralDocuments.field.targetParty")}
                          <span
                            className="ms-1 text-destructive"
                            aria-label={t("proceduralDocuments.required")}
                          >
                            *
                          </span>
                        </Label>
                        <select
                          id="procedural-target-party"
                          dir="rtl"
                          multiple
                          value={targetPartyIds}
                          onChange={(event) =>
                            setTargetPartyIds(
                              Array.from(event.target.selectedOptions, (option) => option.value),
                            )
                          }
                          className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {(preparation?.partyOptions ?? [])
                            .filter((party) => !party.isFirmClient)
                            .map((party) => (
                              <option key={party.id} value={party.id}>
                                {party.displayName} — {party.roleAr}
                              </option>
                            ))}
                        </select>
                        <p className="text-[11px] text-muted-foreground">
                          {t("proceduralDocuments.targetPartyHint")}
                        </p>
                      </div>
                    )}
                    {decisionOptions.length > 0 && (
                      <div className="space-y-1.5">
                        <Label htmlFor="procedural-decision">
                          {t("proceduralDocuments.field.decision")}
                          {decisionOptions.length > 1 && (
                            <span
                              className="ms-1 text-destructive"
                              aria-label={t("proceduralDocuments.required")}
                            >
                              *
                            </span>
                          )}
                        </Label>
                        <select
                          id="procedural-decision"
                          dir="rtl"
                          value={selectedDecisionId}
                          onChange={(event) => {
                            setDecisionId(event.target.value || null);
                            setAcknowledgeWarnings(false);
                          }}
                          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {decisionOptions.length > 1 && (
                            <option value="">{t("proceduralDocuments.chooseDecision")}</option>
                          )}
                          {decisionOptions.map((decision) => (
                            <option key={decision.id} value={decision.id}>
                              {decision.typeAr}
                              {decision.number ? ` — ${decision.number}` : ""}
                              {decision.decisionDate
                                ? ` (${formatDecisionDate(decision.decisionDate)})`
                                : ""}
                              {decision.sourceDocumentName
                                ? ` — ${decision.sourceDocumentName}`
                                : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="grid gap-3 sm:grid-cols-2">
                      {preparedEntry.fields.map((field) => (
                        <CopyRequestField
                          key={field.key}
                          field={field}
                          value={overrides[field.key] ?? field.value ?? ""}
                          issue={issues.find((issue) => issue.field === field.key)}
                          onChange={(value) => setField(field.key, value)}
                          t={t}
                        />
                      ))}
                    </div>
                    {issues
                      .filter((issue) => issue.field === null)
                      .map((issue) => (
                        <p key={issue.code} className="text-sm text-destructive">
                          {issue.messageAr}
                        </p>
                      ))}
                    {warnings.length > 0 && (
                      <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
                        <input
                          type="checkbox"
                          className="mt-1 accent-amber-700"
                          checked={acknowledgeWarnings}
                          onChange={(event) => setAcknowledgeWarnings(event.target.checked)}
                        />
                        <span>{t("proceduralDocuments.confirmWarnings")}</span>
                      </label>
                    )}
                    <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                      <Button
                        type="button"
                        disabled={generationDisabled || generateMutation.isPending}
                        onClick={() => generateMutation.mutate()}
                      >
                        {generateMutation.isPending ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        ) : (
                          <Save className="h-4 w-4" aria-hidden />
                        )}
                        {generateMutation.isPending
                          ? t("proceduralDocuments.saving")
                          : t("proceduralDocuments.saveDraft")}
                      </Button>
                    </div>
                  </>
                )}
              </>
            ) : editingDocument ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold">{t("proceduralDocuments.editDraft")}</h3>
                  <Button type="button" variant="ghost" size="sm" onClick={closeEditor}>
                    {t("proceduralDocuments.cancel")}
                  </Button>
                </div>
                <Label htmlFor="procedural-document-body">
                  {t("proceduralDocuments.documentText")}
                </Label>
                <Textarea
                  id="procedural-document-body"
                  dir="rtl"
                  value={editedBody}
                  onChange={(event) => setEditedBody(event.target.value)}
                  className="min-h-[420px] font-serif leading-8"
                />
                <Button
                  type="button"
                  disabled={updateMutation.isPending || editedBody.trim().length === 0}
                  onClick={() => updateMutation.mutate()}
                >
                  {updateMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  {t("proceduralDocuments.saveChanges")}
                </Button>
              </>
            ) : null}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">{t("proceduralDocuments.preview")}</h3>
              {(creating || selectedDocument?.status === "DRAFT") && (
                <span className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                  {t("proceduralDocuments.draftPreview")}
                </span>
              )}
            </div>
            {creating && preparationQuery.isPending && !previewBody ? (
              <div className="rounded-md bg-muted p-4">
                <Skeleton className="h-[700px] w-full" />
              </div>
            ) : visibleBody ? (
              <A4Preview
                title={visibleTitle}
                body={visibleBody}
                draft={creating || selectedDocument?.status === "DRAFT"}
                draftFooter={t("proceduralDocuments.draftFooter")}
                pageFooter={t("proceduralDocuments.pageFooter", { current: 1, total: 1 })}
              />
            ) : (
              <div className="flex min-h-64 items-center justify-center rounded-lg border border-dashed border-border bg-surface p-5 text-center text-sm text-muted-foreground">
                {t("proceduralDocuments.previewMissing")}
              </div>
            )}
          </div>
        </div>
      ) : selectedDocument ? (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(330px,0.88fr)_minmax(0,1.12fr)]">
          <div className="rounded-lg border border-border bg-surface p-4">
            <h3 className="text-sm font-semibold">{t("proceduralDocuments.actions")}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{selectedDocument.titleAr}</p>
            <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <DetailItem
                label={t("proceduralDocuments.typeColumn")}
                value={PROCEDURAL_DOCUMENT_REQUEST_TYPE_LABELS_AR[selectedDocument.requestType]}
              />
              <div>
                <span className="block text-xs text-muted-foreground">
                  {t("proceduralDocuments.fileColumn")}
                </span>
                <Link
                  className="mt-1 block font-medium text-primary hover:underline"
                  to="/dossiers/$id"
                  params={{ id: selectedDocument.dossierId }}
                >
                  {selectedDocument.dossier.internalReference} — {selectedDocument.dossier.title}
                </Link>
              </div>
              <DetailItem
                label={t("proceduralDocuments.clientColumn")}
                value={selectedDocument.clientName ?? t("proceduralDocuments.notAvailable")}
              />
              <DetailItem
                label={t("proceduralDocuments.partyColumn")}
                value={selectedDocument.targetPartyName ?? t("proceduralDocuments.notApplicable")}
              />
              <DetailItem
                label={t("proceduralDocuments.statusColumn")}
                value={PROCEDURAL_DOCUMENT_STATUS_LABELS_AR[selectedDocument.status]}
              />
              <DetailItem
                label={t("proceduralDocuments.createdAt")}
                value={formatCreatedAt(selectedDocument.createdAt)}
              />
              {(selectedDocument.decisionNumber || selectedDocument.decisionDate) && (
                <DetailItem
                  label={t("proceduralDocuments.decisionColumn")}
                  value={`${selectedDocument.decisionNumber ?? "—"}${selectedDocument.decisionDate ? ` — ${formatDecisionDate(selectedDocument.decisionDate)}` : ""}`}
                />
              )}
              <DetailItem
                label={t("proceduralDocuments.createdBy")}
                value={selectedDocument.createdByName ?? t("proceduralDocuments.unknownAuthor")}
              />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {canUpdate && selectedDocument.status === "DRAFT" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openEditor(selectedDocument)}
                >
                  <PenLine aria-hidden />
                  {t("proceduralDocuments.edit")}
                </Button>
              )}
              {canFinalize && selectedDocument.status === "DRAFT" && (
                <Button
                  type="button"
                  size="sm"
                  disabled={approveMutation.isPending}
                  onClick={() => approveMutation.mutate(selectedDocument.id)}
                >
                  {approveMutation.isPending ? <Loader2 className="animate-spin" /> : <Check />}
                  {t("proceduralDocuments.approve")}
                </Button>
              )}
              {canExport && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void exportDocument(selectedDocument, "pdf")}
                  >
                    <Download aria-hidden />
                    {t("proceduralDocuments.downloadPdf")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void exportDocument(selectedDocument, "docx")}
                  >
                    <Download aria-hidden />
                    {t("proceduralDocuments.downloadWord")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void printDocument(selectedDocument)}
                  >
                    <Printer aria-hidden />
                    {t("proceduralDocuments.print")}
                  </Button>
                </>
              )}
            </div>
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">{t("proceduralDocuments.preview")}</h3>
            <A4Preview
              title={selectedDocument.titleAr}
              body={selectedDocument.bodyText}
              draft={selectedDocument.status === "DRAFT"}
              draftFooter={t("proceduralDocuments.draftFooter")}
              pageFooter={t("proceduralDocuments.pageFooter", { current: 1, total: 1 })}
            />
          </div>
        </div>
      ) : null}

      <div className="rounded-lg border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <FileText className="h-4 w-4 text-muted-foreground" aria-hidden />
          <h3 className="text-sm font-semibold">{t("proceduralDocuments.history")}</h3>
          <span className="me-auto text-xs text-muted-foreground">
            {t("proceduralDocuments.historyCount", { count: historyQuery.data?.total ?? 0 })}
          </span>
        </div>
        <ul className="divide-y divide-border">
          {historyQuery.isPending && (
            <li className="space-y-2 p-4">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </li>
          )}
          {historyQuery.isError && (
            <li className="flex flex-wrap items-center gap-2 p-4 text-sm text-destructive">
              <span>{t("proceduralDocuments.error.history")}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void historyQuery.refetch()}
              >
                {t("proceduralDocuments.retry")}
              </Button>
            </li>
          )}
          {historyQuery.isSuccess && history.length === 0 && (
            <li className="p-6 text-center text-sm text-muted-foreground">
              {t("proceduralDocuments.historyEmpty")}
            </li>
          )}
          {history.map((document) => (
            <li key={document.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-medium">{document.titleAr}</p>
                  <span className="rounded-full bg-navy/10 px-2 py-0.5 text-[11px] font-medium text-navy">
                    {PROCEDURAL_DOCUMENT_REQUEST_TYPE_LABELS_AR[document.requestType]}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {document.dossier.internalReference} · {document.clientName ?? "—"} ·{" "}
                  {document.targetPartyName ?? "—"} · {formatCreatedAt(document.createdAt)} ·{" "}
                  {document.createdByName ?? t("proceduralDocuments.unknownAuthor")} ·{" "}
                  {PROCEDURAL_DOCUMENT_STATUS_LABELS_AR[document.status]} ·{" "}
                  {t("proceduralDocuments.version", { version: document.templateVersion })}
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  title={t("proceduralDocuments.preview")}
                  aria-label={t("proceduralDocuments.preview")}
                  onClick={() => {
                    setCreating(false);
                    setEditingDocumentId(null);
                    setPreviewDocumentId(document.id);
                  }}
                >
                  <Eye aria-hidden />
                </Button>
                {canUpdate && document.status === "DRAFT" && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    title={t("proceduralDocuments.edit")}
                    aria-label={t("proceduralDocuments.edit")}
                    onClick={() => openEditor(document)}
                  >
                    <PenLine aria-hidden />
                  </Button>
                )}
                {canExport && (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      title={t("proceduralDocuments.downloadPdf")}
                      aria-label={t("proceduralDocuments.downloadPdf")}
                      onClick={() => void exportDocument(document, "pdf")}
                    >
                      <Download aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      title={t("proceduralDocuments.downloadWord")}
                      aria-label={t("proceduralDocuments.downloadWord")}
                      onClick={() => void exportDocument(document, "docx")}
                    >
                      <FileText aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      title={t("proceduralDocuments.print")}
                      aria-label={t("proceduralDocuments.print")}
                      onClick={() => void printDocument(document)}
                    >
                      <Printer aria-hidden />
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function CopyRequestField({
  field,
  value,
  issue,
  onChange,
  t,
}: {
  field: CollectedField;
  value: string;
  issue?: ValidationIssue;
  onChange: (value: string) => void;
  t: ReturnType<typeof useI18n>["t"];
}) {
  const translatedFieldLabel = t(`proceduralDocuments.field.${field.key}`);
  const fieldLabel = translatedFieldLabel.startsWith("proceduralDocuments.field.")
    ? field.labelAr
    : translatedFieldLabel;
  const isBlocking = issue?.severity === "BLOCKING";
  const isWarning = issue?.severity === "WARNING";
  return (
    <div className="space-y-1.5">
      <Label htmlFor={`procedural-${field.key}`}>
        {fieldLabel}
        {field.requirement === "REQUIRED" && (
          <span className="ms-1 text-destructive" aria-label={t("proceduralDocuments.required")}>
            *
          </span>
        )}
      </Label>
      <Input
        id={`procedural-${field.key}`}
        dir="auto"
        value={value}
        aria-required={field.requirement === "REQUIRED"}
        aria-invalid={isBlocking}
        readOnly={!field.editable}
        placeholder={
          field.key === "documentDate" ? t("proceduralDocuments.datePlaceholder") : undefined
        }
        onChange={(event) => onChange(event.target.value)}
        className={
          isBlocking
            ? "border-destructive focus-visible:ring-destructive"
            : isWarning
              ? "border-amber-500 focus-visible:ring-amber-500"
              : undefined
        }
      />
      <p className="text-[11px] text-muted-foreground">
        {field.overridden
          ? t("proceduralDocuments.source.manual")
          : FIELD_SOURCE_LABELS_AR[field.source]}
      </p>
      {issue && (
        <p
          className={`text-xs leading-5 ${
            isBlocking ? "text-destructive" : isWarning ? "text-amber-700" : "text-muted-foreground"
          }`}
        >
          {issue.messageAr}
        </p>
      )}
    </div>
  );
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="block text-xs text-muted-foreground">{label}</span>
      <span className="mt-1 block font-medium text-foreground">{value}</span>
    </div>
  );
}

function A4Preview({
  title,
  body,
  draft,
  draftFooter,
  pageFooter,
}: {
  title: string;
  body: string;
  draft: boolean;
  draftFooter: string;
  pageFooter: string;
}) {
  return (
    <div className="overflow-auto rounded-lg bg-muted/60 p-3 sm:p-5">
      <article
        dir="rtl"
        lang="ar"
        className="relative mx-auto box-border min-h-[297mm] w-full max-w-[210mm] bg-white px-[20mm] pb-[22mm] pt-[20mm] text-black shadow-sm before:pointer-events-none before:absolute before:inset-[8.5mm] before:border before:border-double before:border-black before:content-['']"
        style={{ fontFamily: '"Times New Roman", "Noto Naskh Arabic", serif' }}
      >
        <h4 className="mb-4 text-center text-[16pt] font-bold leading-relaxed">{title}</h4>
        {body.split(/\n{2,}/u).map((block, index, blocks) => (
          <p
            key={`${index}-${block.slice(0, 20)}`}
            className={`whitespace-pre-wrap text-[14pt] leading-[1.6] ${previewAlignment(block)}`}
            style={{
              marginBottom: index === blocks.length - 1 ? 0 : "0.7em",
              unicodeBidi: "plaintext",
            }}
          >
            {block.split("\n").map((line, lineIndex) => (
              <span
                key={`${lineIndex}-${line.slice(0, 12)}`}
                className={line.startsWith("الموضوع:") ? "font-bold text-[16pt]" : undefined}
              >
                {renderBidiLine(line)}
                {lineIndex < block.split("\n").length - 1 && <br />}
              </span>
            ))}
          </p>
        ))}
        {draft && (
          <p className="absolute inset-x-[20mm] bottom-[12mm] border-t border-black/40 pt-1 text-right text-[8pt]">
            {draftFooter}
          </p>
        )}
        <p className="absolute inset-x-0 bottom-[8mm] text-center text-[8pt] text-black">
          {pageFooter}
        </p>
      </article>
    </div>
  );
}

function previewAlignment(block: string): string {
  if (
    block.startsWith("إلى جناب السيد:") ||
    block.startsWith("رئيس مصلحة كتابة الضبط") ||
    block.startsWith("لدى ") ||
    block.startsWith("سلام تام بوجود مولانا الإمام.") ||
    block.startsWith("إمضاء:")
  ) {
    return "text-center";
  }
  if (block.startsWith("يشرفني أن ألتمس")) return "text-right";
  return "text-right";
}

function renderBidiLine(line: string) {
  const parts = line.split(/(\d+(?:[./-]\d+)+|[A-Za-z][A-Za-z0-9._/-]*\d[A-Za-z0-9._/-]*)/gu);
  return parts.map((part, index) =>
    /^\d+(?:[./-]\d+)+$/u.test(part) || /[A-Za-z]/u.test(part) ? (
      <bdi key={`${index}-${part}`} dir="ltr">
        {part}
      </bdi>
    ) : (
      part
    ),
  );
}

function formatCreatedAt(value: string): string {
  return new Intl.DateTimeFormat(uiLocale, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );
}

function formatDecisionDate(value: string): string {
  return new Intl.DateTimeFormat(uiLocale, { dateStyle: "short" }).format(new Date(value));
}

function makeClientFilename(document: ProceduralDocumentView, format: ExportFormat): string {
  const title = document.titleAr
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N} _-]/gu, " ")
    .trim()
    .replace(/[ _]+/gu, "-");
  const reference =
    document.fields.find((field) => field.key === "dossierCourtReference")?.value ??
    document.fields.find((field) => field.key === "dossierInternalReference")?.value;
  const safeReference = reference?.replace(/[^\p{L}\p{N}-]/gu, "-").replace(/-+/gu, "-");
  return `${title || "وثيقة-إجرائية"}${safeReference ? `-${safeReference}` : `-${document.id.slice(0, 8)}`}.${format}`;
}

function FormSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-[66px]" />
      ))}
    </div>
  );
}

function preparingOrGenerating(isTemplatesPending: boolean, isPreparing: boolean): boolean {
  return isTemplatesPending || isPreparing;
}
