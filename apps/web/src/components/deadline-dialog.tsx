import {
  DEADLINE_KINDS,
  deadlineCreateSchema,
  deadlineUpdateSchema,
  type DeadlineKind,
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { createDeadline, updateDeadline, type DeadlineSummary } from "@/lib/api/deadlines";
import { DOSSIER_PAGE_SIZE_DEFAULT, listDossiers } from "@/lib/api/dossiers";
import { listMemberships } from "@/lib/api/team";
import { ApiError, fieldMessageKeyFor, messageKeyFor } from "@/lib/api/errors";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { deadlineKindKey } from "@/lib/deadline-labels";
import { useI18n } from "@/lib/i18n";

/**
 * Records a legal deadline, or corrects the description of a pending one.
 *
 * The due date is asked for only when creating. Moving an existing deadline is
 * `POST /deadlines/:id/reschedule`, which demands a reason so the previous date
 * survives in the audit history (AGENTS.md §2) — a PATCH that silently moved an
 * appeal period is exactly what the contract refuses, and this form must not
 * offer one.
 *
 * The responsible member is optional: "فريق الملف" hands it back to the file's
 * team, which the update endpoint expresses as an explicit `null` rather than an
 * omitted field. The SMTP reminder recipients are explicit per deadline; the
 * worker never infers them from client or party contact data.
 */
interface DeadlineDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fixed when opened from a file; omitted on the calendar, which asks for one. */
  dossierId?: string;
  /** Present in edit mode. Only a `PENDING` deadline may be edited. */
  deadline?: DeadlineSummary;
}

/** The select value that means "no individual owner". */
const TEAM_OWNED = "__team__";

