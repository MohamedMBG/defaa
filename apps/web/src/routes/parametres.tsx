import { createFileRoute } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n";
import { useForm } from "react-hook-form";
import { useEffect } from "react";
import { toast } from "sonner";
import { Save, Undo2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { getSettings, updateSettings, type Settings } from "@/lib/api/settings";
import { can } from "@/lib/session";
import { LicensePanel } from "@/components/license-panel";

export const Route = createFileRoute("/parametres")({
  head: () => ({
    meta: [
      { title: "الإعدادات — موكل" },
      {
        name: "description",
        content: "إعدادات المكتب: الهوية، المنطقة الزمنية والإشعارات.",
      },
      { property: "og:title", content: "الإعدادات — موكل" },
      { property: "og:description", content: "إعدادات المكتب وحسابك." },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const canManage = can("cabinet.manage");
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: getSettings,
    enabled: canManage,
  });
  const form = useForm<Settings>({
    defaultValues: {
      name: "",
      address: "",
      ice: "",
      timezone: "Africa/Casablanca",
      notifEmail: true,
      notifDeadline: true,
      notifAssignment: false,
    },
  });
  useEffect(() => {
    if (settingsQuery.data) form.reset(settingsQuery.data);
  }, [form, settingsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: updateSettings,
    onSuccess: async (data) => {
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
      form.reset(data);
      toast.success(t("settings.saved"));
    },
    onError: (error) =>
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network")),
  });
  const { formState, reset, handleSubmit } = form;
  const isDirty = formState.isDirty;

  const onSubmit = (data: Settings) => saveMutation.mutate(data);

  if (!canManage || settingsQuery.isError) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center text-sm text-muted-foreground">
          {t(settingsQuery.isError ? "settings.error.load" : "api.error.authorizationDenied")}
        </div>
      </AppLayout>
    );
  }

  if (settingsQuery.isPending) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-3xl py-16 text-center text-sm text-muted-foreground">
          {t("settings.loading")}
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="mx-auto max-w-3xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-display text-3xl text-foreground md:text-4xl">
              {t("settings.title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("settings.subtitle")}</p>
          </div>
          {isDirty && (
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-gold/20 px-3 py-1 text-xs font-medium text-gold-foreground ring-1 ring-gold/40">
              {t("settings.unsaved")}
            </span>
          )}
        </div>

        <LicensePanel />
        <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-8">
          <Section title={t("settings.identity")}>
            <Field label={t("settings.identity.name")} htmlFor="settings-name">
              <Input id="settings-name" {...form.register("name")} />
            </Field>
            <Field label={t("settings.identity.address")} htmlFor="settings-address">
              <Input id="settings-address" {...form.register("address")} />
            </Field>
            <Field label={t("settings.identity.ice")} htmlFor="settings-ice">
              <Input id="settings-ice" {...form.register("ice")} />
            </Field>
          </Section>

          <Section title={t("settings.locale")}>
            <Field label={t("settings.locale.tz")} htmlFor="settings-tz">
              <Input id="settings-tz" {...form.register("timezone")} readOnly />
            </Field>
          </Section>

          <Section title={t("settings.notif")}>
            <ToggleField
              id="n1"
              label={t("settings.notif.email")}
              checked={form.watch("notifEmail")}
              onCheckedChange={(v) => form.setValue("notifEmail", v, { shouldDirty: true })}
            />
            <ToggleField
              id="n2"
              label={t("settings.notif.deadline")}
              checked={form.watch("notifDeadline")}
              onCheckedChange={(v) => form.setValue("notifDeadline", v, { shouldDirty: true })}
            />
            <ToggleField
              id="n3"
              label={t("settings.notif.assignment")}
              checked={form.watch("notifAssignment")}
              onCheckedChange={(v) => form.setValue("notifAssignment", v, { shouldDirty: true })}
            />
          </Section>

          <div className="flex items-center justify-end gap-3">
            {isDirty && (
              <Button
                type="button"
                variant="outline"
                onClick={() => settingsQuery.data && reset(settingsQuery.data)}
              >
                <Undo2 className="me-1.5 h-4 w-4" /> {t("common.cancel")}
              </Button>
            )}
            <Button
              type="submit"
              disabled={!isDirty || saveMutation.isPending}
              className="bg-navy text-navy-foreground hover:bg-navy/90"
            >
              <Save className="me-1.5 h-4 w-4" /> {t("settings.save")}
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

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 items-center gap-2 md:grid-cols-[220px_1fr]">
      <Label htmlFor={htmlFor} className="text-sm text-muted-foreground">
        {label}
      </Label>
      <div>{children}</div>
    </div>
  );
}

function ToggleField({
  id,
  label,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <Label htmlFor={id} className="text-sm font-normal">
        {label}
      </Label>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}
