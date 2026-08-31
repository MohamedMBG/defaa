import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusChip } from "@/components/status-chip";
import { useI18n } from "@/lib/i18n";
import { deadlineUrgency, DOSSIER_PAGE_SIZE_DEFAULT, taskUrgency } from "@dossier-calm/contracts";
import {
  AlarmClock,
  AlertTriangle,
  ArrowRight,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock,
  Landmark,
  Plus,
  ShieldAlert,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { NewMenu } from "@/components/new-menu";
import { listDeadlines, type DeadlineSummary } from "@/lib/api/deadlines";
import { listDossiers } from "@/lib/api/dossiers";
import { listHearings, type HearingSummary } from "@/lib/api/hearings";
import { completeTask, listTasks, type TaskSummary } from "@/lib/api/tasks";
import { ApiError, fieldMessageKeyFor } from "@/lib/api/errors";
import {
  CABINET_DEFAULT_TIME_ZONE,
  dayRange,
  formatZonedDayMonth,
  formatZonedTime,
  shiftDays,
} from "@/lib/calendar-week";
import { deadlineKindKey, deadlineStateKey, deadlineUrgencyTone } from "@/lib/deadline-labels";
import { hearingPurposeText, hearingStatusKey, hearingStatusTone } from "@/lib/hearing-labels";
import { selectNextActions } from "@/lib/next-actions";
import { can } from "@/lib/session";
import { toast } from "sonner";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "لوحة التحكم — موكل" },
      {
        name: "description",
        content: "جلسات اليوم، الجلسات القادمة، الآجال العاجلة والمهام المعلقة.",
      },
      { property: "og:title", content: "لوحة التحكم — موكل" },
      {
        property: "og:description",
        content: "ما يحتاج مكتب المحاماة اليوم، في نظرة واحدة.",
      },
    ],
  }),
  component: DashboardPage,
});

type TFn = ReturnType<typeof useI18n>["t"];

/** How far ahead الآجال العاجلة looks: everything still running up to end of tomorrow. */
const URGENT_DEADLINE_DAYS = 1;
const PANEL_PAGE_SIZE = 8;

function isAuthorizationDenied(error: unknown): boolean {
  return error instanceof ApiError && error.code === "AUTHORIZATION_DENIED";
}

function SectionHeader({
  icon,
  title,
  href,
  hrefLabel,
}: {
  icon: React.ReactNode;
  title: string;
  href?: string;
  hrefLabel?: string;
}) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3 flex-wrap sm:gap-4">
      <h2 className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
        <span className="text-teal shrink-0">{icon}</span> <span className="truncate">{title}</span>
      </h2>
      {href && hrefLabel && (
        <Link
          to={href}
          className="text-xs sm:text-sm font-medium text-teal underline-offset-4 hover:underline whitespace-nowrap"
        >
          {hrefLabel}
        </Link>
      )}
    </div>
  );
}

function Row({ children, dossierId }: { children: ReactNode; dossierId?: string }) {
  const cls =
    "group flex items-center gap-3 sm:gap-4 px-3 sm:px-4 py-3 sm:py-3.5 transition-colors hover:bg-accent/60 active:bg-accent/80 focus-visible:bg-accent/60 focus-visible:outline-none -mx-3 sm:mx-0 px-3 sm:px-4";
  if (dossierId) {
    return (
      <Link to="/dossiers/$id" params={{ id: dossierId }} className={cls}>
        {children}
        <ChevronRight className="ms-auto h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl-flip" />
      </Link>
    );
  }
  return <div className={cls}>{children}</div>;
}

/**
 * The states every dashboard panel must answer for (AGENTS.md §8): the member
 * may not see this data at all, it is still loading, it failed, or there is
 * genuinely nothing to act on. A panel never falls back to an empty list when
 * the real answer is "you were refused" — that would read as good news.
 */
function PanelBody({
  denied,
  deniedText,
  isLoading,
  error,
  errorText,
  onRetry,
  retryText,
  isEmpty,
  emptyText,
  children,
}: {
  denied: boolean;
  deniedText: string;
  isLoading: boolean;
  error: unknown;
  errorText: string;
  onRetry: () => void;
  retryText: string;
  isEmpty: boolean;
  emptyText: string;
  children: ReactNode;
}) {
  if (denied) {
    return (
      <div className="flex items-start gap-2 px-4 py-6 text-sm text-muted-foreground">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
        <span>{deniedText}</span>
      </div>
    );
  }

  if (isLoading) {
    return (
      <>
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="px-4 py-3.5" data-testid="dashboard-row-skeleton">
            <Skeleton className="h-8 w-full" />
          </div>
        ))}
      </>
    );
  }

  if (error) {
    return (
      <div className="px-4 py-6 text-center">
        <AlertTriangle className="mx-auto h-6 w-6 text-destructive" aria-hidden />
        <div className="mt-2 text-sm font-medium text-foreground">{errorText}</div>
        <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
          {retryText}
        </Button>
      </div>
    );
  }

  if (isEmpty) {
    return <div className="px-4 py-6 text-sm text-muted-foreground">{emptyText}</div>;
  }

  return <>{children}</>;
}

