import { Body, Controller, Post, Req } from "@nestjs/common";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { AssistantService, AssistantUnavailableError } from "./assistant.service.js";

const features = new Set([
  "general",
  "dossiers",
  "clients",
  "parties",
  "deadlines",
  "hearings",
  "documents",
  "team",
  "finances",
]);

export interface AssistantRequest {
  message: string;
  context?: { currentFeature?: string };
}

@Controller("assistant")
export class AssistantController {
  constructor(private readonly assistantService: AssistantService) {}

  @Post("chat")
  @RequirePermission("dossier.view")
  async chat(@Req() request: TenantRequest, @Body() body: unknown): Promise<{ reply: string }> {
    const requestId = resolveRequestId(request);
    const input = body as AssistantRequest | null;
    const message = typeof input?.message === "string" ? input.message.trim() : "";
    const feature = input?.context?.currentFeature;

    if (!message || message.length > 1600 || (feature !== undefined && !features.has(feature))) {
      throw new ProblemDetailsException({
        status: 422,
        code: "VALIDATION_FAILED",
        title: "Validation failed",
        detail: "The assistant request is invalid.",
        requestId,
      });
    }

    try {
      return await this.assistantService.chat({
        message,
        feature: feature ?? "general",
        cabinetId: request.cabinetId as string,
        actorUserId: request.userId as string,
        membershipId: request.membershipId as string,
        requestId,
      });
    } catch (error) {
      if (error instanceof AssistantUnavailableError) {
        throw new ProblemDetailsException({
          status: 503,
          code: "SERVICE_UNAVAILABLE",
          title: "Service unavailable",
          detail: "The assistant is temporarily unavailable. Please try again shortly.",
          requestId,
        });
      }
      throw error;
    }
  }
}
