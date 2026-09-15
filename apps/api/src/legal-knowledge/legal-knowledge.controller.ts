import { legalAskSchema, type LegalAnswer, type LegalCodeSummary } from "@defaa/contracts";
import { Body, Controller, Get, Post, Req } from "@nestjs/common";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { LegalAnswerService, LegalKnowledgeUnavailableError } from "./legal-answer.service.js";
import { LegalCatalogService } from "./legal-catalog.service.js";

/**
 * قاعدة المعرفة القانونية — grounded answers over the Moroccan legal corpus.
 *
 * Both routes need `dossier.view`, the same permission the rest of the
 * assistant uses: reading the law is part of working a file, and nothing here
 * reads or writes a legal record. The cabinet and the caller come from the
 * session alone — no request body may name a cabinet, a dossier, or a client,
 * so a question can never be used to reach across a tenant boundary.
 */
@Controller("legal")
export class LegalKnowledgeController {
  constructor(
    private readonly answers: LegalAnswerService,
    private readonly catalog: LegalCatalogService,
  ) {}

  @Post("ask")
  @RequirePermission("dossier.view")
  async ask(@Req() request: TenantRequest, @Body() body: unknown): Promise<LegalAnswer> {
    const requestId = resolveRequestId(request);
    const parsed = legalAskSchema.safeParse(body);

    if (!parsed.success) {
      throw new ProblemDetailsException({
        status: 422,
        code: "VALIDATION_FAILED",
        title: "Validation failed",
        detail: "The legal question is invalid.",
        requestId,
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join(".") || "question",
          code: "INVALID",
          messageKey: "validation.invalid",
        })),
      });
    }

    try {
      return await this.answers.ask({
        question: parsed.data.question,
        includeHistorical: parsed.data.includeHistorical,
        ...(parsed.data.asOfDate ? { asOfDate: parsed.data.asOfDate } : {}),
        ...(parsed.data.conversation ? { conversation: parsed.data.conversation } : {}),
        cabinetId: request.cabinetId as string,
        actorUserId: request.userId as string,
        membershipId: request.membershipId as string,
        requestId,
      });
    } catch (error) {
      if (error instanceof LegalKnowledgeUnavailableError) {
        // The internal cause — no credential, provider refusal, malformed model
        // output — is already in the logs. What reaches the caller says only
        // that the capability is momentarily unavailable, because none of those
        // distinctions changes what a lawyer can do about it.
        throw new ProblemDetailsException({
          status: 503,
          code: "SERVICE_UNAVAILABLE",
          title: "Service unavailable",
          detail: "The legal knowledge base is temporarily unavailable. Please try again shortly.",
          requestId,
        });
      }
      throw error;
    }
  }

  /**
   * The laws the corpus knows about and how much of each is stored. A lawyer
   * has to be able to see the coverage they are relying on: an empty law in the
   * catalog answers nothing, and that has to be visible rather than inferred
   * from a run of insufficient-source responses.
   */
  @Get("codes")
  @RequirePermission("dossier.view")
  async codes(): Promise<{ codes: LegalCodeSummary[] }> {
    return { codes: await this.catalog.summaries() };
  }
}
