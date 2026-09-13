import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/hooks/use-session";
import { activateLicense, getLicense } from "@/lib/api/license";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";
import { Button } from "./ui/button";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";

export function useLicense() {
  const { identity, status } = useSession();
  return useQuery({
    queryKey: ["license", identity?.cabinet.id],
    queryFn: getLicense,
    enabled: status === "authenticated",
    refetchInterval: 60_000,
    staleTime: 30_000,
    retry: 1,
  });
}

export function LicenseBanner() {
  const { t } = useI18n();
  const query = useLicense();
  if (!query.data || (query.data.canWrite && query.data.status !== "EXPIRING")) return null;
  return (
    <div
      role="status"
      className="mb-4 rounded-lg border border-gold/50 bg-gold/10 p-4 text-sm text-foreground"
    >
      <p>
        {t(query.data.status === "EXPIRING" ? "license.expiringNotice" : "license.readOnlyNotice")}
      </p>
      {can("cabinet.manage") ? (
        <a
          href="/parametres#license"
          className="mt-2 inline-block font-medium underline underline-offset-4"
        >
          {t("license.manage")}
        </a>
      ) : (
        <p className="mt-1">{t("license.contactAdmin")}</p>
      )}
    </div>
  );
}

export function LicensePanel() {
  const { t } = useI18n();
  const query = useLicense();
  const queryClient = useQueryClient();
  const [token, setToken] = useState("");
  const mutation = useMutation({
    mutationFn: activateLicense,
    onSuccess: async () => {
      setToken("");
      await queryClient.invalidateQueries({ queryKey: ["license"] });
    },
  });
  return (
    <section
      id="license"
      aria-labelledby="license-title"
      className="mt-8 rounded-lg border border-border bg-card"
    >
      <h2 id="license-title" className="border-b border-border px-5 py-3 text-sm font-semibold">
        {t("license.title")}
      </h2>
      <div className="space-y-4 p-5">
        {query.isPending ? (
          <div
            aria-busy="true"
            className="h-20 animate-pulse rounded bg-muted motion-reduce:animate-none"
          >
            <span className="sr-only">{t("license.loading")}</span>
          </div>
        ) : query.isError ? (
          <div role="alert">
            <p>{t("license.loadError")}</p>
            <Button variant="outline" onClick={() => void query.refetch()}>
              {t("license.retry")}
            </Button>
          </div>
        ) : (
          <>
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-muted-foreground">{t("license.status")}</dt>
                <dd className="mt-1 font-medium">{t(`license.status.${query.data.status}`)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t("license.cabinetId")}</dt>
                <dd dir="ltr" className="mt-1 select-all break-all text-start font-mono">
                  {query.data.cabinetId}
                </dd>
              </div>
              {query.data.licenseId && (
                <div>
                  <dt className="text-muted-foreground">{t("license.expiresAt")}</dt>
                  <dd>
                    {query.data.expiresAt
                      ? new Intl.DateTimeFormat("ar-MA", {
                          dateStyle: "long",
                          timeStyle: "short",
                          timeZone: "Africa/Casablanca",
                        }).format(new Date(query.data.expiresAt))
                      : t("license.permanent")}
                  </dd>
                </div>
              )}
            </dl>
            {query.data.status !== "DISABLED" && (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  mutation.mutate(token.trim());
                }}
              >
                <p id="license-help" className="text-sm text-muted-foreground">
                  {t("license.help")}
                </p>
                <Label htmlFor="license-token">{t("license.token")}</Label>
                <Textarea
                  id="license-token"
                  dir="ltr"
                  aria-describedby="license-help"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={4096}
                  required
                  value={token}
                  onChange={(event) => {
                    setToken(event.target.value);
                    mutation.reset();
                  }}
                  className="font-mono text-xs"
                />
                {mutation.isError && (
                  <p role="alert" className="text-sm text-destructive">
                    {t(
                      mutation.error instanceof ApiError
                        ? messageKeyFor(mutation.error)
                        : "api.error.network",
                    )}
                  </p>
                )}
                {mutation.isSuccess && (
                  <p role="status" className="text-sm">
                    {t("license.activated")}
                  </p>
                )}
                <Button type="submit" disabled={!token.trim() || mutation.isPending}>
                  {t(mutation.isPending ? "license.activating" : "license.activate")}
                </Button>
              </form>
            )}
          </>
        )}
      </div>
    </section>
  );
}
