import { apiErrorFromNetworkFailure, apiErrorFromResponse } from "./errors";

const API_BASE = "/api/v1";

type Method = "GET" | "POST" | "PATCH" | "DELETE";

/**
 * Notified on every 401 response, regardless of which call triggered it, so
 * the session layer can drop stale session state in one place instead of
 * every call site re-deriving "was this the session query." The handler must
 * only replace cached state (e.g. `queryClient.setQueryData`) — never trigger
 * a refetch from here, or an expired session would loop refetch -> 401 -> refetch.
 */
let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

async function request<T>(
  method: Method,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const init: RequestInit = {
    method,
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    ...(signal ? { signal } : {}),
  };

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, init);
  } catch {
    throw apiErrorFromNetworkFailure();
  }

  if (!response.ok) {
    const error = await apiErrorFromResponse(response);
    if (response.status === 401) onUnauthorized?.();
    throw error;
  }

  if (response.status === 204) {
    return undefined as T;
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw await apiErrorFromResponse(response);
  }
}

export const apiClient = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>("GET", path, undefined, signal),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
  delete: <T>(path: string) => request<T>("DELETE", path),
};
