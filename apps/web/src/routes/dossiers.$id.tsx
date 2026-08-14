import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { CasePartiesPanel } from "@/components/case-parties-panel";
import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/status-chip";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useI18n, uiLocale, type TParams } from "@/lib/i18n";
import { can } from "@/lib/session";
import {
  dossierById,
  timelineForDossier,
  cabinetMembers,
  documents as docs,
  tasks as allTasks,
  type TimelineEvent,
} from "@/lib/mock-data";
import { useState } from "react";
import {
  Lock,
  Landmark,
  User,
  Users,
  Layers,
  CalendarClock,
  CalendarPlus,
  CheckSquare,
  FileUp,
  Send,
  Gavel,
  ArrowRight,
  ChevronLeft,
  FileText,
  CheckCircle2,
  CircleAlert,
  Clock,
} from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/dossiers/$id")({
  head: ({ params }) => ({
    meta: [
      { title: `الملف ${params.id} — مكتب الفجر` },
      {
        name: "description",
        content: `نظرة عامة على الملف ${params.id}: الجلسات والآجال والوثائق والمهام.`,
      },
      { property: "og:title", content: `الملف ${params.id} — مكتب الفجر` },
      { property: "og:description", content: "فهم الملف في دقيقة واحدة." },
    ],
  }),
  loader: ({ params }) => {
    const d = dossierById(params.id);
    if (!d) throw notFound();
    return { dossier: d };
  },
  component: DossierPage,
});

