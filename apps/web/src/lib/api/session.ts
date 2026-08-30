import { sessionIdentitySchema, type SessionIdentity } from "@dossier-calm/contracts";

import { apiClient } from "./client";
import { ApiError } from "./errors";

/**
 * Fetches the caller's own session. Resolves to `null` for a 401
 * (no session) rather than throwing — that is an expected, common outcome
 * for an anonymous visitor, not an error condition callers must catch.
 * Any other failure (network, 5xx, malformed body) propagates as `ApiError`.
 */
export async function fetchSession(): Promise<SessionIdentity | null> {
  try {
    const body = await apiClient.get<unknown>("/auth/session");
    return sessionIdentitySchema.parse(body);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

/** Full browser navigation, never a fetch — this is an OIDC redirect chain. */
export function navigateToLogin(): void {
  window.location.assign("/api/v1/auth/login");
}

export async function loginNative(email: string, password: string): Promise<void> {
  await apiClient.post<void>("/auth/login", { email, password });
}

export async function logout(): Promise<void> {
  await apiClient.post<void>("/auth/logout");
}
