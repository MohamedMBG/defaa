"use client";

import { CalendarClock, FolderKanban, LogIn, ShieldCheck } from "lucide-react";
import { useEffect, useState, type ComponentType, type FormEvent, type ReactNode } from "react";

import { authErrorMessageKey, type AuthErrorMessageKey } from "@/lib/api/auth-errors";
import { loginNative } from "@/lib/api/session";
import { useSession } from "@/hooks/use-session";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { MowakilMark } from "@/components/brand";

/** Reads `?auth_error=` once on mount and strips it from the visible URL. */
function useAuthErrorKey(): AuthErrorMessageKey | null {
  const [key, setKey] = useState<AuthErrorMessageKey | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const resolved = authErrorMessageKey(params.get("auth_error"));
    setKey(resolved);
    if (params.has("auth_error")) {
      params.delete("auth_error");
      const query = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (query ? `?${query}` : ""));
    }
  }, []);

  return key;
}

function CenteredScreen({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm text-center">{children}</div>
    </div>
  );
}

function LoadingScreen() {
  const { t } = useI18n();
  return (
    <CenteredScreen>
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center gap-4 text-muted-foreground"
      >
        <MowakilMark className="h-14 w-14" />
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-teal" />
        <span className="text-sm">{t("auth.loading.title")}</span>
      </div>
    </CenteredScreen>
  );
}

const LOGIN_HIGHLIGHTS: { icon: ComponentType<{ className?: string }>; key: string }[] = [
  { icon: FolderKanban, key: "auth.login.highlight.dossiers" },
  { icon: CalendarClock, key: "auth.login.highlight.calendar" },
  { icon: ShieldCheck, key: "auth.login.highlight.security" },
];

/**
 * Two-panel entry screen: a navy brand panel that carries the cabinet identity
 * and a light panel that carries the single action. On narrow screens the brand
 * panel collapses to the header above the card, so the action stays first.
 */
function LoginScreen() {
  const { t } = useI18n();
  const errorKey = useAuthErrorKey();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await loginNative(email, password);
      window.location.reload();
    } catch {
      setError(t("auth.login.error"));
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-navy px-12 py-14 text-navy-foreground lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(110% 80% at 100% 0%, color-mix(in oklab, var(--teal) 45%, transparent) 0%, transparent 60%), radial-gradient(80% 60% at 0% 100%, color-mix(in oklab, var(--gold) 14%, transparent) 0%, transparent 60%)",
          }}
        />
        <div className="relative flex items-center gap-3">
          <MowakilMark className="h-28 w-28" />
          <div>
            <p className="text-display text-2xl leading-none">{t("app.brand")}</p>
            <p className="text-wordmark-latin mt-1.5 text-[10px] text-navy-muted">
              {t("app.brand.latin")}
            </p>
          </div>
        </div>

        <div className="relative">
          <h2 className="text-display max-w-md text-3xl leading-snug">{t("auth.login.pitch")}</h2>
          <ul className="mt-8 space-y-4">
            {LOGIN_HIGHLIGHTS.map(({ icon: Icon, key }) => (
              <li key={key} className="flex items-center gap-3 text-sm text-navy-foreground/85">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white/8 text-gold ring-1 ring-white/10">
                  <Icon className="h-4 w-4" />
                </span>
                {t(key)}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-navy-muted">{t("auth.login.legal")}</p>
      </aside>

      <main className="flex min-h-screen items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex flex-col items-center gap-3 text-center lg:hidden">
            <MowakilMark className="h-24 w-24" />
            <div>
              <h1 className="text-display text-3xl leading-none text-foreground">
                {t("app.brand")}
              </h1>
              <p className="text-wordmark-latin mt-2 text-[10px] text-muted-foreground">
                {t("app.brand.latin")}
              </p>
              <p className="mt-2 text-sm text-muted-foreground">{t("app.brand.sub")}</p>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
            <h2 className="text-xl font-semibold text-foreground">{t("auth.login.title")}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {t("auth.login.subtitle")}
            </p>

            {(errorKey || error) && (
              <p
                role="alert"
                className="mt-5 rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {error ?? t(errorKey!)}
              </p>
            )}

            <form onSubmit={submit} className="mt-6 space-y-4">
              <input
                aria-label={t("auth.signup.email")}
                type="email"
                required
                dir="ltr"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <input
                aria-label={t("auth.signup.password")}
                type="password"
                required
                dir="ltr"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <Button
                size="lg"
                type="submit"
                disabled={saving}
                className="w-full bg-primary text-primary-foreground shadow-sm hover:bg-primary/90"
              >
                <LogIn className="rtl-flip" />
                {saving ? t("auth.signup.saving") : t("auth.login.button")}
              </Button>
            </form>

            <a href="/signup" className="mt-4 block text-center text-sm text-teal underline">
              {t("auth.login.signup")}
            </a>

            <p className="mt-4 text-center text-xs leading-relaxed text-muted-foreground">
              {t("auth.login.sso")}
            </p>

            <div className="mt-6 border-t border-border pt-4">
              <p className="text-center text-xs text-muted-foreground">{t("auth.login.help")}</p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function SuspendedScreen() {
  const { t } = useI18n();
  const { logout, isLoggingOut } = useSession();

  return (
    <CenteredScreen>
      <div className="rounded-xl border border-border bg-card p-6 text-center shadow-sm sm:p-8">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-warning/15 text-warning">
          <ShieldCheck className="h-5 w-5" aria-hidden />
        </span>
        <h1 className="mt-4 text-lg font-semibold text-foreground">{t("auth.suspended.title")}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {t("auth.suspended.subtitle")}
        </p>
        <Button variant="outline" className="mt-6 w-full" onClick={logout} disabled={isLoggingOut}>
          {t("top.logout")}
        </Button>
      </div>
    </CenteredScreen>
  );
}

/**
 * Gates the whole app on session status. Anonymous and suspended visitors
 * never see the app shell, protected navigation, or mock data underneath —
 * `children` (the routed app) only renders once `status === "authenticated"`.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const { status } = useSession();

  if (status === "loading") return <LoadingScreen />;
  // Public onboarding is intentionally outside the authenticated shell.
  if (typeof window !== "undefined" && window.location.pathname === "/signup")
    return <>{children}</>;
  if (status === "anonymous") return <LoginScreen />;
  if (status === "suspended") return <SuspendedScreen />;
  return <>{children}</>;
}
