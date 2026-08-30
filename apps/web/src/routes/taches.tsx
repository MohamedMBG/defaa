import { taskUrgency, type TaskStatus, type TaskUrgency } from "@dossier-calm/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarClock, CircleAlert, Clock, Loader2, Plus, ShieldAlert } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { AppLayout } from "@/components/app-layout";
import { TaskDialog } from "@/components/task-dialog";
import { TaskRowActions } from "@/components/task-row-actions";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/hooks/use-session";
import { DOSSIER_PAGE_SIZE_DEFAULT, listDossiers } from "@/lib/api/dossiers";
import { ApiError, fieldMessageKeyFor, messageKeyFor } from "@/lib/api/errors";
import { completeTask, listTasks, TASK_PAGE_SIZE_DEFAULT, type TaskSummary } from "@/lib/api/tasks";
import { CABINET_DEFAULT_TIME_ZONE, formatZonedDate } from "@/lib/calendar-week";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

export const Route = createFileRoute("/taches")({
  head: () => ({
    meta: [
      { title: "المهام — موكل" },
      { name: "description", content: "تنظيم ومتابعة مهام المكتب." },
    ],
  }),
  component: TasksPage,
});

const GROUPS: Array<{ urgency: TaskUrgency; key: string; icon: ReactNode }> = [
  {
    urgency: "OVERDUE",
    key: "tasks.group.late",
    icon: <CircleAlert className="h-4 w-4 text-destructive" />,
  },
  {
    urgency: "DUE_TODAY",
    key: "tasks.group.today",
    icon: <Clock className="h-4 w-4 text-warning" />,
  },
  {
    urgency: "UPCOMING",
    key: "tasks.group.upcoming",
    icon: <CalendarClock className="h-4 w-4 text-muted-foreground" />,
  },
];

function priorityTone(priority: TaskSummary["priority"]): "danger" | "warning" | "neutral" {
  return priority === "HIGH" ? "danger" : priority === "MEDIUM" ? "warning" : "neutral";
}

