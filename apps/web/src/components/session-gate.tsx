import { useEffect, useState, type ReactNode } from "react";

import { authErrorMessageKey, type AuthErrorMessageKey } from "@/lib/api/auth-errors";
import { navigateToLogin } from "@/lib/api/session";
import { useSession } from "@/hooks/use-session";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";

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
        className="flex flex-col items-center gap-3 text-muted-foreground"
      >
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-gold" />
        <span className="text-sm">{t("auth.loading.title")}</span>
      </div>
    </CenteredScreen>
  );
}

function LoginScreen() {
  const { t } = useI18n();
  const errorKey = useAuthErrorKey();

  return (
    <CenteredScreen>
      <h1 className="text-display text-2xl text-foreground">{t("app.brand")}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t("app.brand.sub")}</p>

      <h2 className="mt-8 text-lg font-semibold text-foreground">{t("auth.login.title")}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{t("auth.login.subtitle")}</p>

      {errorKey && (
        <p
          role="alert"
          className="mt-4 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {t(errorKey)}
        </p>
      )}

      <Button
        className="mt-6 w-full bg-navy text-navy-foreground hover:bg-navy/90"
        onClick={navigateToLogin}
      >
        {t("auth.login.button")}
      </Button>
    </CenteredScreen>
  );
}

function SuspendedScreen() {
  const { t } = useI18n();
  const { logout, isLoggingOut } = useSession();

  return (
    <CenteredScreen>
      <h1 className="text-lg font-semibold text-foreground">{t("auth.suspended.title")}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{t("auth.suspended.subtitle")}</p>
      <Button variant="outline" className="mt-6 w-full" onClick={logout} disabled={isLoggingOut}>
        {t("top.logout")}
      </Button>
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
  if (status === "anonymous") return <LoginScreen />;
  if (status === "suspended") return <SuspendedScreen />;
  return <>{children}</>;
}
