import { createFileRoute } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusChip } from "@/components/status-chip";
import { useI18n } from "@/lib/i18n";
import { tasks as seed, team, type Task } from "@/lib/mock-data";
import { useMemo, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CircleAlert, Clock, CalendarClock } from "lucide-react";

export const Route = createFileRoute("/taches")({
  head: () => ({
    meta: [
      { title: "Tâches — Cabinet Al Fajr" },
      {
        name: "description",
        content: "Suivi des tâches en retard, du jour et à venir, par membre de l’équipe.",
      },
      { property: "og:title", content: "Tâches — Cabinet Al Fajr" },
      { property: "og:description", content: "Ce qui doit être fait, par vous ou par l’équipe." },
    ],
  }),
  component: TasksPage,
});

function TasksPage() {
  const { t } = useI18n();
  const [list, setList] = useState<Task[]>(seed);
  const [assignee, setAssignee] = useState("all");

  const filtered = useMemo(
    () => (assignee === "all" ? list : list.filter((tk) => tk.assignee === assignee)),
    [list, assignee],
  );
  const groups = {
    late: filtered.filter((tk) => tk.due === "late"),
    today: filtered.filter((tk) => tk.due === "today"),
    upcoming: filtered.filter((tk) => tk.due === "upcoming"),
  };

  const toggle = (id: string) =>
    setList((prev) => prev.map((tk) => (tk.id === id ? { ...tk, done: !tk.done } : tk)));

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1200px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-display text-3xl text-foreground md:text-4xl">
              {t("tasks.title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("tasks.subtitle")}</p>
          </div>
          <div className="w-56">
            <Select value={assignee} onValueChange={setAssignee}>
              <SelectTrigger className="bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("tasks.filter.all")}</SelectItem>
                {team.map((m) => (
                  <SelectItem key={m.id} value={m.name}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="mt-8 space-y-8">
          <Group
            title={t("tasks.group.late")}
            icon={<CircleAlert className="h-4 w-4 text-destructive" />}
            tasks={groups.late}
            toggle={toggle}
          />
          <Group
            title={t("tasks.group.today")}
            icon={<Clock className="h-4 w-4 text-warning" />}
            tasks={groups.today}
            toggle={toggle}
          />
          <Group
            title={t("tasks.group.upcoming")}
            icon={<CalendarClock className="h-4 w-4 text-muted-foreground" />}
            tasks={groups.upcoming}
            toggle={toggle}
          />
        </div>
      </div>
    </AppLayout>
  );
}

function Group({
  title,
  icon,
  tasks,
  toggle,
}: {
  title: string;
  icon: React.ReactNode;
  tasks: Task[];
  toggle: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <section>
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        {icon} {title} <span className="text-muted-foreground/60">· {tasks.length}</span>
      </h2>
      <div className="divide-y divide-border rounded-lg border border-border bg-card">
        {tasks.length === 0 && (
          <div className="px-4 py-6 text-sm text-muted-foreground">{t("tasks.empty")}</div>
        )}
        {tasks.map((tk) => (
          <label
            key={tk.id}
            className="flex cursor-pointer items-center gap-4 px-4 py-3 hover:bg-accent/60"
          >
            <Checkbox checked={tk.done} onCheckedChange={() => toggle(tk.id)} />
            <div className="min-w-0 flex-1">
              <div
                className={
                  "text-sm font-medium " +
                  (tk.done ? "text-muted-foreground line-through" : "text-foreground")
                }
              >
                {tk.title}
                {tk.dossierRef && (
                  <span className="ms-2 font-mono text-xs text-muted-foreground">
                    {tk.dossierRef}
                  </span>
                )}
              </div>
              <div className="text-xs text-muted-foreground">{tk.detail}</div>
            </div>
            <span className="hidden text-xs text-muted-foreground md:inline">{tk.assignee}</span>
            <StatusChip
              tone={
                tk.priority === "high" ? "danger" : tk.priority === "medium" ? "warning" : "neutral"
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
      </div>
    </section>
  );
}