/**
 * The API's own field-level reason when this app knows how to say it in Arabic,
 * and the panel's own message otherwise. A server key this app does not know
 * must never reach `t()`, or it would print its English identifier on screen
 * (AGENTS.md §4).
 */
function panelErrorText(error: unknown, fallback: string, t: TFn): string {
  if (error instanceof ApiError) {
    const key = fieldMessageKeyFor(error);
    if (key) return t(key);
  }
  return fallback;
}

function HearingRow({
  hearing,
  t,
  withDate,
}: {
  hearing: HearingSummary;
  t: TFn;
  withDate: boolean;
}) {
  return (
    <Row dossierId={hearing.dossierId}>
      <div className="w-16 sm:w-20 shrink-0 text-xs sm:text-sm font-semibold tabular-nums text-foreground">
        {withDate ? (
          <>
            <div>{formatZonedDayMonth(hearing.scheduledAt)}</div>
            <div className="text-[10px] sm:text-xs font-normal text-muted-foreground">
              {formatZonedTime(hearing.scheduledAt)}
            </div>
          </>
        ) : (
          formatZonedTime(hearing.scheduledAt)
        )}
      </div>
      <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-md bg-navy/5 text-navy">
        <Landmark className="h-4 w-4" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs sm:text-sm font-medium text-foreground">
          {hearingPurposeText(hearing, t)}
        </div>
        <div className="truncate text-[10px] sm:text-xs text-muted-foreground">
          {hearing.court ?? t("hearing.court.unknown")}
        </div>
      </div>
      <div className="shrink-0 ms-2">
        <StatusChip
          tone={hearingStatusTone(hearing.status)}
          icon={<Clock className="h-3 w-3" aria-hidden />}
        >
          {t(hearingStatusKey(hearing.status))}
        </StatusChip>
      </div>
    </Row>
  );
}

