import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/status-chip";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n";
import { dossierById, timelineForDossier, partiesForDossier, documents as docs, tasks as allTasks } from "@/lib/mock-data";
import { useState } from "react";
import { Lock, Landmark, User, Layers, CalendarClock, ArrowRight, ChevronLeft, FileText, CheckCircle2, CircleAlert, Clock } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/dossiers/$id")({
  head: ({ params }) => ({
    meta: [
      { title: `Dossier ${params.id} — Cabinet Al Fajr` },
      { name: "description", content: `Vue d’ensemble du dossier ${params.id} : audiences, échéances, documents et tâches.` },
      { property: "og:title", content: `Dossier ${params.id} — Cabinet Al Fajr` },
      { property: "og:description", content: "Comprendre un dossier en une minute." },
    ],
  }),
  loader: ({ params }) => {
    const d = dossierById(params.id);
    if (!d) throw notFound();
    return { dossier: d };
  },
  component: DossierPage,
});

function stageLabel(s: string) {
  const map: Record<string, string> = { instruction: "Instruction", plaidoirie: "Plaidoirie", délibéré: "Délibéré", exécution: "Exécution" };
  return map[s] ?? s;
}

function DossierPage() {
  const { dossier: d } = Route.useLoaderData();
  const { t } = useI18n();
  const [outcomeOpen, setOutcomeOpen] = useState(false);

  const dossierDocs = docs.filter((x) => x.dossierRef === d.ref);
  const dossierTasks = allTasks.filter((x) => x.dossierRef === d.ref);
  const timeline = timelineForDossier(d.id);
  const parties = partiesForDossier(d.id);

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1400px]">
        <Link to="/dossiers" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="h-4 w-4 rtl-flip" /> {t("dossiers.title")}
        </Link>

        {/* Header */}
        <div className="mt-4 rounded-lg border border-border bg-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">{d.ref}</span>
                {d.confidential && (
                  <StatusChip tone="warning" icon={<Lock className="h-3 w-3" />}>{t("dossier.confidential")}</StatusChip>
                )}
                <StatusChip tone="navy">{stageLabel(d.stage)}</StatusChip>
                <StatusChip
                  tone={d.urgency === "high" ? "danger" : d.urgency === "medium" ? "warning" : "neutral"}
                  icon={d.urgency === "high" ? <CircleAlert className="h-3 w-3" /> : undefined}
                >
                  {t("dossier.urgency")} : {d.urgency === "high" ? t("priority.high") : d.urgency === "medium" ? t("priority.medium") : t("priority.low")}
                </StatusChip>
              </div>
              <h1 className="mt-3 text-display text-3xl text-foreground md:text-4xl">{d.title}</h1>
              <p className="mt-1 text-sm italic text-muted-foreground">{d.parties}</p>
            </div>
            <Button size="lg" className="bg-gold text-gold-foreground hover:bg-gold/90" onClick={() => setOutcomeOpen(true)}>
              {t("dossier.recordOutcome")}
            </Button>
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-border pt-6 md:grid-cols-4">
            <MetaItem icon={<Landmark className="h-4 w-4" />} label={t("dossier.court")} value={d.court} />
            <MetaItem icon={<User className="h-4 w-4" />} label={t("dossier.responsible")} value={d.responsible} />
            <MetaItem icon={<Layers className="h-4 w-4" />} label={t("dossier.stage")} value={stageLabel(d.stage)} />
            <MetaItem
              icon={<CalendarClock className="h-4 w-4" />}
              label={t("dossier.nextHearing")}
              value={new Date(d.nextDate).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
              accent={d.urgency === "high"}
            />
          </dl>
        </div>

        {/* Tabs */}
        <Tabs defaultValue="overview" className="mt-6">
          <TabsList className="h-auto bg-transparent p-0 border-b border-border rounded-none w-full justify-start gap-6">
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
                      <div className="text-sm font-medium text-foreground">{d.nextAction}</div>
                      <div className="text-xs text-muted-foreground">
                        {new Date(d.nextDate).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                      </div>
                    </div>
                    <StatusChip tone={d.urgency === "high" ? "danger" : "warning"} icon={<Clock className="h-3 w-3" />}>
                      {d.urgency === "high" ? t("status.late") : t("status.due")}
                    </StatusChip>
                  </div>
                </Panel>

                <Panel title={t("dossier.overview.timeline")}>
                  <ol className="space-y-4">
                    {timeline.map((e, i) => (
                      <li key={e.id} className="flex gap-3">
                        <div className="flex flex-col items-center">
                          <div className={"h-2 w-2 rounded-full " + (i === 0 ? "bg-gold" : "bg-border-strong")} />
                          {i < timeline.length - 1 && <div className="mt-1 w-px flex-1 bg-border" />}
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
                      <span className="text-foreground">{d.nextAction}</span>
                      <StatusChip tone="warning">{new Date(d.nextDate).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</StatusChip>
                    </li>
                    <li className="flex items-center justify-between gap-3">
                      <span className="text-muted-foreground">Pièces complémentaires</span>
                      <StatusChip tone="neutral">10 août</StatusChip>
                    </li>
                  </ul>
                </Panel>

                <Panel title={t("dossier.overview.missingDocs")}>
                  <ul className="space-y-2 text-sm">
                    <li className="flex items-center gap-2 text-foreground"><CircleAlert className="h-4 w-4 text-warning" /> Attestation d’assurance</li>
                    <li className="flex items-center gap-2 text-foreground"><CircleAlert className="h-4 w-4 text-warning" /> Copie CIN client</li>
                  </ul>
                </Panel>

                <Panel title={t("dossier.responsible")}>
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-navy/10 text-navy text-sm font-semibold">
                      {d.responsible.split(" ").map((n: string) => n[0]).slice(0, 2).join("")}
                    </div>
                    <div>
                      <div className="text-sm font-medium text-foreground">{d.responsible}</div>
                      <div className="text-xs text-muted-foreground">Avocat associé</div>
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
                      <div className={"h-2.5 w-2.5 rounded-full " + (i === 0 ? "bg-gold" : "bg-border-strong")} />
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
                {dossierDocs.length === 0 && <li className="px-4 py-8 text-center text-sm text-muted-foreground">Aucun document.</li>}
                {dossierDocs.map((doc) => (
                  <li key={doc.id} className="flex items-center gap-3 px-4 py-3">
                    <FileText className="h-4 w-4 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">{doc.name}</div>
                      <div className="text-xs text-muted-foreground">{doc.source} · {doc.version} · {doc.uploadedAt}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          </TabsContent>

          <TabsContent value="hearings" className="mt-6">
            <Panel>
              <div className="space-y-3 text-sm">
                <div className="flex items-center gap-3">
                  <StatusChip tone="warning" icon={<Clock className="h-3 w-3" />}>À venir</StatusChip>
                  <span className="text-foreground">{d.nextAction}</span>
                  <span className="text-muted-foreground">— {new Date(d.nextDate).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}</span>
                </div>
                <div className="flex items-center gap-3">
                  <StatusChip tone="success" icon={<CheckCircle2 className="h-3 w-3" />}>Passée</StatusChip>
                  <span className="text-foreground">Audience de mise en état — renvoi</span>
                  <span className="text-muted-foreground">— 12 juil. 2026</span>
                </div>
              </div>
            </Panel>
          </TabsContent>

          <TabsContent value="tasks" className="mt-6">
            <Panel padded={false}>
              <ul className="divide-y divide-border">
                {dossierTasks.length === 0 && <li className="px-4 py-8 text-center text-sm text-muted-foreground">Aucune tâche pour ce dossier.</li>}
                {dossierTasks.map((tk) => (
                  <li key={tk.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-foreground">{tk.title}</div>
                      <div className="text-xs text-muted-foreground">{tk.assignee}</div>
                    </div>
                    <StatusChip tone={tk.due === "late" ? "danger" : "warning"}>{tk.dueLabel}</StatusChip>
                  </li>
                ))}
              </ul>
            </Panel>
          </TabsContent>

          <TabsContent value="parties" className="mt-6">
            <Panel padded={false}>
              <ul className="divide-y divide-border">
                {parties.map((p) => (
                  <li key={p.id} className="flex items-center gap-4 px-4 py-3">
                    <div className="w-56 text-xs uppercase tracking-wider text-muted-foreground">{p.role}</div>
                    <div className="flex-1 text-sm font-medium text-foreground">{p.name}</div>
                    {p.represented && <StatusChip tone="gold">Notre client</StatusChip>}
                  </li>
                ))}
              </ul>
            </Panel>
          </TabsContent>
        </Tabs>
      </div>

      <RecordOutcomeDialog open={outcomeOpen} onOpenChange={setOutcomeOpen} />
    </AppLayout>
  );
}

function Panel({ title, children, padded = true }: { title?: string; children: React.ReactNode; padded?: boolean }) {
  return (
    <section className="rounded-lg border border-border bg-card">
      {title && <h3 className="border-b border-border px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>}
      <div className={padded ? "p-4" : ""}>{children}</div>
    </section>
  );
}

function MetaItem({ icon, label, value, accent }: { icon: React.ReactNode; label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 text-gold">{icon}</span>
      <div className="min-w-0">
        <dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt>
        <dd className={"mt-0.5 text-sm font-medium " + (accent ? "text-destructive" : "text-foreground")}>{value}</dd>
      </div>
    </div>
  );
}

function RecordOutcomeDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { t } = useI18n();
  const [step, setStep] = useState(1);
  const [result, setResult] = useState("renvoi");
  const [notes, setNotes] = useState("");
  const [nextDate, setNextDate] = useState("");
  const [nextAction, setNextAction] = useState("");

  const close = () => {
    onOpenChange(false);
    setTimeout(() => { setStep(1); setResult("renvoi"); setNotes(""); setNextDate(""); setNextAction(""); }, 200);
  };

  const submit = () => {
    onOpenChange(false);
    toast.success(t("dossier.outcome.saved"));
    setTimeout(() => { setStep(1); }, 200);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("dossier.recordOutcome")}</DialogTitle>
          <DialogDescription>Étape {step} sur 3</DialogDescription>
        </DialogHeader>

        {step === 1 && (
          <div className="space-y-4">
            <div className="text-sm font-medium text-foreground">{t("dossier.outcome.step1")}</div>
            <RadioGroup value={result} onValueChange={setResult} className="space-y-2">
              {[
                ["renvoi", "Renvoi à une date ultérieure"],
                ["mise-en-delibere", "Mise en délibéré"],
                ["jugement", "Jugement rendu"],
                ["radiation", "Radiation"],
              ].map(([v, label]) => (
                <label key={v} className="flex cursor-pointer items-center gap-3 rounded-md border border-border p-3 hover:bg-accent/50">
                  <RadioGroupItem value={v} id={v} />
                  <span className="text-sm">{label}</span>
                </label>
              ))}
            </RadioGroup>
            <div className="space-y-1.5">
              <Label htmlFor="notes">Notes ({t("common.optional")})</Label>
              <Textarea id="notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="text-sm font-medium text-foreground">{t("dossier.outcome.step2")}</div>
            <div className="space-y-1.5">
              <Label htmlFor="ndate">Prochaine date</Label>
              <Input id="ndate" type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="naction">Prochaine action</Label>
              <Input id="naction" placeholder="Ex: Déposer conclusions en réplique" value={nextAction} onChange={(e) => setNextAction(e.target.value)} />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3 rounded-md border border-border bg-surface p-4 text-sm">
            <div className="text-sm font-medium text-foreground">{t("dossier.outcome.step3")}</div>
            <ul className="space-y-1 text-muted-foreground">
              <li><span className="text-foreground">Résultat :</span> {result}</li>
              <li><span className="text-foreground">Prochaine date :</span> {nextDate || "—"}</li>
              <li><span className="text-foreground">Prochaine action :</span> {nextAction || "—"}</li>
              {notes && <li><span className="text-foreground">Notes :</span> {notes}</li>}
            </ul>
          </div>
        )}

        <DialogFooter className="justify-between sm:justify-between">
          <Button variant="outline" onClick={step === 1 ? close : () => setStep((s) => s - 1)}>
            {step === 1 ? t("common.cancel") : t("common.back")}
          </Button>
          {step < 3 ? (
            <Button className="bg-navy text-navy-foreground hover:bg-navy/90" onClick={() => setStep((s) => s + 1)}>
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
