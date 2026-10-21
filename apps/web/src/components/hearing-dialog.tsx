import {
  HEARING_PURPOSES,
  hearingCreateSchema,
  hearingUpdateSchema,
  type HearingPurpose,
} from "@defaa/contracts";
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
import { DOSSIER_PAGE_SIZE_DEFAULT, listDossiers } from "@/lib/api/dossiers";
import { createHearing, updateHearing, type HearingSummary } from "@/lib/api/hearings";
import { ApiError, fieldMessageKeyFor, messageKeyFor } from "@/lib/api/errors";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { hearingPurposeKey } from "@/lib/hearing-labels";
import { useI18n } from "@/lib/i18n";

/**
 * Schedules a sitting, or corrects the details of one that has not been settled
 * yet. Both halves are the same form because they collect the same facts; the
 * outcome is deliberately unreachable from here and belongs to
 * `RecordOutcomeDialog`, exactly as `hearingUpdateSchema` and
 * `hearing.record_result` separate them server-side.
 *
 * Editing sends only the fields that carry a value. A blank optional field
 * therefore leaves the stored value untouched rather than clearing it: the
 * contract's optional text fields have no "empty" representation, and inventing
 * one here would silently erase a court or a bench the API never agreed to drop.
 */
interface HearingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fixed when opened from a file; omitted on the calendar, which asks for one. */
  dossierId?: string;
  /** Present in edit mode. Only a `SCHEDULED` hearing may be edited. */
  hearing?: HearingSummary;
}

/**
 * Drops the keys the form left empty. An absent key and a key holding
 * `undefined` serialise identically, but the update endpoint counts keys to
 * refuse an empty patch, so the difference is real on the way out.
 */
function compact<T extends Record<string, unknown>>(input: T): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
}