function TasksPage() {
  const { t } = useI18n();
  const { identity } = useSession();
  const queryClient = useQueryClient();
  const canView = can("task.view");
  const canComplete = can("task.complete");
  const canManage = can("task.manage");
  const [assignee, setAssignee] = useState<"all" | "mine">("all");
  const [status, setStatus] = useState<TaskStatus>("PENDING");
  const [createOpen, setCreateOpen] = useState(false);
  const now = useMemo(() => new Date(), []);

  const taskQuery = useQuery({
    queryKey: ["tasks", { assignee, status }],
    queryFn: ({ signal }) =>
      listTasks(
        {
          status,
          assignedMembershipId: assignee === "mine" ? identity?.membership.id : undefined,
          page: 1,
          pageSize: TASK_PAGE_SIZE_DEFAULT,
        },
        signal,
      ),
    enabled: canView,
  });

  const dossiers = useQuery({
    queryKey: ["dossiers", "task-labels"],
    queryFn: ({ signal }) =>
      listDossiers({ includeArchived: true, page: 1, pageSize: DOSSIER_PAGE_SIZE_DEFAULT }, signal),
    enabled: canView && (taskQuery.data?.items.length ?? 0) > 0,
    staleTime: 60_000,
  });

  const refs = useMemo(
    () =>
      new Map(
        (dossiers.data?.items ?? []).map((dossier) => [dossier.id, dossier.internalReference]),
      ),
    [dossiers.data],
  );

  const completeMutation = useMutation({
    mutationFn: (id: string) => completeTask(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      toast.success(t("tasks.complete.success"));
    },
    onError: (error) =>
      toast.error(
        t(
          error instanceof ApiError
            ? (fieldMessageKeyFor(error) ?? messageKeyFor(error))
            : "api.error.network",
        ),
      ),
  });

  const groups = useMemo(() => {
    const result = new Map<TaskUrgency, TaskSummary[]>();
    for (const task of taskQuery.data?.items ?? []) {
      const urgency = taskUrgency(task, now, CABINET_DEFAULT_TIME_ZONE);
      result.set(urgency, [...(result.get(urgency) ?? []), task]);
    }
    return result;
  }, [taskQuery.data, now]);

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
          {canManage && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden />
              {t("tasks.create.title")}
            </Button>
          )}
        </div>

        {!canView ? (
          <div className="mt-8 flex items-center gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm">
            <ShieldAlert className="h-4 w-4 text-warning" aria-hidden />
            {t("tasks.denied")}
          </div>
        ) : (
          <>
            <div className="mt-6 flex flex-wrap gap-3">
              <Select value={status} onValueChange={(value) => setStatus(value as TaskStatus)}>
                <SelectTrigger className="w-48 bg-card" aria-label={t("tasks.filter.status")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PENDING">{t("tasks.status.PENDING")}</SelectItem>
                  <SelectItem value="COMPLETED">{t("tasks.status.COMPLETED")}</SelectItem>
                  <SelectItem value="CANCELLED">{t("tasks.status.CANCELLED")}</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={assignee}
                onValueChange={(value) => setAssignee(value as "all" | "mine")}
              >
                <SelectTrigger className="w-48 bg-card" aria-label={t("tasks.filter.assignee")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("tasks.filter.all")}</SelectItem>
                  <SelectItem value="mine">{t("tasks.filter.mine")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {taskQuery.isPending ? (
              <div className="mt-8 space-y-3" aria-label={t("tasks.loading")}>
                {[1, 2, 3].map((item) => (
                  <Skeleton key={item} className="h-16 w-full" />
                ))}
              </div>
            ) : taskQuery.isError ? (
              <div className="mt-8 rounded-lg border border-destructive/30 bg-destructive/5 p-5 text-sm">
                <p>{t("tasks.error.load")}</p>
                <Button className="mt-3" variant="outline" onClick={() => taskQuery.refetch()}>
                  {t("calendar.retry")}
                </Button>
              </div>
            ) : status === "PENDING" ? (
              <div className="mt-8 space-y-8">
                {GROUPS.map((group) => (
                  <TaskGroup
                    key={group.urgency}
                    title={t(group.key)}
                    icon={group.icon}
                    tasks={groups.get(group.urgency) ?? []}
                    refs={refs}
                    canComplete={canComplete}
                    completingId={
                      completeMutation.isPending ? completeMutation.variables : undefined
                    }
                    onComplete={(id) => completeMutation.mutate(id)}
                  />
                ))}
              </div>
            ) : (
              <div className="mt-8">
                <TaskGroup
                  title={t(`tasks.status.${status}`)}
                  icon={<CalendarClock className="h-4 w-4 text-muted-foreground" />}
                  tasks={taskQuery.data?.items ?? []}
                  refs={refs}
                  canComplete={false}
                  onComplete={() => undefined}
                />
              </div>
            )}

            {(taskQuery.data?.total ?? 0) > TASK_PAGE_SIZE_DEFAULT && (
              <p className="mt-6 text-xs text-muted-foreground">
                {t("tasks.truncated", {
                  shown: TASK_PAGE_SIZE_DEFAULT,
                  total: taskQuery.data?.total ?? 0,
                })}
              </p>
            )}
          </>
        )}
      </div>
      {canManage && <TaskDialog open={createOpen} onOpenChange={setCreateOpen} />}
    </AppLayout>
  );
}

function TaskGroup({
  title,
  icon,
  tasks,
  refs,
  canComplete,
  completingId,
  onComplete,
}: {
  title: string;
  icon: ReactNode;
  tasks: TaskSummary[];
  refs: Map<string, string>;
  canComplete: boolean;
  completingId?: string;
  onComplete: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <section>
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted-foreground">
        {icon} {title} <span className="text-muted-foreground/60">· {tasks.length}</span>
      </h2>
      <div className="divide-y divide-border rounded-lg border border-border bg-card">
        {tasks.length === 0 && (
          <div className="px-4 py-6 text-sm text-muted-foreground">{t("tasks.empty")}</div>
        )}
        {tasks.map((task) => (
          <div key={task.id} className="flex items-center gap-4 px-4 py-3">
            {canComplete ? (
              completingId === task.id ? (
                <Loader2
                  className="h-4 w-4 animate-spin text-muted-foreground"
                  aria-label={t("tasks.completing")}
                />
              ) : (
                <Checkbox
                  checked={false}
                  onCheckedChange={(checked) => checked === true && onComplete(task.id)}
                  aria-label={t("tasks.complete", { title: task.title })}
                />
              )
            ) : (
              <Checkbox checked={task.status === "COMPLETED"} disabled aria-hidden />
            )}
            <div className="min-w-0 flex-1">
              <Link
                to="/dossiers/$id"
                params={{ id: task.dossierId }}
                className="font-medium text-foreground hover:underline"
              >
                {task.title}
              </Link>
              <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                <span>{formatZonedDate(task.dueAt)}</span>
                {refs.get(task.dossierId) && <span dir="ltr">{refs.get(task.dossierId)}</span>}
              </div>
            </div>
            <StatusChip tone={priorityTone(task.priority)}>
              {t(`priority.${task.priority.toLowerCase()}`)}
            </StatusChip>
            <TaskRowActions task={task} />
          </div>
        ))}
      </div>
    </section>
  );
}
