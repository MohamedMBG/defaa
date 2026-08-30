import {
  CABINET_DEFAULT_TIME_ZONE,
  DEADLINE_PAGE_SIZE_DEFAULT,
  deadlineCancelSchema,
  deadlineCompleteSchema,
  deadlineRescheduleSchema,
  deadlineUrgency,
} from "@dossier-calm/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AlarmClock, AlertTriangle, CircleAlert, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { DeadlineDialog } from "@/components/deadline-dialog";
import { StatusChip } from "@/components/status-chip";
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
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  cancelDeadline,
  completeDeadline,
  listDossierDeadlines,
  rescheduleDeadline,
  verifyDeadline,
  type DeadlineSummary,
} from "@/lib/api/deadlines";
import { ApiError, fieldMessageKeyFor, messageKeyFor } from "@/lib/api/errors";
import { formatZonedDate, formatZonedTime } from "@/lib/calendar-week";
import { deadlineKindKey, deadlineStateKey, deadlineUrgencyTone } from "@/lib/deadline-labels";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

/**
 * الآجال inside one file, with the lifecycle the API actually exposes.
 *
 * Each state change is its own audited operation rather than a field edit:
 * completion records how the period was met, cancellation demands a reason
 * because it is the only removal there is, rescheduling demands one because no
 * column preserves the previous date, and verification is a second member
 * confirming a critical date and can never be repeated (AGENTS.md §2).
 */
type PendingAction = "complete" | "cancel" | "reschedule";

interface ActionState {
  action: PendingAction;
  deadline: DeadlineSummary;
}

