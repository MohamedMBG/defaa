import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppLayout } from "@/components/app-layout";
import { CasePartiesPanel } from "@/components/case-parties-panel";
import { DossierClientPanel } from "@/components/dossier-client-panel";
import { DossierArchiveAction } from "@/components/dossier-archive-action";
import { DeadlinesPanel } from "@/components/deadlines-panel";
import { HearingDialog } from "@/components/hearing-dialog";
import { TaskDialog } from "@/components/task-dialog";
import { TaskRowActions } from "@/components/task-row-actions";
import { RecordOutcomeDialog } from "@/components/record-outcome-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusChip } from "@/components/status-chip";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useI18n, uiLocale } from "@/lib/i18n";
import { can } from "@/lib/session";
import { getDossier, updateDossier, type DossierSummary } from "@/lib/api/dossiers";
import { addDossierNote, listDossierActivity } from "@/lib/api/activity";
import {
  HEARING_PAGE_SIZE_DEFAULT,
  listDossierHearings,
  type HearingSummary,
} from "@/lib/api/hearings";
import { completeTask, listDossierTasks, TASK_PAGE_SIZE_DEFAULT } from "@/lib/api/tasks";
import { ApiError } from "@/lib/api/errors";
import { formatZonedTime } from "@/lib/calendar-week";
import {
  hearingPurposeText,
  hearingStatusKey,
  hearingStatusTone,
  isSettledHearing,
} from "@/lib/hearing-labels";
import {
  dossierCategoryKey,
  dossierStageKey,
  dossierStatusKey,
  dossierStatusTone,
} from "@/lib/dossier-labels";
import { DOCUMENT_PAGE_SIZE_DEFAULT, documentContentUrl, listDocuments } from "@/lib/api/documents";
import {
  DOCUMENT_SOURCES,
  DocumentUploadDialog,
  formatDocumentSize,
} from "@/components/document-upload-dialog";
import { taskUrgency, type DocumentSource } from "@defaa/contracts";
import { Checkbox } from "@/components/ui/checkbox";
import { InvoicesTab } from "@/components/invoices-tab";
import { DossierAccessRulesPanel } from "@/components/dossier-access-rules-panel";
import { ProceduralDocumentWorkspace } from "@/components/procedural-document-workspace";
import { useState } from "react";
import {
  AlertTriangle,
  Lock,
  Landmark,
  Layers,
  CalendarClock,
  CalendarPlus,
  CheckSquare,
  FileUp,
  Send,
  Gavel,
  ChevronLeft,
  FileText,
  Users,
  PenLine,
  Download,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/dossiers/$id")({
  head: ({ params }) => ({
    meta: [
      { title: `الملف ${params.id} — دفاع` },
      {
        name: "description",
        content: `نظرة عامة على الملف ${params.id}: الجلسات والآجال والوثائق والمهام.`,
      },
      { property: "og:title", content: `الملف ${params.id} — دفاع` },
      { property: "og:description", content: "فهم الملف في دقيقة واحدة." },
    ],
  }),
  component: DossierPage,
});

