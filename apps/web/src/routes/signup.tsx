import { createFileRoute, Link } from "@tanstack/react-router";
import { FormEvent, useState } from "react";

import { DefaaMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { registerAccount } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/signup")({ component: SignupPage });

function SignupPage() {
  const { t } = useI18n();
  const [form, setForm] = useState({
    displayName: "",
    cabinetName: "",
    email: "",
    password: "",
    inviteToken:
      new URLSearchParams(typeof window === "undefined" ? "" : window.location.search).get(
        "invite",
      ) ?? undefined,
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await registerAccount(form);
      window.location.assign("/");
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? t("auth.signup.exists")
          : t("auth.signup.error"),
      );
      setSaving(false);
    }
  }

  return (
    <main
      className="flex min-h-screen items-center justify-center bg-background px-4 py-12"
      dir="rtl"
    >
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
        <div className="mb-6 flex items-center gap-4">
          <DefaaMark className="h-24 w-24 shrink-0" />
          <div>
            <h1 className="text-xl font-semibold">{t("auth.signup.title")}</h1>
            <p className="text-xs text-muted-foreground">{t("app.brand.sub")}</p>
          </div>
        </div>
        {error && (
          <p
            role="alert"
            className="mb-4 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
          >
            {error}
          </p>
        )}
        <form onSubmit={submit} className="space-y-4">
          <div>
            <Label htmlFor="signup-name" required>
              {t("auth.signup.name")}
            </Label>
            <Input
              id="signup-name"
              required
              value={form.displayName}
              onChange={(e) => setForm({ ...form, displayName: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="signup-cabinet" required>
              {t("auth.signup.cabinet")}
            </Label>
            <Input
              id="signup-cabinet"
              required
              value={form.cabinetName}
              onChange={(e) => setForm({ ...form, cabinetName: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="signup-email" required>
              {t("auth.signup.email")}
            </Label>
            <Input
              id="signup-email"
              type="email"
              dir="ltr"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="signup-password" required>
              {t("auth.signup.password")}
            </Label>
            <PasswordInput
              id="signup-password"
              autoComplete="new-password"
              minLength={12}
              dir="ltr"
              required
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
            <p className="mt-1 text-xs text-muted-foreground">{t("auth.signup.passwordHint")}</p>
          </div>
          <Button className="w-full" type="submit" disabled={saving}>
            {saving ? t("auth.signup.saving") : t("auth.signup.submit")}
          </Button>
        </form>
        <p className="mt-5 text-center text-sm text-muted-foreground">
          <Link className="text-teal underline" to="/">
            {t("auth.signup.login")}
          </Link>
        </p>
      </div>
    </main>
  );
}
