import { taskCreateSchema, taskUpdateSchema, type TaskPriority } from "@defaa/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DateTimeInput } from "@/components/date-time-input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { createTask, updateTask, type TaskSummary } from "@/lib/api/tasks";
import { listMemberships } from "@/lib/api/team";
import { DOSSIER_PAGE_SIZE_DEFAULT, listDossiers } from "@/lib/api/dossiers";
import { ApiError, fieldMessageKeyFor, messageKeyFor } from "@/lib/api/errors";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useI18n } from "@/lib/i18n";

/**
 * Adds a task, or corrects a pending one.
 *
 * Both halves are the same form because they collect the same facts. The
 * lifecycle is not among them: completion, cancellation, and reopening each
 * have one audited writer server-side, and `taskUpdateSchema` cannot reach
 * `status` — a form that could would rewrite responsibility history silently.
 */
interface TaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fixed when opened from a file; omitted elsewhere, which asks for one. */
  dossierId?: string;
  /** Present in edit mode. Only a `PENDING` task may be edited. */
  task?: TaskSummary;
}

/** The assignee value that means "the file's team owns it". */
const TEAM_OWNED = "__team__";

function toLocalInputValue(value: Date): string {
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function initialDueValue(): string {
  const value = new Date(Date.now() + 24 * 60 * 60 * 1000);
  value.setMinutes(0, 0, 0);
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function TaskDialog({ open, onOpenChange, dossierId, task }: TaskDialogProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const isEdit = task !== undefined;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("MEDIUM");
  const [dueAt, setDueAt] = useState(initialDueValue);
  const [assignee, setAssignee] = useState<string>(TEAM_OWNED);
  const [selectedDossierId, setSelectedDossierId] = useState(dossierId ?? "");
  const [dossierSearch, setDossierSearch] = useState("");
  const debouncedSearch = useDebouncedValue(dossierSearch.trim());

  // Re-seed on open so a reopened form never shows the previous task's values.
  useEffect(() => {
    if (!open) return;
    if (task) {
      setTitle(task.title);
      setDescription(task.description ?? "");
      setPriority(task.priority);
      setDueAt(toLocalInputValue(task.dueAt));
      setAssignee(task.assignedMembershipId ?? TEAM_OWNED);
      setSelectedDossierId(task.dossierId);
      return;
    }
    setTitle("");
    setDescription("");
    setPriority("MEDIUM");
    setDueAt(initialDueValue());
    setAssignee(TEAM_OWNED);
    setSelectedDossierId(dossierId ?? "");
  }, [open, task, dossierId]);

  const dossiers = useQuery({
    queryKey: ["dossiers", "task-picker", debouncedSearch],
    queryFn: ({ signal }) =>
      listDossiers(
        {
          search: debouncedSearch || undefined,
          page: 1,
          pageSize: DOSSIER_PAGE_SIZE_DEFAULT,
        },
        signal,
      ),
    enabled: open && !dossierId && !isEdit,
    staleTime: 30_000,
  });

  // Only an active member may hold a task; the API refuses the rest with
  // ASSIGNEE_NOT_ACTIVE, so the picker offers exactly the set it accepts.
  const members = useQuery({
    queryKey: ["team", "memberships"] as const,
    queryFn: ({ signal }) => listMemberships(signal),
    enabled: open,
    staleTime: 30_000,
  });
  const activeMembers = (members.data ?? []).filter((member) => member.status === "ACTIVE");

  const mutation = useMutation({
    mutationFn: async (): Promise<void> => {
      const trimmedDescription = description.trim();

      if (task) {
        const parsed = taskUpdateSchema.parse({
          title: title.trim(),
          // Explicit null clears the description; the two are different requests.
          description: trimmedDescription || null,
          priority,
          dueAt: new Date(dueAt),
          assignedMembershipId: assignee === TEAM_OWNED ? null : assignee,
        });
        await updateTask(task.id, parsed);
        return;
      }

      const parsed = taskCreateSchema.parse({
        title: title.trim(),
        description: trimmedDescription || undefined,
        priority,
        dueAt: new Date(dueAt),
        ...(assignee === TEAM_OWNED ? {} : { assignedMembershipId: assignee }),
      });
      await createTask({ dossierId: dossierId ?? selectedDossierId, ...parsed });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      toast.success(t(isEdit ? "tasks.update.success" : "tasks.create.success"));
      onOpenChange(false);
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

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    const targetDossierId = task?.dossierId ?? dossierId ?? selectedDossierId;
    const parsed = taskCreateSchema.safeParse({
      title: title.trim(),
      description: description.trim() || undefined,
      priority,
      dueAt: dueAt ? new Date(dueAt) : undefined,
    });
    if (!targetDossierId || !parsed.success) {
      toast.error(t("tasks.create.invalid"));
      return;
    }
    mutation.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{t(isEdit ? "tasks.edit.title" : "tasks.create.title")}</DialogTitle>
            <DialogDescription>
              {t(isEdit ? "tasks.edit.description" : "tasks.create.description")}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-5 space-y-4">
            {!dossierId && !isEdit && (
              <div className="space-y-2">
                <Label htmlFor="task-dossier-search" required>
                  {t("tasks.field.dossier")}
                </Label>
                <Input
                  id="task-dossier-search"
                  value={dossierSearch}
                  onChange={(event) => setDossierSearch(event.target.value)}
                  placeholder={t("tasks.dossier.search")}
                />
                <Select value={selectedDossierId} onValueChange={setSelectedDossierId}>
                  <SelectTrigger aria-label={t("tasks.field.dossier")} aria-required="true">
                    <SelectValue placeholder={t("tasks.dossier.select")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(dossiers.data?.items ?? []).map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        <span dir="auto">
                          {item.internalReference} — {item.title}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {dossiers.isError && (
                  <p className="text-xs text-destructive">{t("tasks.dossier.error")}</p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="task-title" required>
                {t("tasks.field.title")}
              </Label>
              <Input
                id="task-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={300}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="task-description">{t("tasks.field.description")}</Label>
              <Textarea
                id="task-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={2000}
                rows={3}
              />
            </div>

            <div className="space-y-2">
              <Label>{t("tasks.field.assignee")}</Label>
              <Select value={assignee} onValueChange={setAssignee}>
                <SelectTrigger aria-label={t("tasks.field.assignee")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TEAM_OWNED}>{t("tasks.assignee.team")}</SelectItem>
                  {activeMembers.map((member) => (
                    <SelectItem key={member.id} value={member.id}>
                      {member.displayName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="task-due-at" required>
                  {t("tasks.field.dueAt")}
                </Label>
                <DateTimeInput
                  id="task-due-at"
                  type="datetime-local"
                  value={dueAt}
                  onChange={setDueAt}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label>{t("tasks.field.priority")}</Label>
                <Select
                  value={priority}
                  onValueChange={(value) => setPriority(value as TaskPriority)}
                >
                  <SelectTrigger aria-label={t("tasks.field.priority")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="HIGH">{t("priority.high")}</SelectItem>
                    <SelectItem value="MEDIUM">{t("priority.medium")}</SelectItem>
                    <SelectItem value="LOW">{t("priority.low")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <DialogFooter className="mt-6">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {t(isEdit ? "common.save" : "tasks.create.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
