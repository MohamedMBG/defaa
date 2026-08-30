import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import {
  AlarmClock,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock,
  Landmark,
  ShieldAlert,
} from "lucide-react";
import { deadlineUrgency, DOSSIER_PAGE_SIZE_DEFAULT } from "@dossier-calm/contracts";

import { AppLayout } from "@/components/app-layout";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DeadlineDialog } from "@/components/deadline-dialog";
import { HearingDialog } from "@/components/hearing-dialog";
import { listDeadlines, type DeadlineSummary } from "@/lib/api/deadlines";
import { listDossiers } from "@/lib/api/dossiers";
import { listHearings, type HearingSummary } from "@/lib/api/hearings";
import { ApiError, fieldMessageKeyFor } from "@/lib/api/errors";
import {
  buildWeek,
  CABINET_DEFAULT_TIME_ZONE,
  formatZonedDate,
  formatZonedDayMonth,
  formatZonedDayNumber,
  formatZonedTime,
  groupByDay,
  shiftWeeks,
  weekRange,
  type CalendarDay,
} from "@/lib/calendar-week";
import { deadlineKindKey, deadlineStateKey, deadlineUrgencyTone } from "@/lib/deadline-labels";
import { hearingPurposeText, hearingStatusKey, hearingStatusTone } from "@/lib/hearing-labels";
import { useI18n } from "@/lib/i18n";
import { selectNextActions } from "@/lib/next-actions";
import { can } from "@/lib/session";

export const Route = createFileRoute("/calendrier")({
  head: () => ({
    meta: [
      { title: "الجلسات والمواعيد — موكل" },
      { name: "description", content: "متابعة الجلسات والآجال والإجراءات القادمة." },
      { property: "og:title", content: "الجلسات والمواعيد — موكل" },
      {
        property: "og:description",
        content: "عرض أسبوعي وعرض قائمة لجلسات المكتب وآجاله.",
      },
    ],
  }),
  component: CalendarPage,
});

type TFn = ReturnType<typeof useI18n>["t"];
type Tone = "neutral" | "gold" | "success" | "warning" | "danger" | "navy";

/** One dated thing the week shows, whatever record it came from. */
interface CalendarEvent {
  id: string;
  /** Catalogue key naming the kind — جلسة، أجل، إجراء. */
  typeKey: string;
  at: Date;
  dossierId: string;
  title: string;
  detail: string;
  /** Hearings have a meaningful hour; a deadline or an action is a date. */
  showTime: boolean;
  chipLabel: string;
  chipTone: Tone;
  chipIcon: ReactNode;
  icon: ReactNode;
  /** A settled sitting stays visible — it is history — but recedes. */
  muted: boolean;
}

/** A range wide enough that the API caps it before this app has to. */
const WEEK_PAGE_SIZE = 100;

function isAuthorizationDenied(error: unknown): boolean {
  return error instanceof ApiError && error.code === "AUTHORIZATION_DENIED";
}

function hearingEvent(hearing: HearingSummary, t: TFn): CalendarEvent {
  return {
    id: `hearing-${hearing.id}`,
    typeKey: "calendar.tag.hearing",
    at: hearing.scheduledAt,
    dossierId: hearing.dossierId,
    title: hearingPurposeText(hearing, t),
    detail: hearing.court ?? t("hearing.court.unknown"),
    showTime: true,
    chipLabel: t(hearingStatusKey(hearing.status)),
    chipTone: hearingStatusTone(hearing.status),
    chipIcon: <Clock className="h-3 w-3" aria-hidden />,
    icon: <Landmark className="h-4 w-4" aria-hidden />,
    muted: hearing.status === "CANCELLED",
  };
}

/**
 * Urgency is derived here with the shared contract helper, from the deadline's
 * own state, the caller's instant, and the cabinet timezone — the API stores no
 * "overdue" column and this screen must not invent one (AGENTS.md §2).
 */
function deadlineEvent(deadline: DeadlineSummary, now: Date, t: TFn): CalendarEvent {
  const urgency = deadlineUrgency(deadline, now, CABINET_DEFAULT_TIME_ZONE);
  const icon =
    urgency === "OVERDUE" ? (
      <CircleAlert className="h-3 w-3" aria-hidden />
    ) : urgency === "DUE_TODAY" ? (
      <AlarmClock className="h-3 w-3" aria-hidden />
    ) : (
      <CalendarClock className="h-3 w-3" aria-hidden />
    );

  return {
    id: `deadline-${deadline.id}`,
    typeKey: "calendar.tag.deadline",
    at: deadline.dueAt,
    dossierId: deadline.dossierId,
    title: deadline.title,
    detail: t(deadlineKindKey(deadline.kind)),
    showTime: false,
    chipLabel: t(deadlineStateKey(deadline.status, urgency)),
    chipTone: deadlineUrgencyTone(urgency),
    chipIcon: icon,
    icon: <AlarmClock className="h-4 w-4" aria-hidden />,
    muted: urgency === "SETTLED",
  };
}

