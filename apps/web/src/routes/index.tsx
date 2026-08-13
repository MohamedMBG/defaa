import { createFileRoute, Link } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusChip } from "@/components/status-chip";
import { useI18n } from "@/lib/i18n";
import {
  hearings,
  deadlines,
  nextActions,
  recentDossiers,
  tasks as initialTasks,
  type Task,
} from "@/lib/mock-data";
import {
  Calendar,
  AlarmClock,
  ChevronRight,
  Landmark,
  UserRound,
  ArrowRight,
  CircleAlert,
  CheckCircle2,
  Clock,
  Plus,
} from "lucide-react";
import { useState } from "react";
import { NewMenu } from "@/components/new-menu";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "لوحة التحكم — مكتب الفجر" },
      {
        name: "description",
        content: "جلسات اليوم، الآجال العاجلة، المهام المعلقة والملفات المفتوحة مؤخراً.",
      },
      { property: "og:title", content: "لوحة التحكم — مكتب الفجر" },
      {
        property: "og:description",
        content: "ما يحتاج مكتب المحاماة اليوم، في نظرة واحدة.",
      },
    ],
  }),
  component: DashboardPage,
});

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
    <div className="mb-3 flex items-baseline justify-between gap-4">
      <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
        <span className="text-gold">{icon}</span> {title}
      </h2>
      {href && hrefLabel && (
        <Link
          to={href}
          className="text-sm font-medium text-gold underline-offset-4 hover:underline"
        >
          {hrefLabel}
        </Link>
      )}
    </div>
  );
}

function Row({ children, to }: { children: React.ReactNode; to?: string }) {
  const cls =
    "group flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none";
  if (to) {
    return (
      <Link to={to} className={cls}>
        {children}
        <ChevronRight className="ms-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl-flip" />
      </Link>
    );
  }
  return <div className={cls}>{children}</div>;
}