function formatLong(date: Date) {
  return date.toLocaleDateString(uiLocale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function DossierPage() {
  const { id } = Route.useParams();
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canView = can("dossier.view");
  const canViewTasks = can("task.view");
  const canManageTasks = can("task.manage");
  const canCompleteTasks = can("task.complete");
  const canViewHearings = can("hearing.view");
  const canViewDeadlines = can("deadline.view");
  const canManageHearings = can("hearing.manage");
  const canViewDocuments = can("document.view");
  const canUploadDocuments = can("document.upload");
  const canDownloadDocuments = can("document.download");
  const canViewInvoices = can("invoice.view");
  const canManageDossierAccess = can("dossier.manage_access");

  /** Source filter for the documents tab, read by the query below. */
  const [docSourceFilter, setDocSourceFilter] = useState<DocumentSource | "all">("all");
  const [docUploadOpen, setDocUploadOpen] = useState(false);
  const canRecordResult = can("hearing.record_result");

  const query = useQuery({
    queryKey: ["dossiers", "detail", id] as const,
    queryFn: ({ signal }) => getDossier(id, signal),
    enabled: canView,
  });
  const d = query.data;
  const activityQuery = useQuery({
    queryKey: ["dossier-activity", id] as const,
    queryFn: () => listDossierActivity(id),
    enabled: canView,
  });

  const taskQuery = useQuery({
    queryKey: ["tasks", "dossier", id] as const,
    queryFn: ({ signal }) =>
      listDossierTasks(
        id,
        { status: "PENDING", page: 1, pageSize: TASK_PAGE_SIZE_DEFAULT },
        signal,
      ),
    enabled: canView && canViewTasks,
  });

  const documentQuery = useQuery({
    queryKey: ["documents", "dossier", id, docSourceFilter] as const,
    queryFn: ({ signal }) =>
      listDocuments(
        {
          dossierId: id,
          ...(docSourceFilter === "all" ? {} : { source: docSourceFilter }),
          page: 1,
          pageSize: DOCUMENT_PAGE_SIZE_DEFAULT,
        },
        signal,
      ),
    enabled: canView && canViewDocuments,
  });

  const hearingQuery = useQuery({
    queryKey: ["hearings", "dossier", id] as const,
    queryFn: ({ signal }) =>
      listDossierHearings(id, { page: 1, pageSize: HEARING_PAGE_SIZE_DEFAULT }, signal),
    enabled: canView && canViewHearings,
  });

  const hearings = hearingQuery.data?.items ?? [];
  /**
   * The sitting the file is waiting for: the earliest one still `SCHEDULED`.
   * It drives الجلسة القادمة in the header and is the default target of the
   * post-hearing workflow, so the lawyer does not pick from a list to record
   * what just happened.
   */
  const nextHearing = hearings.find((hearing) => !isSettledHearing(hearing.status)) ?? null;

  const completeTaskMutation = useMutation({
    mutationFn: (taskId: string) => completeTask(taskId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      toast.success(t("tasks.complete.success"));
    },
    onError: () => toast.error(t("dashboard.error.tasks")),
  });

  const [taskOpen, setTaskOpen] = useState(false);
  const [tab, setTab] = useState("overview");
  /** The hearing dialog doubles as create and edit; the hearing decides which. */
  const [hearingDialog, setHearingDialog] = useState<{
    open: boolean;
    hearing: HearingSummary | undefined;
  }>({ open: false, hearing: undefined });
  const [outcomeHearing, setOutcomeHearing] = useState<HearingSummary | null>(null);
  const canUpdate = can("dossier.update");

  const timeline = activityQuery.data ?? [];
  const next = {
    action: d?.nextActionText ?? null,
    date: d?.nextActionAt ? d.nextActionAt.toISOString().slice(0, 10) : null,
  };
  const [nextEditing, setNextEditing] = useState(false);
  const [nextDraft, setNextDraft] = useState({ action: "", date: "" });
  const [noteDraft, setNoteDraft] = useState("");
  const nextMutation = useMutation({
    mutationFn: (draft: { action: string | null; date: string | null }) =>
      updateDossier(id, {
        nextActionText: draft.action,
        nextActionAt: draft.date ? new Date(`${draft.date}T00:00:00.000Z`) : null,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["dossiers", "detail", id] });
      setNextEditing(false);
      toast.success(t("dossier.nextAction.saved"));
    },
    onError: () => toast.error(t("dossiers.error.load")),
  });
  const noteMutation = useMutation({
    mutationFn: (text: string) => addDossierNote(id, text),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["dossier-activity", id] });
      setNoteDraft("");
      toast.success(t("dossier.timeline.noteSaved"));
    },
    onError: () => toast.error(t("dossiers.error.load")),
  });

  if (!canView) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <AlertTriangle className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">{t("api.error.authorizationDenied")}</p>
        </div>
      </AppLayout>
    );
  }

  if (query.isPending) {
    return (
      <AppLayout>
        <div className="app-page space-y-4">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </AppLayout>
    );
  }

  if (query.isError) {
    const notFound = query.error instanceof ApiError && query.error.code === "RESOURCE_NOT_FOUND";
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <p className="text-sm text-muted-foreground">
            {notFound ? t("dossier.notFound") : t("dossiers.error.load")}
          </p>
          {notFound ? (
            <Link
              to="/dossiers"
              className="mt-4 inline-block text-sm font-medium text-teal underline-offset-4 hover:underline"
            >
              {t("dossier.back")}
            </Link>
          ) : (
            <Button variant="outline" size="sm" className="mt-4" onClick={() => query.refetch()}>
              {t("dossiers.retry")}
            </Button>
          )}
        </div>
      </AppLayout>
    );
  }

  if (!d) return null;

  return (
    <AppLayout>
      <div className="app-page">
        <Link
          to="/dossiers"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4 rtl-flip" /> {t("dossier.back")}
        </Link>

        {/* Identity header — understand the dossier in one minute. */}
        <div className="mt-4 rounded-lg border border-border bg-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {d.internalReference}
                </span>
                {d.isRestricted && (
                  <StatusChip tone="warning" icon={<Lock className="h-3 w-3" />}>
                    {t("dossier.restricted")}
                  </StatusChip>
                )}
                <StatusChip tone="navy">{t(dossierCategoryKey(d.category))}</StatusChip>
                <StatusChip tone="navy">{t(dossierStageKey(d.stage))}</StatusChip>
                <StatusChip tone={dossierStatusTone(d.status)}>
                  {t(dossierStatusKey(d.status))}
                </StatusChip>
              </div>
              <h1 className="mt-3 text-display text-3xl text-foreground md:text-4xl">{d.title}</h1>
              {d.courtReference && (
                <p className="mt-1 text-sm text-muted-foreground" dir="ltr">
                  {d.courtReference}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canRecordResult && nextHearing && (
                <Button
                  size="lg"
                  className="bg-teal text-teal-foreground hover:bg-teal/90"
                  onClick={() => setOutcomeHearing(nextHearing)}
                >
                  {t("dossier.recordOutcome")}
                </Button>
              )}
              <DossierArchiveAction
                dossier={d}
                variant="button"
                onArchived={() => void navigate({ to: "/dossiers" })}
              />
            </div>
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-border pt-6 md:grid-cols-3">
            <MetaItem
              icon={<Landmark className="h-4 w-4" />}
              label={t("dossier.court")}
              value={d.court ?? t("dossiers.noNextAction")}
            />
            <MetaItem
              icon={<Layers className="h-4 w-4" />}
              label={t("dossier.stage")}
              value={t(dossierStageKey(d.stage))}
            />
            <MetaItem
              icon={<CalendarClock className="h-4 w-4" />}
              label={t("dossier.nextHearing")}
              value={
                nextHearing
                  ? `${formatLong(nextHearing.scheduledAt)} — ${formatZonedTime(nextHearing.scheduledAt)}`
                  : t("dossiers.noNextAction")
              }
            />
          </dl>

          <div className="mt-6 border-t border-border pt-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t("dossier.quickActions")}
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {canManageHearings && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setHearingDialog({ open: true, hearing: undefined })}
                >
                  <CalendarPlus className="me-1.5 h-4 w-4" /> {t("new.hearing")}
                </Button>
              )}
              {can("task.manage") && (
                <Button variant="outline" size="sm" onClick={() => setTaskOpen(true)}>
                  <CheckSquare className="me-1.5 h-4 w-4" /> {t("new.task")}
                </Button>
              )}
              {can("document.upload") && (
                <Button variant="outline" size="sm" onClick={() => setDocUploadOpen(true)}>
                  <FileUp className="me-1.5 h-4 w-4" /> {t("new.document")}
                </Button>
              )}
              {can("party.manage") && (
                <Button variant="outline" size="sm" onClick={() => setTab("parties")}>
                  <Users className="me-1.5 h-4 w-4" /> {t("caseParties.add")}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                disabled
                title={t("dossier.action.soon")}
                aria-disabled="true"
              >
                <Send className="me-1.5 h-4 w-4" /> {t("dossier.action.notification")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled
                title={t("dossier.action.soon")}
                aria-disabled="true"
              >
                <Gavel className="me-1.5 h-4 w-4" /> {t("dossier.action.enforcement")}
              </Button>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <Tabs value={tab} onValueChange={setTab} className="mt-6">
          <TabsList className="h-auto bg-transparent p-0 border-b border-border rounded-none w-full justify-start gap-6 overflow-x-auto">
            {[
              ["overview", t("dossier.tab.overview")],
              ["timeline", t("dossier.tab.timeline")],
              ["documents", t("dossier.tab.documents")],
              ["hearings", t("dossier.tab.hearings")],
              ...(canViewDeadlines ? [["deadlines", t("dossier.tab.deadlines")]] : []),
              ...(canViewTasks ? [["tasks", t("dossier.tab.tasks")]] : []),
              ...(canViewInvoices ? [["invoices", t("dossier.tab.finance")]] : []),
              ["parties", t("dossier.tab.parties")],
              ...(canManageDossierAccess ? [["access", t("dossier.tab.access")]] : []),
            ].map(([v, label]) => (
              <TabsTrigger
                key={v}
                value={v}
                className="rounded-none border-b-2 border-transparent bg-transparent px-0 pb-3 pt-2 text-sm font-medium text-muted-foreground shadow-none data-[state=active]:border-gold data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
              >
                {label}
              </TabsTrigger>
            ))}
          </TabsList>

          {/* Overview */}
          <TabsContent value="overview" className="mt-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="space-y-6 lg:col-span-2">
                <Panel title={t("dossier.overview.lastEvent")}>
                  {activityQuery.isPending ? (
                    <p className="text-sm text-muted-foreground">{t("dossier.timeline.loading")}</p>
                  ) : activityQuery.isError ? (
                    <p className="text-sm text-destructive">{t("dossier.timeline.error")}</p>
                  ) : timeline.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("dossier.timeline.empty")}</p>
                  ) : (
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 h-2 w-2 rounded-full bg-gold" />
                      <div>
                        <div className="text-sm font-medium text-foreground">
                          {timeline[0]!.kind === "HEARING"
                            ? t("dossier.timeline.hearing")
                            : timeline[0]!.kind === "DEADLINE"
                              ? t("dossier.timeline.deadline")
                              : timeline[0]!.kind === "TASK"
                                ? t("dossier.timeline.task")
                                : timeline[0]!.kind === "DOCUMENT"
                                  ? t("dossier.timeline.document")
                                  : timeline[0]!.kind === "DOSSIER"
                                    ? t("dossier.timeline.opened")
                                    : timeline[0]!.text}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {formatLong(timeline[0]!.occurredAt)}
                        </div>
                      </div>
                    </div>
                  )}
                </Panel>

                <Panel title={t("dossier.nextAction")}>
                  {nextEditing ? (
                    <div className="space-y-2">
                      <div>
                        <label htmlFor="next-action-input" className="sr-only">
                          {t("dossier.nextAction.edit")}
                        </label>
                        <Input
                          id="next-action-input"
                          value={nextDraft.action}
                          onChange={(e) => setNextDraft((p) => ({ ...p, action: e.target.value }))}
                          placeholder={t("dossier.timeline.notePlaceholder")}
                        />
                      </div>
                      <div>
                        <label htmlFor="next-action-date" className="sr-only">
                          {t("dossier.nextAction.edit")}
                        </label>
                        <Input
                          id="next-action-date"
                          type="date"
                          value={nextDraft.date}
                          onChange={(e) => setNextDraft((p) => ({ ...p, date: e.target.value }))}
                        />
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => {
                            nextMutation.mutate({
                              action: nextDraft.action.trim() || null,
                              date: nextDraft.date || null,
                            });
                          }}
                        >
                          {t("dossier.nextAction.save")}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setNextEditing(false)}>
                          {t("dossier.nextAction.cancel")}
                        </Button>
                      </div>
                    </div>
                  ) : next.action ? (
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-sm font-medium text-foreground">{next.action}</div>
                        {next.date && (
                          <div className="text-xs text-muted-foreground">{next.date}</div>
                        )}
                      </div>
                      {canUpdate && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            setNextDraft({ action: next.action ?? "", date: next.date ?? "" });
                            setNextEditing(true);
                          }}
                          aria-label={t("dossier.nextAction.edit")}
                        >
                          <PenLine className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between">
                      <p className="text-sm text-muted-foreground">{t("dossiers.noNextAction")}</p>
                      {canUpdate && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            setNextDraft({ action: "", date: "" });
                            setNextEditing(true);
                          }}
                          aria-label={t("dossier.nextAction.edit")}
                        >
                          <PenLine className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  )}
                </Panel>

                <Panel title={t("dossier.overview.timeline")}>
                  {timeline.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("dossier.timeline.empty")}</p>
                  ) : (
                    <ol className="space-y-4">
                      {timeline.slice(0, 5).map((e, i) => (
                        <li key={e.id} className="flex gap-3">
                          <div className="flex flex-col items-center">
                            <div
                              className={
                                "h-2 w-2 rounded-full " + (i === 0 ? "bg-gold" : "bg-border-strong")
                              }
                            />
                            {i < Math.min(timeline.length, 5) - 1 && (
                              <div className="mt-1 w-px flex-1 bg-border" />
                            )}
                          </div>
                          <div className="pb-2">
                            <div className="text-sm text-foreground">
                              {e.kind === "HEARING"
                                ? t("dossier.timeline.hearing")
                                : e.kind === "DEADLINE"
                                  ? e.text
                                  : e.kind === "TASK"
                                    ? e.text
                                    : e.kind === "DOCUMENT"
                                      ? e.text
                                      : e.kind === "DOSSIER"
                                        ? t("dossier.timeline.opened")
                                        : e.text}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {formatLong(e.occurredAt)}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </Panel>
              </div>

              <div className="space-y-6">
                {/* من نمثل؟ — answered on the first screen of the file, not
                    only inside the parties tab. */}
                <DossierClientPanel dossierId={d.id} />
                <Panel title={t("dossier.responsible")}>
                  <p className="text-sm text-muted-foreground">{t("dossier.responsible.empty")}</p>
                </Panel>
              </div>
            </div>
          </TabsContent>

          {canManageDossierAccess && (
            <TabsContent value="access" className="mt-6">
              <DossierAccessRulesPanel dossierId={d.id} />
            </TabsContent>
          )}

          <TabsContent value="timeline" className="mt-6">
            <Panel>
              {canUpdate && (
                <div className="flex gap-3">
                  <div className="flex-1">
                    <label htmlFor="timeline-note-input" className="sr-only">
                      {t("dossier.timeline.addNote")}
                    </label>
                    <Input
                      id="timeline-note-input"
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder={t("dossier.timeline.notePlaceholder")}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && noteDraft.trim() && !noteMutation.isPending) {
                          noteMutation.mutate(noteDraft.trim());
                        }
                      }}
                    />
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!noteDraft.trim() || noteMutation.isPending}
                    onClick={() => {
                      if (noteDraft.trim() && !noteMutation.isPending) {
                        noteMutation.mutate(noteDraft.trim());
                      }
                    }}
                  >
                    {t("dossier.timeline.addNote")}
                  </Button>
                </div>
              )}
              {activityQuery.isPending ? (
                <p className="mt-4 text-sm text-muted-foreground">
                  {t("dossier.timeline.loading")}
                </p>
              ) : activityQuery.isError ? (
                <p className="mt-4 text-sm text-destructive">{t("dossier.timeline.error")}</p>
              ) : timeline.length === 0 ? (
                <p className="mt-4 text-sm text-muted-foreground">{t("dossier.timeline.empty")}</p>
              ) : (
                <ol className="mt-4 space-y-4">
                  {timeline.map((e, i) => (
                    <li key={e.id} className="flex gap-3">
                      <div className="flex flex-col items-center">
                        <div
                          className={
                            "h-2.5 w-2.5 rounded-full " + (i === 0 ? "bg-gold" : "bg-border-strong")
                          }
                        />
                        {i < timeline.length - 1 && <div className="mt-1 w-px flex-1 bg-border" />}
                      </div>
                      <div className="pb-2">
                        <div className="text-sm font-medium text-foreground">
                          {e.kind === "HEARING"
                            ? t("dossier.timeline.hearing")
                            : e.kind === "DEADLINE"
                              ? e.text
                              : e.kind === "TASK"
                                ? e.text
                                : e.kind === "DOCUMENT"
                                  ? e.text
                                  : e.kind === "DOSSIER"
                                    ? t("dossier.timeline.opened")
                                    : e.text}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {formatLong(e.occurredAt)}
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
          </TabsContent>

          <TabsContent value="documents" className="mt-6">
            <ProceduralDocumentWorkspace dossierId={id} />
            <div className="h-6" aria-hidden="true" />
            <Panel padded={false}>
              <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
                <span className="text-xs text-muted-foreground">
                  {t("dossier.documents.count", { count: documentQuery.data?.total ?? 0 })}
                </span>
                <div className="me-auto" />
                {(["all", ...DOCUMENT_SOURCES] as const).map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setDocSourceFilter(src)}
                    className={`rounded-full px-2.5 py-0.5 text-xs transition-colors ${
                      docSourceFilter === src
                        ? "bg-navy text-navy-foreground"
                        : "bg-surface text-muted-foreground hover:bg-accent"
                    }`}
                  >
                    {src === "all" ? t("documents.filter.all") : t(`documents.source.${src}`)}
                  </button>
                ))}
                {canUploadDocuments && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="ms-2"
                    onClick={() => setDocUploadOpen(true)}
                  >
                    <FileUp className="me-1 h-3.5 w-3.5" /> {t("dossier.documents.upload")}
                  </Button>
                )}
              </div>
              <ul className="divide-y divide-border">
                {!canViewDocuments && (
                  <li className="px-4 py-8 text-center text-sm text-muted-foreground">
                    {t("documents.denied")}
                  </li>
                )}
                {canViewDocuments && documentQuery.isPending && (
                  <li className="space-y-2 px-4 py-5" aria-label={t("documents.loading")}>
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                  </li>
                )}
                {canViewDocuments && documentQuery.isError && (
                  <li className="px-4 py-8 text-center text-sm text-destructive">
                    {t("documents.error.load")}
                    <Button
                      variant="outline"
                      size="sm"
                      className="ms-3"
                      onClick={() => documentQuery.refetch()}
                    >
                      {t("calendar.retry")}
                    </Button>
                  </li>
                )}
                {canViewDocuments &&
                  documentQuery.isSuccess &&
                  documentQuery.data.items.length === 0 && (
                    <li className="px-4 py-8 text-center text-sm text-muted-foreground">
                      {t("dossier.documents.empty")}
                    </li>
                  )}
                {(documentQuery.data?.items ?? []).map((doc) => (
                  <li key={doc.id} className="flex items-center gap-3 px-4 py-3">
                    <FileText className="h-4 w-4 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">
                        {doc.name}
                        {doc.isInternal && (
                          <span className="ms-2 text-xs text-muted-foreground">
                            ({t("documents.internal.badge")})
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {t(`documents.source.${doc.source}`)} · {formatDocumentSize(doc.sizeBytes)}{" "}
                        · {formatLong(doc.uploadedAt)}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      {canDownloadDocuments && (
                        <Button
                          asChild
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground"
                          title={t("documents.download")}
                        >
                          {/* A plain link: the response is an attachment, so the
                              browser downloads it and no copy passes through JS. */}
                          <a href={documentContentUrl(doc.id)} download={doc.name}>
                            <Download className="h-3.5 w-3.5" />
                          </a>
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          </TabsContent>

          <TabsContent value="hearings" className="mt-6">
            <Panel padded={false}>
              <ul className="divide-y divide-border">
                {!canViewHearings && (
                  <li className="px-4 py-8 text-center text-sm text-muted-foreground">
                    {t("api.error.authorizationDenied")}
                  </li>
                )}
                {canViewHearings && hearingQuery.isPending && (
                  <li className="space-y-2 px-4 py-5" aria-label={t("hearing.list.loading")}>
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                  </li>
                )}
                {canViewHearings && hearingQuery.isError && (
                  <li className="px-4 py-8 text-center text-sm text-destructive">
                    {t("hearing.list.error")}
                    <Button
                      variant="outline"
                      size="sm"
                      className="ms-3"
                      onClick={() => hearingQuery.refetch()}
                    >
                      {t("calendar.retry")}
                    </Button>
                  </li>
                )}
                {canViewHearings && hearingQuery.isSuccess && hearings.length === 0 && (
                  <li className="px-4 py-8 text-center text-sm text-muted-foreground">
                    {t("dossier.hearings.empty")}
                  </li>
                )}
                {canViewHearings &&
                  hearings.map((hearing) => {
                    const settled = isSettledHearing(hearing.status);
                    return (
                      <li key={hearing.id} className="px-4 py-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusChip tone={hearingStatusTone(hearing.status)}>
                                {t(hearingStatusKey(hearing.status))}
                              </StatusChip>
                              <span className="text-sm font-medium text-foreground">
                                {hearingPurposeText(hearing, t)}
                              </span>
                            </div>
                            <div className="mt-1 text-xs text-muted-foreground">
                              {formatLong(hearing.scheduledAt)} —{" "}
                              {formatZonedTime(hearing.scheduledAt)}
                              {hearing.court ? ` · ${hearing.court}` : ""}
                              {hearing.courtroom ? ` · ${hearing.courtroom}` : ""}
                            </div>
                            {hearing.result && (
                              <p className="mt-2 text-sm text-foreground">
                                <span className="text-xs text-muted-foreground">
                                  {t("hearing.list.result")}:{" "}
                                </span>
                                {hearing.result}
                              </p>
                            )}
                            {hearing.cancelReason && (
                              <p className="mt-1 text-xs text-muted-foreground">
                                {t("hearing.list.cancelReason")}: {hearing.cancelReason}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 flex-wrap gap-2">
                            {canManageHearings && !settled && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setHearingDialog({ open: true, hearing })}
                              >
                                {t("common.edit")}
                              </Button>
                            )}
                            {canRecordResult && !settled && (
                              <Button size="sm" onClick={() => setOutcomeHearing(hearing)}>
                                {t("hearing.action.recordResult")}
                              </Button>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
              </ul>
            </Panel>
          </TabsContent>

          <TabsContent value="tasks" className="mt-6">
            <Panel padded={false}>
              <ul className="divide-y divide-border">
                {taskQuery.isPending && (
                  <li className="space-y-2 px-4 py-5" aria-label={t("tasks.loading")}>
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                  </li>
                )}
                {taskQuery.isError && (
                  <li className="px-4 py-8 text-center text-sm text-destructive">
                    {t("tasks.error.load")}
                    <Button
                      variant="outline"
                      size="sm"
                      className="ms-3"
                      onClick={() => taskQuery.refetch()}
                    >
                      {t("calendar.retry")}
                    </Button>
                  </li>
                )}
                {!taskQuery.isPending &&
                  !taskQuery.isError &&
                  (taskQuery.data?.items.length ?? 0) === 0 && (
                    <li className="px-4 py-8 text-center text-sm text-muted-foreground">
                      {t("dossier.tasks.empty")}
                    </li>
                  )}
                {taskQuery.data?.items.map((task) => {
                  const urgency = taskUrgency(task, new Date(), "Africa/Casablanca");
                  return (
                    <li key={task.id} className="flex items-center gap-3 px-4 py-3">
                      <Checkbox
                        checked={false}
                        disabled={!canCompleteTasks || completeTaskMutation.isPending}
                        onCheckedChange={(checked) =>
                          checked === true && completeTaskMutation.mutate(task.id)
                        }
                        aria-label={t("tasks.complete", { title: task.title })}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-foreground">{task.title}</div>
                        <div className="text-xs text-muted-foreground">
                          {formatLong(task.dueAt)}
                        </div>
                      </div>
                      <StatusChip tone={urgency === "OVERDUE" ? "danger" : "warning"}>
                        {t(
                          urgency === "OVERDUE"
                            ? "tasks.group.late"
                            : urgency === "DUE_TODAY"
                              ? "tasks.group.today"
                              : "tasks.group.upcoming",
                        )}
                      </StatusChip>
                      <TaskRowActions task={task} />
                    </li>
                  );
                })}
              </ul>
            </Panel>
          </TabsContent>

          <TabsContent value="deadlines" className="mt-6">
            <DeadlinesPanel dossierId={d.id} />
          </TabsContent>

          {canViewInvoices && (
            <TabsContent value="invoices" className="mt-6">
              <InvoicesTab dossierId={d.id} />
            </TabsContent>
          )}

          {/*
            الموكل first and on its own, then الأطراف. Two sections rather than
            one list of everyone involved: the firm represents the first and is
            in dispute with the second, and a lawyer opening a file must be able
            to answer "من هو موكلي؟" before reading any role badge.
          */}
          <TabsContent value="parties" className="mt-6">
            <div className="space-y-6">
              <DossierClientPanel dossierId={d.id} />
              <CasePartiesPanel dossierId={d.id} />
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {canManageHearings && (
        <HearingDialog
          open={hearingDialog.open}
          onOpenChange={(open) => setHearingDialog((current) => ({ ...current, open }))}
          dossierId={d.id}
          hearing={hearingDialog.hearing}
        />
      )}
      {canRecordResult && outcomeHearing && (
        <RecordOutcomeDialog
          open={outcomeHearing !== null}
          onOpenChange={(open) => !open && setOutcomeHearing(null)}
          hearing={outcomeHearing}
        />
      )}
      {canManageTasks && <TaskDialog open={taskOpen} onOpenChange={setTaskOpen} dossierId={d.id} />}
      {canUploadDocuments && (
        <DocumentUploadDialog
          open={docUploadOpen}
          onOpenChange={setDocUploadOpen}
          dossierId={d.id}
        />
      )}
    </AppLayout>
  );
}

function Panel({
  title,
  children,
  padded = true,
}: {
  title?: string;
  children: React.ReactNode;
  padded?: boolean;
}) {
  return (
    <section className="rounded-lg border border-border bg-card">
      {title && (
        <h3 className="border-b border-border px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {title}
        </h3>
      )}
      <div className={padded ? "p-4" : ""}>{children}</div>
    </section>
  );
}

function MetaItem({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 text-teal">{icon}</span>
      <div className="min-w-0">
        <dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt>
        <dd className="mt-0.5 text-sm font-medium text-foreground">{value}</dd>
      </div>
    </div>
  );
}