function EventChip({ event }: { event: CalendarEvent }) {
  return (
    <StatusChip tone={event.chipTone} icon={event.chipIcon}>
      {event.chipLabel}
    </StatusChip>
  );
}

/** A notice that a whole stream is missing because the API refused it. */
function DeniedNotice({ messages }: { messages: string[] }) {
  return (
    <div className="mt-6 flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
      <ul className="space-y-1 text-sm text-foreground">
        {messages.map((message) => (
          <li key={message}>{message}</li>
        ))}
      </ul>
    </div>
  );
}

function WeekCell({ day, events, t }: { day: CalendarDay; events: CalendarEvent[]; t: TFn }) {
  return (
    <div className={"space-y-2 p-2 " + (day.isToday ? "bg-teal/5" : "")}>
      {events.map((event) => (
        <Link
          key={event.id}
          to="/dossiers/$id"
          params={{ id: event.dossierId }}
          aria-label={t("calendar.a11y.event", {
            type: t(event.typeKey),
            title: event.title,
            when: event.showTime
              ? `${formatZonedDayMonth(event.at)} ${formatZonedTime(event.at)}`
              : formatZonedDayMonth(event.at),
          })}
          className={
            "block rounded-md border p-2 text-xs transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring " +
            (event.muted ? "border-border bg-muted/40 opacity-80" : "border-border bg-surface")
          }
        >
          <div className="flex items-center gap-1.5 font-semibold text-navy">
            {event.icon}
            <span>{event.showTime ? formatZonedTime(event.at) : t(event.typeKey)}</span>
          </div>
          <div className="mt-1 line-clamp-2 text-foreground">{event.title}</div>
          <div className="mt-1">
            <EventChip event={event} />
          </div>
        </Link>
      ))}
    </div>
  );
}

