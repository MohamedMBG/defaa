import { createFileRoute } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { StatusChip } from "@/components/status-chip";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/lib/i18n";
import { cabinetMembers, type CabinetMember } from "@/lib/mock-data";
import { useState } from "react";
import { Info } from "lucide-react";

export const Route = createFileRoute("/equipe")({
  head: () => ({
    meta: [
      { title: "المساعدون — مكتب الفجر" },
      {
        name: "description",
        content: "أعضاء المكتب وصفاتهم وصلاحياتهم ووصولهم إلى الملفات.",
      },
      { property: "og:title", content: "المساعدون — مكتب الفجر" },
      { property: "og:description", content: "إدارة أعضاء المكتب وصلاحياتهم." },
    ],
  }),
  component: AssistantsPage,
});

function accessLabel(a: CabinetMember["access"], t: (k: string) => string) {
  return {
    all: t("assistants.access.all"),
    assigned: t("assistants.access.assigned"),
    selected: t("assistants.access.selected"),
    allExcept: t("assistants.access.allExcept"),
  }[a];
}

function AssistantsPage() {
  const { t, dir } = useI18n();
  const [selected, setSelected] = useState<CabinetMember | null>(null);

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1200px]">
        <div>
          <h1 className="text-display text-3xl text-foreground md:text-4xl">
            {t("assistants.title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("assistants.subtitle")}</p>
        </div>

        <div className="mt-6 overflow-hidden rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface text-xs uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-3 text-start font-medium">{t("assistants.col.name")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("assistants.col.role")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("assistants.col.status")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("assistants.col.access")}</th>
                <th className="px-4 py-3 text-end font-medium">{t("assistants.col.dossiers")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {cabinetMembers.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-muted-foreground">
                    {t("assistants.empty")}
                  </td>
                </tr>
              )}
              {cabinetMembers.map((m) => (
                <tr
                  key={m.id}
                  className="cursor-pointer hover:bg-accent/50"
                  onClick={() => setSelected(m)}
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-navy/10 text-xs font-semibold text-navy">
                        {m.initials}
                      </div>
                      <span className="font-medium text-foreground">{m.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{m.role}</td>
                  <td className="px-4 py-3">
                    <StatusChip tone={m.status === "active" ? "success" : "neutral"}>
                      {m.status === "active" ? t("status.active") : t("status.inactive")}
                    </StatusChip>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{accessLabel(m.access, t)}</td>
                  <td className="px-4 py-3 text-end tabular-nums text-foreground">
                    {m.dossierCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Sheet open={!!selected} onOpenChange={(v) => !v && setSelected(null)}>
        <SheetContent
          side={dir === "rtl" ? "left" : "right"}
          className="w-full sm:max-w-md overflow-y-auto"
        >
          {selected && (
            <>
              <SheetHeader>
                <SheetTitle>{selected.name}</SheetTitle>
                <SheetDescription>{selected.role}</SheetDescription>
              </SheetHeader>

              <div className="mt-6 space-y-6">
                <div className="rounded-md border border-border bg-surface p-3 text-xs text-muted-foreground">
                  <Info className="me-1.5 inline h-3.5 w-3.5 align-[-2px] text-gold" />
                  {t("assistants.panel.note")}
                </div>

                <div>
                  <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("assistants.panel.access")}
                  </h4>
                  <RadioGroup defaultValue={selected.access} className="space-y-2">
                    {(["all", "allExcept", "assigned", "selected"] as const).map((a) => (
                      <label
                        key={a}
                        className="flex cursor-pointer items-center gap-3 rounded-md border border-border p-3 hover:bg-accent/50"
                      >
                        <RadioGroupItem value={a} id={"acc-" + a} />
                        <span className="text-sm">{accessLabel(a, t)}</span>
                      </label>
                    ))}
                  </RadioGroup>
                </div>

                <div>
                  <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("assistants.panel.permissions")}
                  </h4>
                  <div className="divide-y divide-border rounded-md border border-border">
                    {(["finances", "team", "settings", "delete"] as const).map((k) => (
                      <div key={k} className="flex items-center justify-between gap-4 px-3 py-3">
                        <Label htmlFor={"perm-" + k} className="text-sm font-normal">
                          {t("assistants.perm." + k)}
                        </Label>
                        <Switch
                          id={"perm-" + k}
                          defaultChecked={
                            selected.permissions[k as keyof CabinetMember["permissions"]]
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </AppLayout>
  );
}
