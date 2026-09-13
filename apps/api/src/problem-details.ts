import type { ProblemDetails } from "@dossier-calm/contracts";
import { HttpException } from "@nestjs/common";

const PROBLEM_BASE_URL = "https://dossier-calm.invalid/problems";

export type ProblemCode =
  | "AUTHENTICATION_REQUIRED"
  | "AUTHORIZATION_DENIED"
  | "RESOURCE_NOT_FOUND"
  | "VALIDATION_FAILED"
  | "CONFLICT"
  | "LICENSE_REQUIRED"
  | "LICENSE_INVALID"
  /**
   * A dependency the endpoint needs is not configured or not reachable — for
   * example object storage when the S3 settings are absent. Distinct from
   * CONFLICT: nothing about the request is wrong, and retrying it after the
   * deployment is fixed will succeed.
   */
  | "SERVICE_UNAVAILABLE";

export interface ProblemDetailsInput {
  status: number;
  code: ProblemCode;
  title: string;
  detail: string;
  requestId: string;
  errors?: ProblemDetails["errors"];
}

export class ProblemDetailsException extends HttpException {
  readonly problem: ProblemDetails;

  constructor(input: ProblemDetailsInput) {
    const problem = createProblemDetails(input);
    super(problem, problem.status);
    this.problem = problem;
  }
}

export function createProblemDetails(input: ProblemDetailsInput): ProblemDetails {
  return {
    type: `${PROBLEM_BASE_URL}/${input.code.toLowerCase().replaceAll("_", "-")}`,
    title: input.title,
    status: input.status,
    code: input.code,
    detail: input.detail,
    requestId: input.requestId,
    ...(input.errors ? { errors: input.errors } : {}),
  };
}

export function getProblemDetailsBody(error: unknown): ProblemDetails | undefined {
  if (error instanceof ProblemDetailsException) return error.problem;
  return undefined;
}
