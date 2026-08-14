import { createFileRoute, Link } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { StatusChip } from "@/components/status-chip";
import { useI18n } from "@/lib/i18n";
import { hearings, deadlines, nextActions } from "@/lib/mock-data";
import { useState } from "react";
import { Landmark, AlarmClock, ArrowRight } from "lucide-react";

export const Route = createFileRoute("/calendrier")({
  head: () => ({
    meta: [
      { title: "الجلسات والمواعيد — مكتب الفجر" },
      { name: "description", content: "متابعة الجلسات والآجال والمواعيد القادمة." },
      { property: "og:title", content: "الجلسات والمواعيد — مكتب الفجر" },
      {
        property: "og:description",
        content: "عرض أسبوعي وعرض قائمة لمواعيد المكتب.",
      },
    ],
  }),
  component: CalendarPage,
});

const WEEK = [
  { day: "tue", date: "28", active: true },
  { day: "wed", date: "29" },
  { day: "thu", date: "30" },
  { day: "fri", date: "31" },
  { day: "sat", date: "01" },
  { day: "sun", date: "02" },
  { day: "mon", date: "03" },
];

function CalendarPage() {
  const { t } = useI18n();
  const [view, setView] = useState<"week" | "list">("week");

  const allEvents = [
    ...hearings.map((h) => ({
      id: h.id,
      when: "28 يوليوز · " + h.time,
      title: h.title,
      sub: h.court,
      tone: "navy" as const,
      icon: <Landmark className="h-4 w-4" />,
      ref: h.dossierRef,
    })),
    ...deadlines.map((d) => ({
      id: d.id,
      when: d.when,
      title: d.label,
      sub: d.parties,
      tone: d.status === "late" ? ("danger" as const) : ("warning" as const),
      icon: <AlarmClock className="h-4 w-4" />,
      ref: d.dossierRef,
    })),
    ...nextActions.map((a) => ({
      id: a.id,
      when: a.when,
      title: a.label,
      sub: a.parties,
      tone: "gold" as const,
      icon: <ArrowRight className="h-4 w-4 rtl-flip" />,
      ref: a.dossierRef,
    })),
  ];

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1400px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-display text-3xl text-foreground md:text-4xl">
              {t("calendar.title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("calendar.subtitle")}</p>
          </div>
          <div className="flex items-center gap-1 rounded-md border border-border bg-card p-1">
            {(["week", "list"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={
                  "rounded px-3 py-1.5 text-xs font-medium transition-colors " +
                  (view === v
                    ? "bg-navy text-navy-foreground"
                    : "text-muted-foreground hover:text-foreground")
                }
              >
                {v === "week" ? t("calendar.view.week") : t("calendar.view.list")}
              </button>
            ))}
          </div>
        </div>

        {view === "week" ? (
          <div className="mt-6 overflow-hidden rounded-lg border border-border bg-card">
            <div className="grid grid-cols-7 divide-x divide-border border-b border-border bg-surface">
              {WEEK.map((d) => (
                <div
                  key={d.date}
                  className={"px-3 py-3 text-center " + (d.active ? "bg-gold/10" : "")}
                >
                  <div className="text-xs uppercase tracking-wider text-muted-foreground">
                    {t("calendar.day." + d.day)}
                  </div>
                  <div
                    className={
                      "mt-1 text-lg font-semibold " +
                      (d.active ? "text-gold-foreground" : "text-foreground")
                    }
                  >
                    {d.date}
                  </div>
                </div>
              ))}
            </div>
            <div className="grid min-h-[300px] grid-cols-7 divide-x divide-border">
              {WEEK.map((d, i) => (
                <div key={d.date} className="space-y-2 p-2">
                  {i === 0 &&
                    hearings.map((h) => (
                      <Link
                        key={h.id}
                        to="/dossiers/$id"
                        params={{ id: h.dossierRef }}
                        className="block rounded-md border border-navy/20 bg-navy/5 p-2 text-xs hover:bg-navy/10"
                      >
                        <div className="font-semibold text-navy">{h.time}</div>
                        <div className="mt-0.5 truncate text-foreground">{h.title}</div>
                      </Link>
                    ))}
                  {i === 2 && (
                    <div className="rounded-md border border-warning/30 bg-warning/10 p-2 text-xs">
                      <div className="font-semibold text-warning">{t("calendar.tag.deadline")}</div>
                      <div className="text-foreground">{t("dossier.overview.deadlineExtra")}</div>
                    </div>
                  )}
                  {i === 4 && (
                    <div className="rounded-md border border-gold/30 bg-gold/10 p-2 text-xs">
                      <div className="font-semibold text-gold-foreground">
                        {t("calendar.tag.action")}
                      </div>
                      <div className="text-foreground">{nextActions[0].label}</div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-6 divide-y divide-border rounded-lg border border-border bg-card">
            {allEvents.length === 0 && (
              <div className="px-4 py-6 text-sm text-muted-foreground">{t("calendar.empty")}</div>
            )}
            {allEvents.map((e) => (
              <Link
                key={e.id}
                to="/dossiers/$id"
                params={{ id: e.ref }}
                className="flex items-center gap-4 px-4 py-3.5 hover:bg-accent/60"
              >
                <div className="w-28 shrink-0 text-sm font-semibold text-foreground">{e.when}</div>
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-navy/5 text-navy">
                  {e.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-foreground">{e.title}</div>
                  <div className="truncate text-xs text-muted-foreground">{e.sub}</div>
                </div>
                <StatusChip tone={e.tone}>{e.ref}</StatusChip>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