function toLocalInputValue(value: Date): string {
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function DeadlinesPanel({ dossierId }: { dossierId: string }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const canView = can("deadline.view");
  const canManage = can("deadline.manage");
  const canVerify = can("deadline.verify");

  // Fixed for the render pass: urgency must not change between the chip and the
  // row it sits on.
  const [now] = useState(() => new Date());
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<DeadlineSummary | null>(null);
  const [pending, setPending] = useState<ActionState | null>(null);

  const query = useQuery({
    queryKey: ["deadlines", "dossier", dossierId] as const,
    queryFn: ({ signal }) =>
      listDossierDeadlines(dossierId, { page: 1, pageSize: DEADLINE_PAGE_SIZE_DEFAULT }, signal),
    enabled: canView,
  });

  const verify = useMutation({
    mutationFn: (id: string) => verifyDeadline(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["deadlines"] });
      toast.success(t("deadline.verify.success"));
    },
    onError: (error) => toast.error(t(errorKey(error))),
  });

  const deadlines = query.data?.items ?? [];

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("dossier.tab.deadlines")}
        </h3>
        {canManage && (
          <Button
            size="sm"
            className="bg-teal text-teal-foreground hover:bg-teal/90"
            onClick={() => setCreateOpen(true)}
          >
            <AlarmClock className="me-1.5 h-4 w-4" aria-hidden /> {t("deadline.action.new")}
          </Button>
        )}
      </div>

      {!canView && (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {t("deadline.unauthorized")}
        </p>
      )}

      {canView && query.isPending && (
        <div className="space-y-3 p-4" aria-label={t("deadline.list.loading")}>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      )}

      {canView && query.isError && (
        <div className="px-4 py-10 text-center">
          <AlertTriangle className="mx-auto h-6 w-6 text-destructive" aria-hidden />
          <p className="mt-3 text-sm text-foreground">
            {query.error instanceof ApiError && query.error.code === "AUTHORIZATION_DENIED"
              ? t("deadline.unauthorized")
              : t("deadline.list.error")}
          </p>
          <Button variant="outline" size="sm" className="mt-4" onClick={() => query.refetch()}>
            {t("calendar.retry")}
          </Button>
        </div>
      )}

      {canView && query.isSuccess && deadlines.length === 0 && (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {t("deadline.list.empty")}
        </p>
      )}

      {canView && deadlines.length > 0 && (
        <ul className="divide-y divide-border">
          {deadlines.map((deadline) => {
            const urgency = deadlineUrgency(deadline, now, CABINET_DEFAULT_TIME_ZONE);
            const settled = deadline.status !== "PENDING";
            return (
              <li key={deadline.id} className="px-4 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusChip
                        tone={deadlineUrgencyTone(urgency)}
                        icon={
                          urgency === "OVERDUE" ? (
                            <CircleAlert className="h-3 w-3" aria-hidden />
                          ) : undefined
                        }
                      >
                        {t(deadlineStateKey(deadline.status, urgency))}
                      </StatusChip>
                      {deadline.isCritical && (
                        <StatusChip tone="danger">{t("deadline.critical")}</StatusChip>
                      )}
                      {deadline.verifiedAt && (
                        <StatusChip
                          tone="success"
                          icon={<ShieldCheck className="h-3 w-3" aria-hidden />}
                        >
                          {t("deadline.verified")}
                        </StatusChip>
                      )}
                      <span className="text-sm font-medium text-foreground">{deadline.title}</span>
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {t(deadlineKindKey(deadline.kind))} · {formatZonedDate(deadline.dueAt)} —{" "}
                      {formatZonedTime(deadline.dueAt)}
                    </div>
                    {deadline.cancelReason && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t("deadline.cancelReason")}: {deadline.cancelReason}
                      </p>
                    )}
                    {deadline.notes && (
                      <p className="mt-2 text-sm text-foreground">{deadline.notes}</p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap gap-2">
                    {canVerify && !settled && !deadline.verifiedAt && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={verify.isPending}
                        onClick={() => verify.mutate(deadline.id)}
                      >
                        {t("deadline.action.verify")}
                      </Button>
                    )}
                    {canManage && !settled && (
                      <>
                        <Button variant="outline" size="sm" onClick={() => setEditing(deadline)}>
                          {t("common.edit")}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setPending({ action: "reschedule", deadline })}
                        >
                          {t("deadline.action.reschedule")}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setPending({ action: "cancel", deadline })}
                        >
                          {t("deadline.action.cancel")}
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => setPending({ action: "complete", deadline })}
                        >
                          {t("deadline.action.complete")}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {canManage && (
        <DeadlineDialog open={createOpen} onOpenChange={setCreateOpen} dossierId={dossierId} />
      )}
      {canManage && editing && (
        <DeadlineDialog
          open={editing !== null}
          onOpenChange={(open) => !open && setEditing(null)}
          dossierId={dossierId}
          deadline={editing}
        />
      )}
      {canManage && pending && (
        <DeadlineActionDialog state={pending} onClose={() => setPending(null)} />
      )}
    </section>
  );
}

function errorKey(error: unknown): string {
  if (!(error instanceof ApiError)) return "api.error.network";
  return fieldMessageKeyFor(error) ?? messageKeyFor(error);
}

/**
 * Completion, cancellation, and rescheduling share one dialog because they share
 * one shape: a decision plus the sentence that justifies it. What differs is
 * whether that sentence is required — it is for the two that end or move a legal
 * period, and optional for the one that records the work as done.
 */
function DeadlineActionDialog({ state, onClose }: { state: ActionState; onClose: () => void }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { action, deadline } = state;

  const [text, setText] = useState("");
  const [dueAt, setDueAt] = useState(() => toLocalInputValue(deadline.dueAt));

  const mutation = useMutation({
    mutationFn: async (): Promise<void> => {
      if (action === "complete") {
        const parsed = deadlineCompleteSchema.parse(text.trim() ? { note: text.trim() } : {});
        await completeDeadline(deadline.id, parsed);
        return;
      }
      if (action === "cancel") {
        const parsed = deadlineCancelSchema.parse({ reason: text.trim() });
        await cancelDeadline(deadline.id, parsed);
        return;
      }
      const parsed = deadlineRescheduleSchema.parse({
        dueAt: new Date(dueAt),
        reason: text.trim(),
      });
      await rescheduleDeadline(deadline.id, parsed);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["deadlines"] });
      toast.success(t(`deadline.${action}.success`));
      onClose();
    },
    onError: (error) => toast.error(t(errorKey(error))),
  });

  const reasonRequired = action !== "complete";
  const canSubmit = !reasonRequired || text.trim().length >= 3;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t(`deadline.${action}.title`)}</DialogTitle>
          <DialogDescription>{t(`deadline.${action}.description`)}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <p className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
            {deadline.title} · {formatZonedDate(deadline.dueAt)}
          </p>

          {action === "reschedule" && (
            <div className="space-y-1.5">
              <Label htmlFor="deadline-new-due-at">{t("deadline.reschedule.newDate")}</Label>
              <Input
                id="deadline-new-due-at"
                type="datetime-local"
                value={dueAt}
                onChange={(event) => setDueAt(event.target.value)}
                required
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="deadline-action-text">
              {t(reasonRequired ? "deadline.field.reason" : "deadline.field.note")}
            </Label>
            <Textarea
              id="deadline-action-text"
              rows={3}
              maxLength={500}
              value={text}
              onChange={(event) => setText(event.target.value)}
              required={reasonRequired}
            />
            <p className="text-xs text-muted-foreground">
              {t(reasonRequired ? "deadline.field.reason.hint" : "deadline.field.note.hint")}
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>
            {t("common.cancel")}
          </Button>
          <Button disabled={!canSubmit || mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {t("common.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