function DashboardPage() {
  const { t } = useI18n();
  const [taskState, setTaskState] = useState<Task[]>(initialTasks);
  const [newOpen, setNewOpen] = useState(false);

  const toggleTask = (id: string) =>
    setTaskState((prev) => prev.map((tk) => (tk.id === id ? { ...tk, done: !tk.done } : tk)));

  const urgentTasks = taskState.filter((tk) => tk.due === "late" || tk.due === "today");

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1400px]">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-display text-4xl text-foreground md:text-5xl">
              {t("dashboard.title")}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground md:text-base">
              {t("dashboard.subtitle")}
            </p>
          </div>
          <Button
            onClick={() => setNewOpen(true)}
            className="bg-gold text-gold-foreground shadow-sm hover:bg-gold/90"
            size="lg"
          >
            <Plus className="me-2 h-4 w-4" /> {t("top.new")}
          </Button>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
          {/* Main column */}
          <div className="space-y-10">
            {/* Hearings */}
            <section aria-label={t("dashboard.hearings")}>
              <SectionHeader
                icon={<Calendar className="h-4 w-4" />}
                title={t("dashboard.hearings")}
                href="/calendrier"
                hrefLabel={t("dashboard.viewCalendar")}
              />
              <div className="divide-y divide-border rounded-lg border border-border bg-card">
                {hearings.length === 0 && (
                  <div className="px-4 py-6 text-sm text-muted-foreground">
                    {t("dashboard.empty.hearings")}
                  </div>
                )}
                {hearings.map((h) => (
                  <Row key={h.id} to={`/dossiers/${h.dossierRef}`}>
                    <div className="w-14 shrink-0 text-sm font-semibold tabular-nums text-foreground">
                      {h.time}
                    </div>
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-navy/5 text-navy">
                      {h.kind === "appointment" ? (
                        <UserRound className="h-4 w-4" />
                      ) : (
                        <Landmark className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">
                        {h.kind === "appointment"
                          ? t("dashboard.hearingType.appointment")
                          : t("dashboard.hearingType.hearing")}{" "}
                        — {h.court}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {t("dashboard.rowDossier", { ref: h.dossierRef, parties: h.title })}
                      </div>
                    </div>
                    <StatusChip
                      tone={h.status === "confirmed" ? "success" : "neutral"}
                      icon={<Clock className="h-3 w-3" />}
                    >
                      {h.status === "confirmed" ? t("status.confirmed") : t("status.scheduled")}
                    </StatusChip>
                  </Row>
                ))}
              </div>
            </section>

            {/* Deadlines */}
            <section aria-label={t("dashboard.deadlines")}>
              <SectionHeader
                icon={<AlarmClock className="h-4 w-4" />}
                title={t("dashboard.deadlines")}
                href="/taches"
                hrefLabel={t("dashboard.viewAll")}
              />
              <div className="divide-y divide-border rounded-lg border border-border bg-card">
                {deadlines.length === 0 && (
                  <div className="px-4 py-6 text-sm text-muted-foreground">
                    {t("dashboard.empty.deadlines")}
                  </div>
                )}
                {deadlines.map((d) => (
                  <Row key={d.id} to={`/dossiers/${d.dossierRef}`}>
                    <div
                      className={
                        "w-24 shrink-0 text-sm font-semibold " +
                        (d.status === "late" ? "text-destructive" : "text-warning")
                      }
                    >
                      {d.when}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">{d.label}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {t("dashboard.rowDossier", { ref: d.dossierRef, parties: d.parties })}
                      </div>
                    </div>
                    <StatusChip
                      tone={d.status === "late" ? "danger" : "warning"}
                      icon={
                        d.status === "late" ? (
                          <CircleAlert className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )
                      }
                    >
                      {d.status === "late" ? t("status.late") : t("status.due")}
                    </StatusChip>
                  </Row>
                ))}
              </div>
            </section>

            {/* Next actions (urgent tasks + planned) */}
            <section aria-label={t("dashboard.next")}>
              <SectionHeader
                icon={<ArrowRight className="h-4 w-4 rtl-flip" />}
                title={t("dashboard.next")}
                href="/taches"
                hrefLabel={t("dashboard.viewTasks")}
              />
              <div className="divide-y divide-border rounded-lg border border-border bg-card">
                {urgentTasks.length === 0 && nextActions.length === 0 && (
                  <div className="px-4 py-6 text-sm text-muted-foreground">
                    {t("dashboard.empty.next")}
                  </div>
                )}
                {urgentTasks.map((tk) => (
                  <label
                    key={tk.id}
                    className="flex cursor-pointer items-center gap-4 px-4 py-3.5 transition-colors hover:bg-accent/60"
                  >
                    <Checkbox
                      checked={tk.done}
                      onCheckedChange={() => toggleTask(tk.id)}
                      aria-label={tk.title}
                    />
                    <div className="min-w-0 flex-1">
                      <div
                        className={
                          "truncate text-sm font-medium " +
                          (tk.done ? "text-muted-foreground line-through" : "text-foreground")
                        }
                      >
                        {tk.title}
                        {tk.dossierRef && (
                          <span className="text-muted-foreground"> — {tk.dossierRef}</span>
                        )}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">{tk.detail}</div>
                    </div>
                    <StatusChip
                      tone={tk.due === "late" ? "danger" : "warning"}
                      icon={
                        tk.due === "late" ? (
                          <CircleAlert className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )
                      }
                    >
                      {tk.dueLabel}
                    </StatusChip>
                    <StatusChip
                      tone={
                        tk.priority === "high"
                          ? "danger"
                          : tk.priority === "medium"
                            ? "warning"
                            : "neutral"
                      }
                    >
                      {tk.priority === "high"
                        ? t("priority.high")
                        : tk.priority === "medium"
                          ? t("priority.medium")
                          : t("priority.low")}
                    </StatusChip>
                  </label>
                ))}
                {nextActions.map((a) => (
                  <Row key={a.id} to={`/dossiers/${a.dossierRef}`}>
                    <div className="w-24 shrink-0 text-sm font-semibold text-foreground">
                      {a.when}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">{a.label}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {t("dashboard.rowDossier", { ref: a.dossierRef, parties: a.parties })}
                      </div>
                    </div>
                    <StatusChip tone="neutral" icon={<CheckCircle2 className="h-3 w-3" />}>
                      {t("dashboard.planned")}
                    </StatusChip>
                  </Row>
                ))}
              </div>
            </section>
          </div>

          {/* Right column: recent */}
          <aside className="hidden xl:block">
            <SectionHeader
              icon={<Clock className="h-4 w-4" />}
              title={t("dashboard.recent")}
              href="/dossiers"
              hrefLabel={t("dashboard.viewAll")}
            />
            <div className="divide-y divide-border rounded-lg border border-border bg-card">
              {recentDossiers.map((r) => (
                <Row key={r.id} to={`/dossiers/${r.ref}`}>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-foreground">{r.ref}</div>
                    <div className="truncate text-xs italic text-muted-foreground">{r.parties}</div>
                  </div>
                  <div className="shrink-0 text-xs text-muted-foreground">{r.openedLabel}</div>
                </Row>
              ))}
            </div>
          </aside>
        </div>
      </div>
      <NewMenu open={newOpen} onOpenChange={setNewOpen} />
    </AppLayout>
  );
}
