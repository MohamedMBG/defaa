import { apiErrorFromNetworkFailure, apiErrorFromResponse } from "./errors";

const API_BASE = "/api/v1";

type Method = "GET" | "POST" | "PATCH" | "DELETE";
type RequestOptions = { signal?: AbortSignal };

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
  // FormData carries its own multipart boundary, which only the browser can
  // generate. Setting Content-Type by hand here would omit that boundary and
  // the server would reject the body as malformed.
  const isFormData = body instanceof FormData;
  const init: RequestInit = {
    method,
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(body !== undefined && !isFormData ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: isFormData ? body : JSON.stringify(body) } : {}),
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
  get: <T>(path: string, options?: AbortSignal | RequestOptions) =>
    request<T>("GET", path, undefined, options instanceof AbortSignal ? options : options?.signal),
  getBlob: async (path: string): Promise<Blob> => {
    let response: Response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        credentials: "include",
        headers: { Accept: "application/pdf" },
      });
    } catch {
      throw apiErrorFromNetworkFailure();
    }
    if (!response.ok) {
      const error = await apiErrorFromResponse(response);
      if (response.status === 401) onUnauthorized?.();
      throw error;
    }
    return response.blob();
  },
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("POST", path, body, options?.signal),
  /** Multipart POST, for endpoints that take a file rather than a JSON body. */
  postForm: <T>(path: string, body: FormData) => request<T>("POST", path, body),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("PATCH", path, body, options?.signal),
  delete: <T>(path: string, options?: RequestOptions) =>
    request<T>("DELETE", path, undefined, options?.signal),
};
