"use client";

import type { SessionIdentity } from "@dossier-calm/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { setUnauthorizedHandler } from "@/lib/api/client";
import { fetchSession, logout as logoutRequest } from "@/lib/api/session";
import { setSessionIdentity } from "@/lib/session";

export const SESSION_QUERY_KEY = ["session"] as const;

export type SessionStatus = "loading" | "anonymous" | "suspended" | "authenticated";

interface SessionContextValue {
  status: SessionStatus;
  identity: SessionIdentity | null;
  logout: () => void;
  isLoggingOut: boolean;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/**
 * Resolves the caller's session client-side only (`enabled: isBrowser`). The
 * server render always reports `"loading"`, matching the client's first
 * paint before the query settles — that keeps SSR and hydration identical
 * and avoids ever forwarding one request's cookies into another's render
 * (there is no server-side session fetch to leak in the first place).
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const isBrowser = typeof window !== "undefined";
  // Protected children must not render until the module-level affordance
  // subject has been synchronized with the exact session response. Without
  // this barrier, React renders children before effects run and every `can()`
  // call observes the previous deny-all subject on the first authenticated
  // paint. The live app then stays falsely permission-denied because mutating
  // that subject alone does not schedule another render.
  const [appliedIdentity, setAppliedIdentity] = useState<SessionIdentity | null | undefined>(
    undefined,
  );

  const query = useQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: fetchSession,
    enabled: isBrowser,
    retry: false,
    staleTime: 60_000,
  });

  useEffect(() => {
    const identity = query.data ?? null;
    setSessionIdentity(identity);
    setAppliedIdentity(identity);
  }, [query.data]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      queryClient.setQueryData(SESSION_QUERY_KEY, null);
    });
    return () => setUnauthorizedHandler(null);
  }, [queryClient]);

  const logoutMutation = useMutation({
    mutationFn: logoutRequest,
    onSettled: () => {
      queryClient.clear();
      queryClient.setQueryData(SESSION_QUERY_KEY, null);
    },
  });

  const status: SessionStatus = useMemo(() => {
    if (!isBrowser || query.isPending) return "loading";
    if ((query.data ?? null) !== appliedIdentity) return "loading";
    if (query.isError || !query.data) return "anonymous";
    return query.data.membership.status === "ACTIVE" ? "authenticated" : "suspended";
  }, [isBrowser, query.isPending, query.isError, query.data, appliedIdentity]);

  const value = useMemo<SessionContextValue>(
    () => ({
      status,
      identity: query.data ?? null,
      logout: () => logoutMutation.mutate(),
      isLoggingOut: logoutMutation.isPending,
    }),
    [status, query.data, logoutMutation],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used within SessionProvider");
  return ctx;
}
