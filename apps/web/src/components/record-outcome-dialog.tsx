import {
  HEARING_RESULT_STATUSES,
  hearingResultSchema,
  type HearingResultStatus,
} from "@defaa/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { recordHearingResult, type HearingSummary } from "@/lib/api/hearings";
import { ApiError, fieldMessageKeyFor, messageKeyFor } from "@/lib/api/errors";
import { formatZonedDate, formatZonedTime } from "@/lib/calendar-week";
import { hearingStatusKey } from "@/lib/hearing-labels";
import { useI18n } from "@/lib/i18n";

/**
 * The post-hearing workflow (AGENTS.md §4): what happened is collected once and,
 * on confirmation, `POST /hearings/:id/result` settles the sitting, schedules
 * the follow-up, and updates the dossier's explicit next action in a single
 * transaction. The review step lists exactly those records — never a timeline
 * event or a reminder, which have no backend and must not be promised here.
 *
 * A second outcome is refused by the API with `HEARING_ALREADY_SETTLED` rather
 * than overwriting the first; that refusal is surfaced verbatim through the
 * field-message key, because a settled hearing is legal history.
 */
interface RecordOutcomeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hearing: HearingSummary;
}

function toLocalInputValue(value: Date): string {
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

/** Sittings are read in the cabinet's own timezone, never the browser's. */
function whenText(instant: Date): string {
  return `${formatZonedDate(instant)} — ${formatZonedTime(instant)}`;
}

export function RecordOutcomeDialog({ open, onOpenChange, hearing }: RecordOutcomeDialogProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();

  const [step, setStep] = useState(1);
  const [status, setStatus] = useState<HearingResultStatus>("POSTPONED");
  const [result, setResult] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [nextHearingAt, setNextHearingAt] = useState("");
  const [nextActionText, setNextActionText] = useState("");
  const [nextActionAt, setNextActionAt] = useState("");

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setStatus("POSTPONED");
    setResult("");
    setCancelReason("");
    setNextHearingAt("");
    setNextActionText("");
    setNextActionAt("");
  }, [open, hearing.id]);

  const isCancelled = status === "CANCELLED";

  function buildPayload(): unknown {
    return {
      status,
      result: result.trim(),
      cancelReason: isCancelled ? cancelReason.trim() || undefined : undefined,
      // A cancelled sitting produced no new date; the contract refuses the pair.
      nextHearingAt: !isCancelled && nextHearingAt ? new Date(nextHearingAt) : undefined,
      nextActionText: nextActionText.trim() || undefined,
      nextActionAt: nextActionAt ? new Date(nextActionAt) : undefined,
    };
  }

  const mutation = useMutation({
    mutationFn: async () => {
      const parsed = hearingResultSchema.parse(buildPayload());
      return recordHearingResult(hearing.id, parsed);
    },
    onSuccess: async (response) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["hearings"] }),
        queryClient.invalidateQueries({ queryKey: ["dossiers"] }),
      ]);
      toast.success(
        response.followUpHearing
          ? t("outcome.success.withFollowUp", {
              date: whenText(response.followUpHearing.scheduledAt),
            })
          : t("outcome.success"),
      );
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

  const parsed = hearingResultSchema.safeParse(buildPayload());
  const canLeaveStepOne = result.trim().length > 0 && (!isCancelled || cancelReason.trim() !== "");

  /** Exactly the records this confirmation writes — nothing aspirational. */
  const records: string[] = [t("outcome.review.hearing", { status: t(hearingStatusKey(status)) })];
  if (!isCancelled && nextHearingAt) {
    records.push(t("outcome.review.nextHearing", { date: whenText(new Date(nextHearingAt)) }));
  }
  if (nextActionText.trim()) {
    records.push(t("outcome.review.action", { action: nextActionText.trim() }));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("dossier.recordOutcome")}</DialogTitle>
          <DialogDescription>{t("outcome.step", { step })}</DialogDescription>
        </DialogHeader>

        <p className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
          {t("outcome.hearingContext", { when: whenText(hearing.scheduledAt) })}
        </p>

        {step === 1 && (
          <div className="space-y-4">
            <div className="text-sm font-medium text-foreground">{t("outcome.step1.title")}</div>
            <RadioGroup
              value={status}
              onValueChange={(value) => setStatus(value as HearingResultStatus)}
              className="space-y-2"
            >
              {HEARING_RESULT_STATUSES.map((option) => (
                <label
                  key={option}
                  className="flex cursor-pointer items-center gap-3 rounded-md border border-border p-3 hover:bg-accent/50"
                >
                  <RadioGroupItem value={option} id={`outcome-status-${option}`} />
                  <span className="text-sm">{t(hearingStatusKey(option))}</span>
                </label>
              ))}
            </RadioGroup>

            <div className="space-y-1.5">
              <Label htmlFor="outcome-result" required>
                {t("outcome.result")}
              </Label>
              <Textarea
                id="outcome-result"
                rows={3}
                maxLength={4000}
                value={result}
                onChange={(event) => setResult(event.target.value)}
                required
              />
              <p className="text-xs text-muted-foreground">{t("outcome.result.hint")}</p>
            </div>

            {isCancelled && (
              <div className="space-y-1.5">
                <Label htmlFor="outcome-cancel-reason" required>
                  {t("outcome.cancelReason")}
                </Label>
                <Input
                  id="outcome-cancel-reason"
                  value={cancelReason}
                  maxLength={500}
                  onChange={(event) => setCancelReason(event.target.value)}
                  required
                />
                <p className="text-xs text-muted-foreground">{t("outcome.cancelReason.hint")}</p>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="text-sm font-medium text-foreground">{t("outcome.step2.title")}</div>

            {isCancelled ? (
              <p className="rounded-md border border-border bg-surface p-3 text-sm text-muted-foreground">
                {t("outcome.noFollowUp")}
              </p>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="outcome-next-hearing">
                  {t("outcome.nextDate")} ({t("common.optional")})
                </Label>
                <DateTimeInput
                  id="outcome-next-hearing"
                  type="datetime-local"
                  value={nextHearingAt}
                  min={toLocalInputValue(hearing.scheduledAt)}
                  onChange={setNextHearingAt}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="outcome-next-action">
                {t("outcome.nextAction")} ({t("common.optional")})
              </Label>
              <Input
                id="outcome-next-action"
                value={nextActionText}
                maxLength={500}
                placeholder={t("outcome.nextActionPlaceholder")}
                onChange={(event) => setNextActionText(event.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="outcome-next-action-at">
                {t("outcome.nextActionAt")} ({t("common.optional")})
              </Label>
              <DateTimeInput
                id="outcome-next-action-at"
                type="datetime-local"
                value={nextActionAt}
                disabled={nextActionText.trim() === ""}
                onChange={setNextActionAt}
              />
              <p className="text-xs text-muted-foreground">{t("outcome.nextActionAt.hint")}</p>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3">
            <div className="text-sm font-medium text-foreground">{t("outcome.step3.title")}</div>
            <div className="rounded-md border border-border bg-surface p-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("outcome.review")}
              </div>
              <ul className="space-y-2 text-sm">
                {records.map((record) => (
                  <li key={record} className="flex items-start gap-2 text-foreground">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
                    <span>{record}</span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="text-xs text-muted-foreground">{t("outcome.atomicNote")}</p>
            {!parsed.success && <p className="text-xs text-destructive">{t("outcome.invalid")}</p>}
          </div>
        )}

        <DialogFooter className="justify-between sm:justify-between">
          <Button
            variant="outline"
            onClick={() => (step === 1 ? onOpenChange(false) : setStep((s) => s - 1))}
            disabled={mutation.isPending}
          >
            {step === 1 ? t("common.cancel") : t("common.back")}
          </Button>
          {step < 3 ? (
            <Button
              className="bg-navy text-navy-foreground hover:bg-navy/90"
              disabled={step === 1 && !canLeaveStepOne}
              onClick={() => setStep((s) => s + 1)}
            >
              {t("common.next")} <ArrowRight className="ms-2 h-4 w-4 rtl-flip" aria-hidden />
            </Button>
          ) : (
            <Button
              className="bg-teal text-teal-foreground hover:bg-teal/90"
              disabled={mutation.isPending || !parsed.success}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {t("common.confirm")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
