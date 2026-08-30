import { taskCancelSchema, taskReopenSchema } from "@dossier-calm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { TaskDialog } from "@/components/task-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cancelTask, reopenTask, type TaskSummary } from "@/lib/api/tasks";
import { ApiError, fieldMessageKeyFor, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

/**
 * The lifecycle controls one task row offers, beside the completion checkbox the
 * list already renders.
 *
 * Cancellation and reopening both demand a reason: a task that disappeared or
 * came back with no explanation is exactly the silent rewrite of responsibility
 * history the API refuses (AGENTS.md §10). Correcting the task itself is a
 * different operation and cannot reach `status` at all.
 *
 * Which controls appear follows the task's own state — a settled task is not
 * editable, and only a COMPLETED one can be reopened, which the API enforces
 * with `TASK_NOT_COMPLETED`.
 */
type ReasonAction = "cancel" | "reopen";

export function TaskRowActions({ task }: { task: TaskSummary }) {
  const { t } = useI18n();
  const canManage = can("task.manage");
  const [editing, setEditing] = useState(false);
  const [reasonFor, setReasonFor] = useState<ReasonAction | null>(null);

  if (!canManage) return null;

  const isPending = task.status === "PENDING";
  const isCompleted = task.status === "COMPLETED";

  return (
    <div className="flex shrink-0 flex-wrap gap-2">
      {isPending && (
        <>
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            {t("common.edit")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setReasonFor("cancel")}>
            {t("tasks.action.cancel")}
          </Button>
        </>
      )}
      {isCompleted && (
        <Button variant="outline" size="sm" onClick={() => setReasonFor("reopen")}>
          {t("tasks.action.reopen")}
        </Button>
      )}

      {editing && (
        <TaskDialog
          open={editing}
          onOpenChange={(open) => !open && setEditing(false)}
          dossierId={task.dossierId}
          task={task}
        />
      )}
      {reasonFor && (
        <TaskReasonDialog action={reasonFor} task={task} onClose={() => setReasonFor(null)} />
      )}
    </div>
  );
}

function TaskReasonDialog({
  action,
  task,
  onClose,
}: {
  action: ReasonAction;
  task: TaskSummary;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");

  const mutation = useMutation({
    mutationFn: async (): Promise<void> => {
      if (action === "cancel") {
        await cancelTask(task.id, taskCancelSchema.parse({ reason: reason.trim() }));
        return;
      }
      await reopenTask(task.id, taskReopenSchema.parse({ reason: reason.trim() }));
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      toast.success(t(`tasks.${action}.success`));
      onClose();
    },
    onError: (error) => {
      toast.error(
        t(
          error instanceof ApiError
            ? (fieldMessageKeyFor(error) ?? messageKeyFor(error))
            : "api.error.network",
        ),
      );
    },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t(`tasks.${action}.title`)}</DialogTitle>
          <DialogDescription>{t(`tasks.${action}.description`)}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <p className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
            {task.title}
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="task-reason">{t("tasks.field.reason")}</Label>
            <Textarea
              id="task-reason"
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
            />
            <p className="text-xs text-muted-foreground">{t("tasks.field.reason.hint")}</p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>
            {t("common.cancel")}
          </Button>
          <Button
            disabled={reason.trim().length < 3 || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {t("common.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