export function CalendarPage() {
  const { t } = useI18n();
  const [view, setView] = useState<"week" | "list">("week");
  const [weekOffset, setWeekOffset] = useState(0);

  // The instant this screen reasons about, frozen for the visit so a re-render
  // cannot move an event between cells mid-interaction. Every date decision
  // below takes it — and the cabinet timezone — explicitly.
  const [now] = useState(() => new Date());

  const canViewHearings = can("hearing.view");
  const canViewDeadlines = can("deadline.view");
  const canViewDossiers = can("dossier.view");
  const canManageHearings = can("hearing.manage");
  const canManageDeadlines = can("deadline.manage");
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [deadlineOpen, setDeadlineOpen] = useState(false);

  const days = useMemo(
    () => buildWeek(shiftWeeks(now, weekOffset), now, CABINET_DEFAULT_TIME_ZONE),
    [now, weekOffset],
  );
  const range = useMemo(() => weekRange(days), [days]);
  const rangeKey = { from: range.from.toISOString(), to: range.to.toISOString() };

  const hearingsQuery = useQuery({
    queryKey: ["hearings", "calendar", rangeKey] as const,
    queryFn: ({ signal }) =>
      listHearings({ from: range.from, to: range.to, page: 1, pageSize: WEEK_PAGE_SIZE }, signal),
    enabled: canViewHearings,
    placeholderData: keepPreviousData,
  });

  const deadlinesQuery = useQuery({
    queryKey: ["deadlines", "calendar", rangeKey] as const,
    queryFn: ({ signal }) =>
      listDeadlines({ from: range.from, to: range.to, page: 1, pageSize: WEEK_PAGE_SIZE }, signal),
    enabled: canViewDeadlines,
    placeholderData: keepPreviousData,
  });

  // الإجراء القادم lives on the dossier, so there is no dated endpoint for it:
  // the active files are fetched and the ones naming an action are placed on
  // their own date. Only this page of files is considered — the الملفات screen
  // remains the complete list.
  const actionsQuery = useQuery({
    queryKey: ["dossiers", "next-actions"] as const,
    queryFn: ({ signal }) =>
      listDossiers({ status: "ACTIVE", page: 1, pageSize: DOSSIER_PAGE_SIZE_DEFAULT }, signal),
    enabled: canViewDossiers,
  });

  const hearingsDenied = !canViewHearings || isAuthorizationDenied(hearingsQuery.error);
  const deadlinesDenied = !canViewDeadlines || isAuthorizationDenied(deadlinesQuery.error);
  const actionsDenied = !canViewDossiers || isAuthorizationDenied(actionsQuery.error);

  const failedQuery = [hearingsQuery, deadlinesQuery, actionsQuery].find(
    (query) => query.isError && !isAuthorizationDenied(query.error),
  );
  const isLoading =
    (canViewHearings && hearingsQuery.isPending) ||
    (canViewDeadlines && deadlinesQuery.isPending) ||
    (canViewDossiers && actionsQuery.isPending);

  const events = useMemo(() => {
    const hearings = (hearingsQuery.data?.items ?? []).map((hearing) => hearingEvent(hearing, t));
    const deadlines = (deadlinesQuery.data?.items ?? []).map((deadline) =>
      deadlineEvent(deadline, now, t),
    );
    const actions = selectNextActions(actionsQuery.data?.items ?? [])
      .filter((action): action is typeof action & { at: Date } => action.at !== null)
      .map<CalendarEvent>((action) => ({
        id: `action-${action.dossierId}`,
        typeKey: "calendar.tag.action",
        at: action.at,
        dossierId: action.dossierId,
        title: action.text,
        detail: t("dashboard.dossierRef", { ref: action.internalReference }),
        showTime: false,
        chipLabel: t("dashboard.planned"),
        chipTone: "gold",
        chipIcon: <ArrowRight className="h-3 w-3 rtl-flip" aria-hidden />,
        icon: <ArrowRight className="h-4 w-4 rtl-flip" aria-hidden />,
        muted: false,
      }));

    return [...hearings, ...deadlines, ...actions].sort(
      (left, right) => left.at.getTime() - right.at.getTime(),
    );
  }, [hearingsQuery.data, deadlinesQuery.data, actionsQuery.data, now, t]);

  const byDay = useMemo(
    () => groupByDay(events, (event) => event.at, days, CABINET_DEFAULT_TIME_ZONE),
    [events, days],
  );
  const weekEvents = useMemo(() => days.flatMap((day) => byDay.get(day.key) ?? []), [days, byDay]);

  const shown = (hearingsQuery.data?.items.length ?? 0) + (deadlinesQuery.data?.items.length ?? 0);
  const total = (hearingsQuery.data?.total ?? 0) + (deadlinesQuery.data?.total ?? 0);

  const deniedMessages = [
    hearingsDenied ? t("calendar.denied.hearings") : null,
    deadlinesDenied ? t("calendar.denied.deadlines") : null,
    actionsDenied ? t("calendar.denied.actions") : null,
  ].filter((message): message is string => message !== null);

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-display text-3xl text-foreground md:text-4xl">{t("calendar.title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("calendar.subtitle")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {canManageHearings && (
          <Button
            className="bg-teal text-teal-foreground hover:bg-teal/90"
            onClick={() => setScheduleOpen(true)}
          >
            <CalendarPlus className="me-1.5 h-4 w-4" aria-hidden /> {t("hearing.action.new")}
          </Button>
        )}
        {canManageDeadlines && (
          <Button variant="outline" onClick={() => setDeadlineOpen(true)}>
            <AlarmClock className="me-1.5 h-4 w-4" aria-hidden /> {t("deadline.action.new")}
          </Button>
        )}
        <div className="flex items-center gap-1 rounded-md border border-border bg-card p-1">
          <Button
            variant="ghost"
            size="sm"
            aria-label={t("calendar.week.previous")}
            onClick={() => setWeekOffset((offset) => offset - 1)}
          >
            <ChevronLeft className="h-4 w-4 rtl-flip" aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={weekOffset === 0}
            onClick={() => setWeekOffset(0)}
          >
            {t("calendar.week.current")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t("calendar.week.next")}
            onClick={() => setWeekOffset((offset) => offset + 1)}
          >
            <ChevronRight className="h-4 w-4 rtl-flip" aria-hidden />
          </Button>
        </div>
        <div className="flex items-center gap-1 rounded-md border border-border bg-card p-1">
          {(["week", "list"] as const).map((option) => (
            <button
              key={option}
              onClick={() => setView(option)}
              className={
                "rounded px-3 py-1.5 text-xs font-medium transition-colors " +
                (view === option
                  ? "bg-navy text-navy-foreground"
                  : "text-muted-foreground hover:text-foreground")
              }
            >
              {option === "week" ? t("calendar.view.week") : t("calendar.view.list")}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  if (!canViewHearings && !canViewDeadlines) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-[1400px]">
          {header}
          <div className="mx-auto max-w-lg py-16 text-center">
            <ShieldAlert className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="mt-3 text-sm text-muted-foreground">{t("calendar.unauthorized")}</p>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1400px]">
        {header}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-medium text-foreground">
            {t("calendar.week.range", {
              from: formatZonedDayMonth(days[0]!.start),
              to: formatZonedDate(days[6]!.start),
            })}
          </p>
          <p className="text-xs text-muted-foreground">{t("common.tzNote")}</p>
        </div>

        {deniedMessages.length > 0 && <DeniedNotice messages={deniedMessages} />}

        {failedQuery ? (
          <div className="mt-6 rounded-lg border border-border bg-card px-4 py-16 text-center">
            <AlertTriangle className="mx-auto h-8 w-8 text-destructive" aria-hidden />
            <div className="mt-3 text-sm font-medium text-foreground">
              {t(
                (failedQuery.error instanceof ApiError
                  ? fieldMessageKeyFor(failedQuery.error)
                  : null) ?? "calendar.error.load",
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={() => {
                void hearingsQuery.refetch();
                void deadlinesQuery.refetch();
                void actionsQuery.refetch();
              }}
            >
              {t("calendar.retry")}
            </Button>
          </div>
        ) : isLoading ? (
          <div
            className="mt-6 overflow-hidden rounded-lg border border-border bg-card"
            aria-busy="true"
            aria-label={t("calendar.loading")}
          >
            <div className="grid grid-cols-7 divide-x divide-border">
              {days.map((day) => (
                <div key={day.key} className="space-y-2 p-3" data-testid="calendar-skeleton">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              ))}
            </div>
          </div>
        ) : view === "week" ? (
          <div className="mt-6 overflow-hidden rounded-lg border border-border bg-card">
            {/* DOM order is chronological; the RTL document puts الإثنين on the right. */}
            <div className="grid grid-cols-7 divide-x divide-border border-b border-border bg-surface">
              {days.map((day) => (
                <div
                  key={day.key}
                  className={"px-2 py-3 text-center " + (day.isToday ? "bg-teal/8" : "")}
                >
                  <div className="text-xs tracking-wider text-muted-foreground">
                    {t(day.labelKey)}
                  </div>
                  <div
                    className={
                      "mt-1 text-lg font-semibold " +
                      (day.isToday ? "text-teal" : "text-foreground")
                    }
                  >
                    {formatZonedDayNumber(day.start)}
                  </div>
                  {day.isToday && (
                    <div className="mt-1 text-[10px] font-medium text-teal">
                      {t("calendar.today")}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className="grid min-h-[300px] grid-cols-7 divide-x divide-border">
              {days.map((day) => (
                <WeekCell key={day.key} day={day} events={byDay.get(day.key) ?? []} t={t} />
              ))}
            </div>
          </div>
        ) : weekEvents.length > 0 ? (
          <div className="mt-6 divide-y divide-border rounded-lg border border-border bg-card">
            {weekEvents.map((event) => (
              <Link
                key={event.id}
                to="/dossiers/$id"
                params={{ id: event.dossierId }}
                className={
                  "flex items-center gap-4 px-4 py-3.5 hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none " +
                  (event.muted ? "opacity-80" : "")
                }
              >
                <div className="w-32 shrink-0 text-sm font-semibold text-foreground">
                  {formatZonedDayMonth(event.at)}
                  {event.showTime && (
                    <span className="ms-2 font-normal text-muted-foreground">
                      {formatZonedTime(event.at)}
                    </span>
                  )}
                </div>
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-navy/5 text-navy">
                  {event.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-foreground">{event.title}</div>
                  <div className="truncate text-xs text-muted-foreground">{event.detail}</div>
                </div>
                <EventChip event={event} />
              </Link>
            ))}
          </div>
        ) : null}

        {!isLoading && !failedQuery && weekEvents.length === 0 && (
          <div className="mt-6 rounded-lg border border-border bg-card px-4 py-12 text-center">
            <CalendarDays className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="mt-3 text-sm text-muted-foreground">{t("calendar.empty")}</p>
          </div>
        )}

        {!isLoading && !failedQuery && total > shown && (
          <p className="mt-3 text-xs text-muted-foreground">
            {t("calendar.truncated", { shown, total })}
          </p>
        )}
      </div>

      {canManageHearings && <HearingDialog open={scheduleOpen} onOpenChange={setScheduleOpen} />}
      {canManageDeadlines && <DeadlineDialog open={deadlineOpen} onOpenChange={setDeadlineOpen} />}
    </AppLayout>
  );
}