function toLocalInputValue(value: Date): string {
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function defaultDueAt(): string {
  const value = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  value.setHours(12, 0, 0, 0);
  return toLocalInputValue(value);
}

function emailsFromText(value: string): string[] {
  return value
    .split(/[\s,;،]+/)
    .map((email) => email.trim())
    .filter(Boolean);
}

export function DeadlineDialog({ open, onOpenChange, dossierId, deadline }: DeadlineDialogProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const isEdit = deadline !== undefined;

  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<DeadlineKind>("FILING");
  const [dueAt, setDueAt] = useState(defaultDueAt);
  const [isCritical, setIsCritical] = useState(false);
  const [responsible, setResponsible] = useState<string>(TEAM_OWNED);
  const [emailsText, setEmailsText] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedDossierId, setSelectedDossierId] = useState(dossierId ?? "");
  const [dossierSearch, setDossierSearch] = useState("");
  const debouncedSearch = useDebouncedValue(dossierSearch.trim());

  useEffect(() => {
    if (!open) return;
    if (deadline) {
      setTitle(deadline.title);
      setKind(deadline.kind);
      setDueAt(toLocalInputValue(deadline.dueAt));
      setIsCritical(deadline.isCritical);
      setResponsible(deadline.responsibleMembershipId ?? TEAM_OWNED);
      setEmailsText(deadline.emails.join("\n"));
      setNotes(deadline.notes ?? "");
      setSelectedDossierId(deadline.dossierId);
      return;
    }
    setTitle("");
    setKind("FILING");
    setDueAt(defaultDueAt());
    setIsCritical(false);
    setResponsible(TEAM_OWNED);
    setEmailsText("");
    setNotes("");
    setSelectedDossierId(dossierId ?? "");
  }, [open, deadline, dossierId]);

  const dossiers = useQuery({
    queryKey: ["dossiers", "deadline-picker", debouncedSearch] as const,
    queryFn: ({ signal }) =>
      listDossiers(
        { search: debouncedSearch || undefined, page: 1, pageSize: DOSSIER_PAGE_SIZE_DEFAULT },
        signal,
      ),
    enabled: open && !dossierId && !isEdit,
    staleTime: 30_000,
  });

  // Only active members may own a deadline; the API refuses the rest with
  // MEMBERSHIP_NOT_ACTIVE, so the picker offers exactly the set it accepts.
  const members = useQuery({
    queryKey: ["team", "memberships"] as const,
    queryFn: ({ signal }) => listMemberships(signal),
    enabled: open,
    staleTime: 30_000,
  });
  const activeMembers = (members.data ?? []).filter((member) => member.status === "ACTIVE");

  const mutation = useMutation({
    mutationFn: async (): Promise<void> => {
      const trimmedNotes = notes.trim() || undefined;
      const emails = emailsFromText(emailsText);

      if (deadline) {
        const parsed = deadlineUpdateSchema.parse({
          title: title.trim(),
          kind,
          isCritical,
          // Explicit null hands it back to the team; the two are different requests.
          responsibleMembershipId: responsible === TEAM_OWNED ? null : responsible,
          emails,
          ...(trimmedNotes ? { notes: trimmedNotes } : {}),
        });
        await updateDeadline(deadline.id, parsed);
        return;
      }

      const parsed = deadlineCreateSchema.parse({
        title: title.trim(),
        kind,
        dueAt: new Date(dueAt),
        isCritical,
        ...(responsible === TEAM_OWNED ? {} : { responsibleMembershipId: responsible }),
        emails,
        ...(trimmedNotes ? { notes: trimmedNotes } : {}),
      });
      await createDeadline({ dossierId: dossierId ?? selectedDossierId, ...parsed });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["deadlines"] });
      toast.success(t(isEdit ? "deadline.update.success" : "deadline.create.success"));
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
    const targetDossierId = deadline?.dossierId ?? dossierId ?? selectedDossierId;
    const emails = emailsFromText(emailsText);
    const valid = isEdit
      ? deadlineUpdateSchema.safeParse({
          title: title.trim(),
          kind,
          isCritical,
          responsibleMembershipId: responsible === TEAM_OWNED ? null : responsible,
          emails,
        }).success
      : deadlineCreateSchema.safeParse({
          title: title.trim(),
          kind,
          dueAt: dueAt ? new Date(dueAt) : undefined,
          isCritical,
          emails,
        }).success;
    if (!targetDossierId || !valid) {
      toast.error(t("deadline.form.invalid"));
      return;
    }
    mutation.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{t(isEdit ? "deadline.edit.title" : "deadline.create.title")}</DialogTitle>
            <DialogDescription>
              {t(isEdit ? "deadline.edit.description" : "deadline.create.description")}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-5 space-y-4">
            {!dossierId && !isEdit && (
              <div className="space-y-2">
                <Label htmlFor="deadline-dossier-search" required>
                  {t("deadline.field.dossier")}
                </Label>
                <Input
                  id="deadline-dossier-search"
                  value={dossierSearch}
                  onChange={(event) => setDossierSearch(event.target.value)}
                  placeholder={t("deadline.dossier.search")}
                />
                <Select value={selectedDossierId} onValueChange={setSelectedDossierId}>
                  <SelectTrigger aria-label={t("deadline.field.dossier")} aria-required="true">
                    <SelectValue placeholder={t("deadline.dossier.select")} />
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
                  <p className="text-xs text-destructive">{t("deadline.dossier.error")}</p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="deadline-title" required>
                {t("deadline.field.title")}
              </Label>
              <Input
                id="deadline-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={300}
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("deadline.field.kind")}</Label>
                <Select value={kind} onValueChange={(value) => setKind(value as DeadlineKind)}>
                  <SelectTrigger aria-label={t("deadline.field.kind")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DEADLINE_KINDS.map((option) => (
                      <SelectItem key={option} value={option}>
                        {t(deadlineKindKey(option))}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {isEdit ? (
                <div className="space-y-2">
                  <Label>{t("deadline.field.dueAt")}</Label>
                  <p className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
                    {t("deadline.edit.rescheduleHint")}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="deadline-due-at" required>
                    {t("deadline.field.dueAt")}
                  </Label>
                  <DateTimeInput
                    id="deadline-due-at"
                    type="datetime-local"
                    value={dueAt}
                    onChange={setDueAt}
                    required
                  />
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label>{t("deadline.field.responsible")}</Label>
              <Select value={responsible} onValueChange={setResponsible}>
                <SelectTrigger aria-label={t("deadline.field.responsible")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TEAM_OWNED}>{t("deadline.responsible.team")}</SelectItem>
                  {activeMembers.map((member) => (
                    <SelectItem key={member.id} value={member.id}>
                      {member.displayName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-start justify-between gap-4 rounded-md border border-border p-3">
              <div>
                <Label htmlFor="deadline-critical">{t("deadline.field.critical")}</Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("deadline.field.critical.hint")}
                </p>
              </div>
              <Switch id="deadline-critical" checked={isCritical} onCheckedChange={setIsCritical} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="deadline-emails">{t("deadline.field.emails")}</Label>
              <Textarea
                id="deadline-emails"
                value={emailsText}
                onChange={(event) => setEmailsText(event.target.value)}
                maxLength={3200}
                rows={3}
                dir="ltr"
                placeholder={t("deadline.field.emails.placeholder")}
              />
              <p className="text-xs text-muted-foreground">{t("deadline.field.emails.hint")}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="deadline-notes">{t("deadline.field.notes")}</Label>
              <Textarea
                id="deadline-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={2000}
                rows={3}
              />
            </div>
          </div>

          <DialogFooter className="mt-6">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {t(isEdit ? "common.save" : "deadline.create.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
