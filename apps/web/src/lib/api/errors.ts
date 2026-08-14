import { problemDetailsSchema, type ProblemDetails } from "@dossier-calm/contracts";

/**
 * i18n keys, not Arabic text (AGENTS.md §4) — the API client stays
 * locale-agnostic and callers resolve the key via useI18n().t().
 */
export type ApiErrorMessageKey =
  | "api.error.authenticationRequired"
  | "api.error.authorizationDenied"
  | "api.error.notFound"
  | "api.error.conflict"
  | "api.error.validation"
  | "api.error.network";

export type FieldError = ProblemDetails["errors"] extends Array<infer T> | undefined ? T : never;

/**
 * Typed error thrown by the API client for every non-2xx response, network
 * failure, or malformed body. `detail` is kept for logging/debugging only —
 * never render it to the user, it may leak backend internals (AGENTS.md §4).
 * Render `messageKeyFor(error)` through i18n instead.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | undefined;
  readonly fieldErrors: FieldError[];
  readonly detail: string;

  constructor(input: {
    status: number;
    code: string;
    detail: string;
    requestId?: string;
    fieldErrors?: FieldError[];
  }) {
    super(`API error ${input.status} (${input.code})`);
    this.name = "ApiError";
    this.status = input.status;
    this.code = input.code;
    this.requestId = input.requestId;
    this.fieldErrors = input.fieldErrors ?? [];
    this.detail = input.detail;
  }
}

/** Maps a problem `code` to the Arabic i18n key that should be shown for it. */
const CODE_TO_MESSAGE_KEY: Record<string, ApiErrorMessageKey> = {
  AUTHENTICATION_REQUIRED: "api.error.authenticationRequired",
  AUTHORIZATION_DENIED: "api.error.authorizationDenied",
  RESOURCE_NOT_FOUND: "api.error.notFound",
  CONFLICT: "api.error.conflict",
  VALIDATION_FAILED: "api.error.validation",
};

/** Resolves the i18n key to render for a given `ApiError`. */
export function messageKeyFor(error: ApiError): ApiErrorMessageKey {
  return CODE_TO_MESSAGE_KEY[error.code] ?? "api.error.network";
}

/** Builds an `ApiError` from a fetch `Response` whose body may or may not be valid problem-details JSON. */
export async function apiErrorFromResponse(response: Response): Promise<ApiError> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return new ApiError({
      status: response.status,
      code: "MALFORMED_RESPONSE",
      detail: "Response body was not valid JSON.",
    });
  }

  const parsed = problemDetailsSchema.safeParse(body);
  if (!parsed.success) {
    return new ApiError({
      status: response.status,
      code: "MALFORMED_RESPONSE",
      detail: "Response body did not match the problem-details contract.",
    });
  }

  return new ApiError({
    status: parsed.data.status,
    code: parsed.data.code,
    detail: parsed.data.detail,
    requestId: parsed.data.requestId,
    fieldErrors: parsed.data.errors,
  });
}

/** Wraps a network-level failure (fetch rejected, no response reached the client). */
export function apiErrorFromNetworkFailure(): ApiError {
  return new ApiError({
    status: 0,
    code: "NETWORK_FAILURE",
    detail: "The request could not be completed.",
  });
}