function DeadlineRow({ deadline, now, t }: { deadline: DeadlineSummary; now: Date; t: TFn }) {
  const urgency = deadlineUrgency(deadline, now, CABINET_DEFAULT_TIME_ZONE);
  const icon =
    urgency === "OVERDUE" ? (
      <CircleAlert className="h-3 w-3" aria-hidden />
    ) : urgency === "DUE_TODAY" ? (
      <AlarmClock className="h-3 w-3" aria-hidden />
    ) : (
      <CalendarClock className="h-3 w-3" aria-hidden />
    );

  return (
    <Row dossierId={deadline.dossierId}>
      <div className="w-20 sm:w-24 shrink-0 text-xs sm:text-sm font-semibold text-foreground">
        {formatZonedDayMonth(deadline.dueAt)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs sm:text-sm font-medium text-foreground">
          {deadline.title}
        </div>
        <div className="truncate text-[10px] sm:text-xs text-muted-foreground">
          {t(deadlineKindKey(deadline.kind))}
          {deadline.isCritical && ` · ${t("deadline.critical")}`}
        </div>
      </div>
      <div className="shrink-0 ms-2">
        <StatusChip tone={deadlineUrgencyTone(urgency)} icon={icon}>
          {t(deadlineStateKey(deadline.status, urgency))}
        </StatusChip>
      </div>
    </Row>
  );
}

function TaskRow({
  task,
  now,
  t,
  canComplete,
  isCompleting,
  onComplete,
}: {
  task: TaskSummary;
  now: Date;
  t: TFn;
  canComplete: boolean;
  isCompleting: boolean;
  onComplete: (id: string) => void;
}) {
  const urgency = taskUrgency(task, now, CABINET_DEFAULT_TIME_ZONE);
  const overdue = urgency === "OVERDUE";
  return (
    <div className="flex items-start gap-3 sm:gap-4 px-3 sm:px-4 py-3 sm:py-3.5 transition-colors hover:bg-accent/60 active:bg-accent/80 -mx-3 sm:mx-0 px-3 sm:px-4">
      {isCompleting ? (
        <Skeleton className="h-5 w-5 shrink-0 rounded-sm mt-0.5" />
      ) : (
        <div className="mt-0.5">
          <Checkbox
            checked={false}
            disabled={!canComplete}
            onCheckedChange={(checked) => checked === true && onComplete(task.id)}
            aria-label={t("tasks.complete", { title: task.title })}
            className="h-5 w-5"
          />
        </div>
      )}
      <Link to="/dossiers/$id" params={{ id: task.dossierId }} className="min-w-0 flex-1">
        <div className="truncate text-xs sm:text-sm font-medium text-foreground hover:underline">
          {task.title}
        </div>
        {task.description && (
          <div className="truncate text-[10px] sm:text-xs text-muted-foreground">
            {task.description}
          </div>
        )}
      </Link>
      <div className="flex flex-col gap-2 shrink-0">
        <StatusChip
          tone={overdue ? "danger" : "warning"}
          icon={
            overdue ? (
              <CircleAlert className="h-3 w-3" aria-hidden />
            ) : (
              <Clock className="h-3 w-3" aria-hidden />
            )
          }
        >
          {t(overdue ? "tasks.group.late" : "tasks.group.today")}
        </StatusChip>
        <StatusChip
          tone={
            task.priority === "HIGH" ? "danger" : task.priority === "MEDIUM" ? "warning" : "neutral"
          }
        >
          {t(`priority.${task.priority.toLowerCase()}`)}
        </StatusChip>
      </div>
    </div>
  );
}

export function DashboardPage() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [newOpen, setNewOpen] = useState(false);

  // Frozen for the visit: every "today" and every urgency below is decided
  // against this instant and the cabinet timezone, never the browser's.
  const [now] = useState(() => new Date());

  const canViewHearings = can("hearing.view");
  const canViewDeadlines = can("deadline.view");
  const canViewDossiers = can("dossier.view");
  const canViewTasks = can("task.view");
  const canCompleteTasks = can("task.complete");

  const today = useMemo(() => dayRange(now, CABINET_DEFAULT_TIME_ZONE), [now]);
  const urgentUntil = useMemo(
    () => shiftDays(now, URGENT_DEADLINE_DAYS + 1, CABINET_DEFAULT_TIME_ZONE),
    [now],
  );

  const todayHearings = useQuery({
    queryKey: [
      "hearings",
      "today",
      { from: today.start.toISOString(), to: today.end.toISOString() },
    ] as const,
    queryFn: ({ signal }) =>
      listHearings(
        { from: today.start, to: today.end, page: 1, pageSize: PANEL_PAGE_SIZE },
        signal,
      ),
    enabled: canViewHearings,
  });

  const upcomingHearings = useQuery({
    queryKey: ["hearings", "upcoming", { from: today.end.toISOString() }] as const,
    queryFn: ({ signal }) =>
      listHearings(
        { from: today.end, status: "SCHEDULED", page: 1, pageSize: PANEL_PAGE_SIZE },
        signal,
      ),
    enabled: canViewHearings,
  });

  // Everything still running up to the end of tomorrow, overdue periods
  // included — they have no lower bound and the API orders by date, so a lapsed
  // appeal period is the first thing on the panel.
  const urgentDeadlines = useQuery({
    queryKey: ["deadlines", "urgent", { to: urgentUntil.toISOString() }] as const,
    queryFn: ({ signal }) =>
      listDeadlines(
        { to: urgentUntil, status: "PENDING", page: 1, pageSize: PANEL_PAGE_SIZE },
        signal,
      ),
    enabled: canViewDeadlines,
  });

  const actionsQuery = useQuery({
    queryKey: ["dossiers", "next-actions"] as const,
    queryFn: ({ signal }) =>
      listDossiers({ status: "ACTIVE", page: 1, pageSize: DOSSIER_PAGE_SIZE_DEFAULT }, signal),
    enabled: canViewDossiers,
  });

  const urgentTasks = useQuery({
    queryKey: ["tasks", "dashboard", { to: today.end.toISOString() }] as const,
    queryFn: ({ signal }) =>
      listTasks({ to: today.end, status: "PENDING", page: 1, pageSize: PANEL_PAGE_SIZE }, signal),
    enabled: canViewTasks,
  });

  const completeTaskMutation = useMutation({
    mutationFn: (id: string) => completeTask(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      toast.success(t("tasks.complete.success"));
    },
    onError: () => toast.error(t("dashboard.error.tasks")),
  });

  const nextActions = useMemo(
    () => selectNextActions(actionsQuery.data?.items ?? [], 5),
    [actionsQuery.data],
  );

  const actionsDenied = !canViewDossiers || isAuthorizationDenied(actionsQuery.error);
  const actionsLoading = canViewDossiers && actionsQuery.isPending;
  const actionsError = actionsQuery.isError && !isAuthorizationDenied(actionsQuery.error);

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1400px]">
        {/* Header */}
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-wrap md:flex-row md:items-center">
          <div className="w-full sm:w-auto">
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold text-foreground">
              {t("dashboard.title")}
            </h1>
            <p className="mt-1 sm:mt-2 text-xs sm:text-sm md:text-base text-muted-foreground">
              {t("dashboard.subtitle")}
            </p>
          </div>
          <Button
            onClick={() => setNewOpen(true)}
            className="w-full sm:w-auto bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 h-11 sm:h-10"
            size="sm"
          >
            <Plus className="me-2 h-4 w-4" /> {t("top.new")}
          </Button>
        </div>

        <div className="mt-6 sm:mt-8 grid grid-cols-1 gap-6 sm:gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
          {/* Main column */}
          <div className="space-y-6 sm:space-y-8 md:space-y-10">
            {/* جلسات اليوم */}
            <section aria-label={t("dashboard.hearings")}>
              <SectionHeader
                icon={<Calendar className="h-4 w-4" />}
                title={t("dashboard.hearings")}
                href="/calendrier"
                hrefLabel={t("dashboard.viewCalendar")}
              />
              <div className="divide-y divide-border rounded-lg border border-border bg-card">
                <PanelBody
                  denied={!canViewHearings || isAuthorizationDenied(todayHearings.error)}
                  deniedText={t("dashboard.unauthorized.hearings")}
                  isLoading={canViewHearings && todayHearings.isPending}
                  error={todayHearings.isError ? todayHearings.error : null}
                  errorText={panelErrorText(todayHearings.error, t("dashboard.error.hearings"), t)}
                  onRetry={() => void todayHearings.refetch()}
                  retryText={t("dashboard.retry")}
                  isEmpty={(todayHearings.data?.items.length ?? 0) === 0}
                  emptyText={t("dashboard.empty.hearings")}
                >
                  {todayHearings.data?.items.map((hearing) => (
                    <HearingRow key={hearing.id} hearing={hearing} t={t} withDate={false} />
                  ))}
                </PanelBody>
              </div>
            </section>

            {/* الجلسات القادمة */}
            <section aria-label={t("dashboard.upcomingHearings")}>
              <SectionHeader
                icon={<CalendarClock className="h-4 w-4" />}
                title={t("dashboard.upcomingHearings")}
                href="/calendrier"
                hrefLabel={t("dashboard.viewCalendar")}
              />
              <div className="divide-y divide-border rounded-lg border border-border bg-card">
                <PanelBody
                  denied={!canViewHearings || isAuthorizationDenied(upcomingHearings.error)}
                  deniedText={t("dashboard.unauthorized.hearings")}
                  isLoading={canViewHearings && upcomingHearings.isPending}
                  error={upcomingHearings.isError ? upcomingHearings.error : null}
                  errorText={panelErrorText(
                    upcomingHearings.error,
                    t("dashboard.error.hearings"),
                    t,
                  )}
                  onRetry={() => void upcomingHearings.refetch()}
                  retryText={t("dashboard.retry")}
                  isEmpty={(upcomingHearings.data?.items.length ?? 0) === 0}
                  emptyText={t("dashboard.empty.upcomingHearings")}
                >
                  {upcomingHearings.data?.items.map((hearing) => (
                    <HearingRow key={hearing.id} hearing={hearing} t={t} withDate />
                  ))}
                </PanelBody>
              </div>
            </section>

            {/* الآجال العاجلة */}
            <section aria-label={t("dashboard.deadlines")}>
              <SectionHeader
                icon={<AlarmClock className="h-4 w-4" />}
                title={t("dashboard.deadlines")}
                href="/calendrier"
                hrefLabel={t("dashboard.viewCalendar")}
              />
              <div className="divide-y divide-border rounded-lg border border-border bg-card">
                <PanelBody
                  denied={!canViewDeadlines || isAuthorizationDenied(urgentDeadlines.error)}
                  deniedText={t("dashboard.unauthorized.deadlines")}
                  isLoading={canViewDeadlines && urgentDeadlines.isPending}
                  error={urgentDeadlines.isError ? urgentDeadlines.error : null}
                  errorText={panelErrorText(
                    urgentDeadlines.error,
                    t("dashboard.error.deadlines"),
                    t,
                  )}
                  onRetry={() => void urgentDeadlines.refetch()}
                  retryText={t("dashboard.retry")}
                  isEmpty={(urgentDeadlines.data?.items.length ?? 0) === 0}
                  emptyText={t("dashboard.empty.deadlines")}
                >
                  {urgentDeadlines.data?.items.map((deadline) => (
                    <DeadlineRow key={deadline.id} deadline={deadline} now={now} t={t} />
                  ))}
                </PanelBody>
              </div>
            </section>

            {/* المهام المعلقة والإجراءات القادمة */}
            <section aria-label={t("dashboard.next")}>
              <SectionHeader
                icon={<ArrowRight className="h-4 w-4 rtl-flip" />}
                title={t("dashboard.next")}
                href="/taches"
                hrefLabel={t("dashboard.viewTasks")}
              />
              <div className="divide-y divide-border rounded-lg border border-border bg-card">
                <PanelBody
                  denied={!canViewTasks || isAuthorizationDenied(urgentTasks.error)}
                  deniedText={t("dashboard.unauthorized.tasks")}
                  isLoading={canViewTasks && urgentTasks.isPending}
                  error={urgentTasks.isError ? urgentTasks.error : null}
                  errorText={panelErrorText(urgentTasks.error, t("dashboard.error.tasks"), t)}
                  onRetry={() => void urgentTasks.refetch()}
                  retryText={t("dashboard.retry")}
                  isEmpty={(urgentTasks.data?.items.length ?? 0) === 0}
                  emptyText={t("dashboard.empty.tasks")}
                >
                  {urgentTasks.data?.items.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      now={now}
                      t={t}
                      canComplete={canCompleteTasks}
                      isCompleting={
                        completeTaskMutation.isPending && completeTaskMutation.variables === task.id
                      }
                      onComplete={(id) => completeTaskMutation.mutate(id)}
                    />
                  ))}
                </PanelBody>

                <PanelBody
                  denied={actionsDenied}
                  deniedText={t("dashboard.unauthorized.dossiers")}
                  isLoading={actionsLoading}
                  error={actionsError ? actionsQuery.error : null}
                  errorText={panelErrorText(actionsQuery.error, t("dashboard.error.actions"), t)}
                  onRetry={() => void actionsQuery.refetch()}
                  retryText={t("dashboard.retry")}
                  isEmpty={nextActions.length === 0}
                  emptyText={t("dashboard.empty.actions")}
                >
                  {nextActions.map((action) => (
                    <Row key={action.dossierId} dossierId={action.dossierId}>
                      <div className="w-24 shrink-0 text-sm font-semibold text-foreground">
                        {action.at ? formatZonedDayMonth(action.at) : "—"}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-foreground">
                          {action.text}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {t("dashboard.dossierRef", { ref: action.internalReference })}
                        </div>
                      </div>
                      <StatusChip tone="neutral" icon={<CheckCircle2 className="h-3 w-3" />}>
                        {t("dashboard.planned")}
                      </StatusChip>
                    </Row>
                  ))}
                </PanelBody>
              </div>
            </section>
          </div>

          {/* Right column: live, permission-filtered active files. */}
          <aside className="hidden xl:block">
            <SectionHeader
              icon={<Clock className="h-4 w-4" />}
              title={t("dashboard.activeDossiers")}
              href="/dossiers"
              hrefLabel={t("dashboard.viewAll")}
            />
            <div className="divide-y divide-border rounded-lg border border-border bg-card">
              <PanelBody
                denied={actionsDenied}
                deniedText={t("dashboard.unauthorized.dossiers")}
                isLoading={actionsLoading}
                error={actionsError ? actionsQuery.error : null}
                errorText={panelErrorText(actionsQuery.error, t("dashboard.error.dossiers"), t)}
                onRetry={() => void actionsQuery.refetch()}
                retryText={t("dashboard.retry")}
                isEmpty={(actionsQuery.data?.items.length ?? 0) === 0}
                emptyText={t("dashboard.empty.dossiers")}
              >
                {actionsQuery.data?.items.slice(0, 5).map((dossier) => (
                  <Row key={dossier.id} dossierId={dossier.id}>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">
                        {dossier.internalReference}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">{dossier.title}</div>
                    </div>
                    <div className="shrink-0 text-xs text-muted-foreground">
                      {dossier.openedAt ? formatZonedDayMonth(dossier.openedAt) : "—"}
                    </div>
                  </Row>
                ))}
              </PanelBody>
            </div>
          </aside>
        </div>
      </div>
      <NewMenu open={newOpen} onOpenChange={setNewOpen} />
    </AppLayout>
  );
}