/** `datetime-local` speaks local wall time; the API speaks UTC instants. */
function toLocalInputValue(value: Date): string {
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function defaultScheduledAt(): string {
  const value = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  value.setHours(9, 0, 0, 0);
  return toLocalInputValue(value);
}

export function HearingDialog({ open, onOpenChange, dossierId, hearing }: HearingDialogProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const isEdit = hearing !== undefined;

  const [scheduledAt, setScheduledAt] = useState(defaultScheduledAt);
  const [purpose, setPurpose] = useState<HearingPurpose>("PLEADING");
  const [purposeLabel, setPurposeLabel] = useState("");
  const [court, setCourt] = useState("");
  const [chamber, setChamber] = useState("");
  const [courtroom, setCourtroom] = useState("");
  const [judgePanel, setJudgePanel] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedDossierId, setSelectedDossierId] = useState(dossierId ?? "");
  const [dossierSearch, setDossierSearch] = useState("");
  const debouncedSearch = useDebouncedValue(dossierSearch.trim());

  // Re-seed whenever the dialog opens so a reopened form never shows the values
  // of the previous hearing, and an edit always starts from what is stored.
  useEffect(() => {
    if (!open) return;
    if (hearing) {
      setScheduledAt(toLocalInputValue(hearing.scheduledAt));
      setPurpose(hearing.purpose);
      setPurposeLabel(hearing.purposeLabel ?? "");
      setCourt(hearing.court ?? "");
      setChamber(hearing.chamber ?? "");
      setCourtroom(hearing.courtroom ?? "");
      setJudgePanel(hearing.judgePanel ?? "");
      setNotes(hearing.notes ?? "");
      setSelectedDossierId(hearing.dossierId);
      return;
    }
    setScheduledAt(defaultScheduledAt());
    setPurpose("PLEADING");
    setPurposeLabel("");
    setCourt("");
    setChamber("");
    setCourtroom("");
    setJudgePanel("");
    setNotes("");
    setSelectedDossierId(dossierId ?? "");
  }, [open, hearing, dossierId]);

  const dossiers = useQuery({
    queryKey: ["dossiers", "hearing-picker", debouncedSearch] as const,
    queryFn: ({ signal }) =>
      listDossiers(
        { search: debouncedSearch || undefined, page: 1, pageSize: DOSSIER_PAGE_SIZE_DEFAULT },
        signal,
      ),
    enabled: open && !dossierId && !isEdit,
    staleTime: 30_000,
  });

  const mutation = useMutation({
    mutationFn: async (): Promise<void> => {
      const optional = (value: string) => (value.trim() ? value.trim() : undefined);
      const fields = {
        scheduledAt: new Date(scheduledAt),
        purpose,
        // Only purpose OTHER may carry a label; sending it with a named purpose
        // is refused by the same schema on both sides.
        purposeLabel: purpose === "OTHER" ? optional(purposeLabel) : undefined,
        court: optional(court),
        chamber: optional(chamber),
        courtroom: optional(courtroom),
        judgePanel: optional(judgePanel),
        notes: optional(notes),
      };

      if (hearing) {
        const parsed = hearingUpdateSchema.parse(compact(fields));
        await updateHearing(hearing.id, parsed);
        return;
      }

      const targetDossierId = dossierId ?? selectedDossierId;
      const parsed = hearingCreateSchema.parse(compact(fields));
      await createHearing({ dossierId: targetDossierId, ...parsed });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["hearings"] });
      toast.success(t(isEdit ? "hearing.update.success" : "hearing.create.success"));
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
    const targetDossierId = hearing?.dossierId ?? dossierId ?? selectedDossierId;
    const candidate = {
      scheduledAt: scheduledAt ? new Date(scheduledAt) : undefined,
      purpose,
      purposeLabel: purpose === "OTHER" ? purposeLabel.trim() || undefined : undefined,
    };
    if (!targetDossierId || !hearingCreateSchema.safeParse(candidate).success) {
      toast.error(t("hearing.form.invalid"));
      return;
    }
    mutation.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{t(isEdit ? "hearing.edit.title" : "hearing.create.title")}</DialogTitle>
            <DialogDescription>
              {t(isEdit ? "hearing.edit.description" : "hearing.create.description")}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-5 space-y-4">
            {!dossierId && !isEdit && (
              <div className="space-y-2">
                <Label htmlFor="hearing-dossier-search" required>
                  {t("hearing.field.dossier")}
                </Label>
                <Input
                  id="hearing-dossier-search"
                  value={dossierSearch}
                  onChange={(event) => setDossierSearch(event.target.value)}
                  placeholder={t("hearing.dossier.search")}
                />
                <Select value={selectedDossierId} onValueChange={setSelectedDossierId}>
                  <SelectTrigger aria-label={t("hearing.field.dossier")} aria-required="true">
                    <SelectValue placeholder={t("hearing.dossier.select")} />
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
                  <p className="text-xs text-destructive">{t("hearing.dossier.error")}</p>
                )}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="hearing-scheduled-at" required>
                  {t("hearing.field.scheduledAt")}
                </Label>
                <DateTimeInput
                  id="hearing-scheduled-at"
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={setScheduledAt}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label>{t("hearing.field.purpose")}</Label>
                <Select
                  value={purpose}
                  onValueChange={(value) => setPurpose(value as HearingPurpose)}
                >
                  <SelectTrigger aria-label={t("hearing.field.purpose")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {HEARING_PURPOSES.map((option) => (
                      <SelectItem key={option} value={option}>
                        {t(hearingPurposeKey(option))}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {purpose === "OTHER" && (
              <div className="space-y-2">
                <Label htmlFor="hearing-purpose-label">{t("hearing.field.purposeLabel")}</Label>
                <Input
                  id="hearing-purpose-label"
                  value={purposeLabel}
                  onChange={(event) => setPurposeLabel(event.target.value)}
                  maxLength={120}
                />
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="hearing-court">{t("hearing.field.court")}</Label>
                <Input
                  id="hearing-court"
                  value={court}
                  onChange={(event) => setCourt(event.target.value)}
                  maxLength={200}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="hearing-chamber">{t("hearing.field.chamber")}</Label>
                <Input
                  id="hearing-chamber"
                  value={chamber}
                  onChange={(event) => setChamber(event.target.value)}
                  maxLength={120}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="hearing-courtroom">{t("hearing.field.courtroom")}</Label>
                <Input
                  id="hearing-courtroom"
                  value={courtroom}
                  onChange={(event) => setCourtroom(event.target.value)}
                  maxLength={120}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="hearing-judge-panel">{t("hearing.field.judgePanel")}</Label>
                <Input
                  id="hearing-judge-panel"
                  value={judgePanel}
                  onChange={(event) => setJudgePanel(event.target.value)}
                  maxLength={300}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="hearing-notes">{t("hearing.field.notes")}</Label>
              <Textarea
                id="hearing-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={2000}
                rows={3}
              />
            </div>

            {isEdit && (
              <p className="text-xs text-muted-foreground">{t("hearing.edit.clearHint")}</p>
            )}
          </div>

          <DialogFooter className="mt-6">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {t(isEdit ? "common.save" : "hearing.create.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