function formatLong(iso: string) {
  return new Date(iso).toLocaleDateString(uiLocale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** What the post-hearing workflow collected, ready to apply to local state. */
type OutcomePayload = {
  result: string;
  notes: string;
  nextDate: string;
  nextAction: string;
  responsible: string;
  deadline: string;
  reminder: string;
};

function DossierPage() {
  // The loader throws notFound() for unknown ids, so this lookup is always defined.
  const d = dossierById(Route.useParams().id)!;
  const { t } = useI18n();
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const [tab, setTab] = useState("overview");

  // Local prototype state: the post-hearing workflow mutates these in memory.
  const [timeline, setTimeline] = useState<TimelineEvent[]>(() => timelineForDossier(d.id));
  const [next, setNext] = useState({ action: d.nextAction, date: d.nextDate });

  const dossierDocs = docs.filter((x) => x.dossierRef === d.ref);
  const dossierTasks = allTasks.filter((x) => x.dossierRef === d.ref);

  const applyOutcome = (p: OutcomePayload) => {
    const today = new Date().toLocaleDateString(uiLocale, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    setTimeline((prev) => [
      {
        id: "ev-" + prev.length,
        date: today,
        label: t("outcome.review.hearing", { result: t(`outcome.result.${p.result}`) }),
      },
      ...prev,
    ]);
    if (p.nextDate || p.nextAction) {
      setNext({ action: p.nextAction || next.action, date: p.nextDate || next.date });
    }
    toast.success(t("outcome.saved"));
  };

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1400px]">
        <Link
          to="/dossiers"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4 rtl-flip" /> {t("dossier.back")}
        </Link>

        {/* Identity header — understand the dossier in one minute. */}
        <div className="mt-4 rounded-lg border border-border bg-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {d.ref}
                </span>
                {d.confidential && (
                  <StatusChip tone="warning" icon={<Lock className="h-3 w-3" />}>
                    {t("dossier.restricted")}
                  </StatusChip>
                )}
                <StatusChip tone="navy">{t(`stage.${d.stage}`)}</StatusChip>
                <StatusChip
                  tone={
                    d.urgency === "high" ? "danger" : d.urgency === "medium" ? "warning" : "neutral"
                  }
                  icon={d.urgency === "high" ? <CircleAlert className="h-3 w-3" /> : undefined}
                >
                  {t("dossier.urgencyValue", { level: t(`priority.${d.urgency}`) })}
                </StatusChip>
              </div>
              <h1 className="mt-3 text-display text-3xl text-foreground md:text-4xl">{d.title}</h1>
              <p className="mt-1 text-sm italic text-muted-foreground">{d.parties}</p>
            </div>
            <Button
              size="lg"
              className="bg-gold text-gold-foreground hover:bg-gold/90"
              onClick={() => setOutcomeOpen(true)}
            >
              {t("dossier.recordOutcome")}
            </Button>
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-border pt-6 md:grid-cols-4">
            <MetaItem
              icon={<Landmark className="h-4 w-4" />}
              label={t("dossier.court")}
              value={d.court}
            />
            <MetaItem
              icon={<User className="h-4 w-4" />}
              label={t("dossier.responsible")}
              value={d.responsible}
            />
            <MetaItem
              icon={<Layers className="h-4 w-4" />}
              label={t("dossier.stage")}
              value={t(`stage.${d.stage}`)}
            />
            <MetaItem
              icon={<CalendarClock className="h-4 w-4" />}
              label={t("dossier.nextHearing")}
              value={formatLong(next.date)}
              accent={d.urgency === "high"}
            />
          </dl>

          {/*
            Quick actions — what a lawyer does to a file without hunting through
            tabs. Only actions the member is permitted to take are rendered; the
            not-yet-built modules say so plainly rather than pretending to work.
          */}
          <div className="mt-6 border-t border-border pt-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t("dossier.quickActions")}
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {can("hearing.manage") && (
                <Button variant="outline" size="sm" onClick={() => toast(t("new.toast.hearing"))}>
                  <CalendarPlus className="me-1.5 h-4 w-4" /> {t("new.hearing")}
                </Button>
              )}
              {can("task.manage") && (
                <Button variant="outline" size="sm" onClick={() => toast(t("new.toast.task"))}>
                  <CheckSquare className="me-1.5 h-4 w-4" /> {t("new.task")}
                </Button>
              )}
              {can("document.upload") && (
                <Button variant="outline" size="sm" onClick={() => toast(t("new.toast.document"))}>
                  <FileUp className="me-1.5 h-4 w-4" /> {t("new.document")}
                </Button>
              )}
              {can("party.manage") && (
                <Button variant="outline" size="sm" onClick={() => setTab("parties")}>
                  <Users className="me-1.5 h-4 w-4" /> {t("caseParties.add")}
                </Button>
              )}
              {/*
                ملف التبليغ and ملف التنفيذ are first-class records in AGENTS.md §2
                but have no model, service, or screen yet. Disabled and labelled
                rather than hidden, so the intended workflow is visible without
                offering a control that would do nothing.
              */}
              <Button
                variant="outline"
                size="sm"
                disabled
                title={t("dossier.action.soon")}
                aria-disabled="true"
              >
                <Send className="me-1.5 h-4 w-4" /> {t("dossier.action.notification")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled
                title={t("dossier.action.soon")}
                aria-disabled="true"
              >
                <Gavel className="me-1.5 h-4 w-4" /> {t("dossier.action.enforcement")}
              </Button>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <Tabs value={tab} onValueChange={setTab} className="mt-6">
          <TabsList className="h-auto bg-transparent p-0 border-b border-border rounded-none w-full justify-start gap-6 overflow-x-auto">
            {[
              ["overview", t("dossier.tab.overview")],
              ["timeline", t("dossier.tab.timeline")],
              ["documents", t("dossier.tab.documents")],
              ["hearings", t("dossier.tab.hearings")],
              ["tasks", t("dossier.tab.tasks")],
              ["parties", t("dossier.tab.parties")],
            ].map(([v, label]) => (
              <TabsTrigger
                key={v}
                value={v}
                className="rounded-none border-b-2 border-transparent bg-transparent px-0 pb-3 pt-2 text-sm font-medium text-muted-foreground shadow-none data-[state=active]:border-gold data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
              >
                {label}
              </TabsTrigger>
            ))}
          </TabsList>

          {/* Overview */}
          <TabsContent value="overview" className="mt-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="space-y-6 lg:col-span-2">
                <Panel title={t("dossier.overview.lastEvent")}>
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 h-2 w-2 rounded-full bg-gold" />
                    <div>
                      <div className="text-sm font-medium text-foreground">{timeline[0].label}</div>
                      <div className="text-xs text-muted-foreground">{timeline[0].date}</div>
                    </div>
                  </div>
                </Panel>

                <Panel title={t("dossier.nextAction")}>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-foreground">{next.action}</div>
                      <div className="text-xs text-muted-foreground">{formatLong(next.date)}</div>
                    </div>
                    <StatusChip
                      tone={d.urgency === "high" ? "danger" : "warning"}
                      icon={<Clock className="h-3 w-3" />}
                    >
                      {d.urgency === "high" ? t("status.late") : t("status.due")}
                    </StatusChip>
                  </div>
                </Panel>

                <Panel title={t("dossier.overview.timeline")}>
                  <ol className="space-y-4">
                    {timeline.map((e, i) => (
                      <li key={e.id} className="flex gap-3">
                        <div className="flex flex-col items-center">
                          <div
                            className={
                              "h-2 w-2 rounded-full " + (i === 0 ? "bg-gold" : "bg-border-strong")
                            }
                          />
                          {i < timeline.length - 1 && (
                            <div className="mt-1 w-px flex-1 bg-border" />
                          )}
                        </div>
                        <div className="pb-2">
                          <div className="text-sm text-foreground">{e.label}</div>
                          <div className="text-xs text-muted-foreground">{e.date}</div>
                        </div>
                      </li>
                    ))}
                  </ol>
                </Panel>
              </div>

              <div className="space-y-6">
                <Panel title={t("dossier.overview.deadlines")}>
                  <ul className="space-y-3 text-sm">
                    <li className="flex items-center justify-between gap-3">
                      <span className="text-foreground">{next.action}</span>
                      <StatusChip tone="warning">
                        {new Date(next.date).toLocaleDateString(uiLocale, {
                          day: "numeric",
                          month: "short",
                        })}
                      </StatusChip>
                    </li>
                    <li className="flex items-center justify-between gap-3">
                      <span className="text-muted-foreground">
                        {t("dossier.overview.deadlineExtra")}
                      </span>
                      <StatusChip tone="neutral">
                        {new Date("2026-08-10").toLocaleDateString(uiLocale, {
                          day: "numeric",
                          month: "short",
                        })}
                      </StatusChip>
                    </li>
                  </ul>
                </Panel>

                <Panel title={t("dossier.overview.missingDocs")}>
                  <ul className="space-y-2 text-sm">
                    <li className="flex items-center gap-2 text-foreground">
                      <CircleAlert className="h-4 w-4 text-warning" />{" "}
                      {t("dossier.overview.missing.insurance")}
                    </li>
                    <li className="flex items-center gap-2 text-foreground">
                      <CircleAlert className="h-4 w-4 text-warning" />{" "}
                      {t("dossier.overview.missing.cin")}
                    </li>
                  </ul>
                </Panel>

                <Panel title={t("dossier.responsible")}>
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-navy/10 text-navy text-sm font-semibold">
                      {d.responsible
                        .split(" ")
                        .map((n: string) => n[0])
                        .slice(0, 2)
                        .join("")}
                    </div>
                    <div>
                      <div className="text-sm font-medium text-foreground">{d.responsible}</div>
                      <div className="text-xs text-muted-foreground">
                        {t("dossier.responsibleRole")}
                      </div>
                    </div>
                  </div>
                </Panel>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="timeline" className="mt-6">
            <Panel>
              <ol className="space-y-5">
                {timeline.map((e, i) => (
                  <li key={e.id} className="flex gap-4">
                    <div className="flex flex-col items-center">
                      <div
                        className={
                          "h-2.5 w-2.5 rounded-full " + (i === 0 ? "bg-gold" : "bg-border-strong")
                        }
                      />
                      {i < timeline.length - 1 && <div className="mt-1 w-px flex-1 bg-border" />}
                    </div>
                    <div className="pb-3">
                      <div className="text-sm font-medium text-foreground">{e.label}</div>
                      <div className="text-xs text-muted-foreground">{e.date}</div>
                    </div>
                  </li>
                ))}
              </ol>
            </Panel>
          </TabsContent>

          <TabsContent value="documents" className="mt-6">
            <Panel padded={false}>
              <ul className="divide-y divide-border">
                {dossierDocs.length === 0 && (
                  <li className="px-4 py-8 text-center text-sm text-muted-foreground">
                    {t("dossier.documents.empty")}
                  </li>
                )}
                {dossierDocs.map((doc) => (
                  <li key={doc.id} className="flex items-center gap-3 px-4 py-3">
                    <FileText className="h-4 w-4 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">{doc.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {t(`documents.source.${doc.source}`)} · {doc.version} · {doc.uploadedAt}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          </TabsContent>

          <TabsContent value="hearings" className="mt-6">
            <Panel>
              <div className="space-y-3 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <StatusChip tone="warning" icon={<Clock className="h-3 w-3" />}>
                    {t("status.upcoming")}
                  </StatusChip>
                  <span className="text-foreground">{next.action}</span>
                  <span className="text-muted-foreground">— {formatLong(next.date)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <StatusChip tone="success" icon={<CheckCircle2 className="h-3 w-3" />}>
                    {t("status.past")}
                  </StatusChip>
                  <span className="text-foreground">{t("dossier.hearings.pastEvent")}</span>
                  <span className="text-muted-foreground">
                    —{" "}
                    {new Date("2026-07-12").toLocaleDateString(uiLocale, {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </span>
                </div>
              </div>
            </Panel>
          </TabsContent>

          <TabsContent value="tasks" className="mt-6">
            <Panel padded={false}>
              <ul className="divide-y divide-border">
                {dossierTasks.length === 0 && (
                  <li className="px-4 py-8 text-center text-sm text-muted-foreground">
                    {t("dossier.tasks.empty")}
                  </li>
                )}
                {dossierTasks.map((tk) => (
                  <li key={tk.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-foreground">{tk.title}</div>
                      <div className="text-xs text-muted-foreground">{tk.assignee}</div>
                    </div>
                    <StatusChip tone={tk.due === "late" ? "danger" : "warning"}>
                      {tk.dueLabel}
                    </StatusChip>
                  </li>
                ))}
              </ul>
            </Panel>
          </TabsContent>

          <TabsContent value="parties" className="mt-6">
            <CasePartiesPanel dossierRef={d.ref} />
          </TabsContent>
        </Tabs>
      </div>

      <RecordOutcomeDialog
        open={outcomeOpen}
        onOpenChange={setOutcomeOpen}
        onConfirm={applyOutcome}
      />
    </AppLayout>
  );
}

function Panel({
  title,
  children,
  padded = true,
}: {
  title?: string;
  children: React.ReactNode;
  padded?: boolean;
}) {
  return (
    <section className="rounded-lg border border-border bg-card">
      {title && (
        <h3 className="border-b border-border px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {title}
        </h3>
      )}
      <div className={padded ? "p-4" : ""}>{children}</div>
    </section>
  );
}

function MetaItem({
  icon,
  label,
  value,
  accent,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 text-gold">{icon}</span>
      <div className="min-w-0">
        <dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt>
        <dd
          className={
            "mt-0.5 text-sm font-medium " + (accent ? "text-destructive" : "text-foreground")
          }
        >
          {value}
        </dd>
      </div>
    </div>
  );
}

const RESULT_OPTIONS = ["postponement", "deliberation", "judgment", "document", "other"] as const;
const REMINDER_OPTIONS = ["none", "1d", "3d", "7d"] as const;

/**
 * Frontend-only post-hearing assistant. Collects the result and follow-up, shows
 * exactly which records WOULD change, then applies them to local prototype state.
 * No legal record is written to any server here.
 */
function RecordOutcomeDialog({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onConfirm: (p: OutcomePayload) => void;
}) {
  const { t } = useI18n();
  const [step, setStep] = useState(1);
  const [result, setResult] = useState<string>("postponement");
  const [notes, setNotes] = useState("");
  const [nextDate, setNextDate] = useState("");
  const [nextAction, setNextAction] = useState("");
  const [responsible, setResponsible] = useState(cabinetMembers[0].name);
  const [deadline, setDeadline] = useState("");
  const [reminder, setReminder] = useState<string>("3d");

  const reset = () => {
    setStep(1);
    setResult("postponement");
    setNotes("");
    setNextDate("");
    setNextAction("");
    setResponsible(cabinetMembers[0].name);
    setDeadline("");
    setReminder("3d");
  };

  const close = () => {
    onOpenChange(false);
    setTimeout(reset, 200);
  };

  const submit = () => {
    onConfirm({ result, notes, nextDate, nextAction, responsible, deadline, reminder });
    onOpenChange(false);
    setTimeout(reset, 200);
  };

  // Records that this confirmation would update — shown to the user in step 3.
  const records: { key: string; params?: TParams }[] = [
    { key: "outcome.review.hearing", params: { result: t(`outcome.result.${result}`) } },
    { key: "outcome.review.timeline" },
  ];
  if (nextDate) records.push({ key: "outcome.review.nextHearing", params: { date: nextDate } });
  if (nextAction) records.push({ key: "outcome.review.action", params: { action: nextAction } });
  if (deadline || nextAction)
    records.push({ key: "outcome.review.task", params: { who: responsible } });

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("dossier.recordOutcome")}</DialogTitle>
          <DialogDescription>{t("outcome.step", { step })}</DialogDescription>
        </DialogHeader>

        {step === 1 && (
          <div className="space-y-4">
            <div className="text-sm font-medium text-foreground">{t("outcome.step1.title")}</div>
            <RadioGroup value={result} onValueChange={setResult} className="space-y-2">
              {RESULT_OPTIONS.map((v) => (
                <label
                  key={v}
                  className="flex cursor-pointer items-center gap-3 rounded-md border border-border p-3 hover:bg-accent/50"
                >
                  <RadioGroupItem value={v} id={"res-" + v} />
                  <span className="text-sm">{t(`outcome.result.${v}`)}</span>
                </label>
              ))}
            </RadioGroup>
            <div className="space-y-1.5">
              <Label htmlFor="notes">
                {t("outcome.notes")} ({t("common.optional")})
              </Label>
              <Textarea
                id="notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="text-sm font-medium text-foreground">{t("outcome.step2.title")}</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ndate">{t("outcome.nextDate")}</Label>
                <Input
                  id="ndate"
                  type="date"
                  value={nextDate}
                  onChange={(e) => setNextDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="deadline">{t("outcome.deadline")}</Label>
                <Input
                  id="deadline"
                  type="date"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="naction">{t("outcome.nextAction")}</Label>
              <Input
                id="naction"
                placeholder={t("outcome.nextActionPlaceholder")}
                value={nextAction}
                onChange={(e) => setNextAction(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>{t("outcome.responsible")}</Label>
                <Select value={responsible} onValueChange={setResponsible}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {cabinetMembers.map((m) => (
                      <SelectItem key={m.id} value={m.name}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t("outcome.reminder")}</Label>
                <Select value={reminder} onValueChange={setReminder}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REMINDER_OPTIONS.map((r) => (
                      <SelectItem key={r} value={r}>
                        {t(`outcome.reminder.${r}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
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
                {records.map((r, i) => (
                  <li key={i} className="flex items-start gap-2 text-foreground">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                    <span>{t(r.key, r.params)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 p-3 text-xs text-foreground">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <span>{t("outcome.disclaimer")}</span>
            </p>
          </div>
        )}

        <DialogFooter className="justify-between sm:justify-between">
          <Button variant="outline" onClick={step === 1 ? close : () => setStep((s) => s - 1)}>
            {step === 1 ? t("common.cancel") : t("common.back")}
          </Button>
          {step < 3 ? (
            <Button
              className="bg-navy text-navy-foreground hover:bg-navy/90"
              onClick={() => setStep((s) => s + 1)}
            >
              {t("common.next")} <ArrowRight className="ms-2 h-4 w-4 rtl-flip" />
            </Button>
          ) : (
            <Button className="bg-gold text-gold-foreground hover:bg-gold/90" onClick={submit}>
              {t("common.confirm")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
