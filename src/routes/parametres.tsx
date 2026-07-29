import { createFileRoute } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/lib/i18n";
import { toast } from "sonner";

export const Route = createFileRoute("/parametres")({
  head: () => ({
    meta: [
      { title: "Paramètres — Cabinet Al Fajr" },
      {
        name: "description",
        content: "Préférences du cabinet : identité, langue, fuseau horaire et notifications.",
      },
      { property: "og:title", content: "Paramètres — Cabinet Al Fajr" },
      { property: "og:description", content: "Ajustez vos préférences." },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const { t, lang, setLang } = useI18n();

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    toast.success(t("settings.saved"));
  };

  return (
    <AppLayout>
      <div className="mx-auto max-w-3xl">
        <div>
          <h1 className="text-display text-3xl text-foreground md:text-4xl">
            {t("settings.title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("settings.subtitle")}</p>
        </div>

        <form onSubmit={save} className="mt-8 space-y-8">
          <Section title={t("settings.identity")}>
            <Field label={t("settings.identity.name")}>
              <Input defaultValue="Cabinet Al Fajr" />
            </Field>
            <Field label={t("settings.identity.address")}>
              <Input defaultValue="12, rue Ibn Sina — Casablanca, Maroc" />
            </Field>
            <Field label={t("settings.identity.ice")}>
              <Input defaultValue="001234567000089" />
            </Field>
          </Section>

          <Section title={t("settings.locale")}>
            <Field label={t("settings.locale.lang")}>
              <Select value={lang} onValueChange={(v) => setLang(v as "fr" | "ar")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fr">Français</SelectItem>
                  <SelectItem value="ar">العربية</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label={t("settings.locale.tz")}>
              <Input defaultValue="Africa/Casablanca" readOnly />
            </Field>
          </Section>

          <Section title={t("settings.notif")}>
            <ToggleField id="n1" label={t("settings.notif.email")} defaultChecked />
            <ToggleField id="n2" label={t("settings.notif.deadline")} defaultChecked />
            <ToggleField id="n3" label={t("settings.notif.assignment")} />
          </Section>

          <div className="flex justify-end">
            <Button type="submit" className="bg-navy text-navy-foreground hover:bg-navy/90">
              {t("settings.save")}
            </Button>
          </div>
        </form>
      </div>
    </AppLayout>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-card">
      <h2 className="border-b border-border px-5 py-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        {title}
      </h2>
      <div className="space-y-4 p-5">{children}</div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 items-center gap-2 md:grid-cols-[220px_1fr]">
      <Label className="text-sm text-muted-foreground">{label}</Label>
      <div>{children}</div>
    </div>
  );
}

function ToggleField({
  id,
  label,
  defaultChecked,
}: {
  id: string;
  label: string;
  defaultChecked?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <Label htmlFor={id} className="text-sm font-normal">
        {label}
      </Label>
      <Switch id={id} defaultChecked={defaultChecked} />
    </div>
  );
}
