import type { LegalKnowledgeConfig } from "@dossier-calm/config";
import { groqLegalAnswerSchema, type LegalAnswer } from "@dossier-calm/contracts";
import { createLogger } from "@dossier-calm/observability";
import { Inject, Injectable } from "@nestjs/common";

import { AuditService } from "../audit/audit.service.js";
import { buildSourceBlock, validateCitations } from "./legal-citation.validator.js";
import { LEGAL_KNOWLEDGE_CONFIG } from "./legal-knowledge.config.js";
import { INSUFFICIENT_SOURCES_ANSWER } from "./legal-relevance.js";
import { LegalRetrievalService } from "./legal-retrieval.service.js";

/**
 * Grounded legal answering.
 *
 * The division of labour is the whole point of this service. The database
 * decides what Moroccan law says; the model decides how to explain it. Groq is
 * given the passages the retriever selected and nothing else, and it is asked
 * to reason, structure, and summarise — never to recall. Its knowledge of
 * Moroccan law is treated as unusable, because a model that half-remembers an
 * article number produces something a lawyer cannot check and may act on.
 *
 * Three gates stand between a question and an answer, and any of them can stop
 * it. Retrieval must find supporting passages; the model's output must parse
 * against the schema; and every citation it makes must resolve to a passage it
 * was actually handed. Failing any of them yields the insufficient-sources
 * answer, which is a legitimate professional response rather than an error.
 */

export class LegalKnowledgeUnavailableError extends Error {}

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_TIMEOUT_MS = 30_000;
const MAX_REQUESTS_PER_MINUTE = 10;
const REQUEST_WINDOW_MS = 60_000;

export interface LegalAskInput {
  question: string;
  includeHistorical: boolean;
  asOfDate?: string;
  cabinetId: string;
  actorUserId: string;
  membershipId: string;
  requestId: string;
}

@Injectable()
export class LegalAnswerService {
  private readonly logger = createLogger("api");
  private readonly requestTimes = new Map<string, number[]>();

  constructor(
    private readonly retrieval: LegalRetrievalService,
    private readonly audit: AuditService,
    @Inject(LEGAL_KNOWLEDGE_CONFIG) private readonly config: LegalKnowledgeConfig,
  ) {}

  async ask(input: LegalAskInput): Promise<LegalAnswer> {
    this.enforceRateLimit(input.membershipId);

    if (!this.config.enabled) {
      throw new LegalKnowledgeUnavailableError("Legal knowledge answering is disabled");
    }

    const retrieval = await this.retrieval.retrieve({
      question: input.question,
      cabinetId: input.cabinetId,
      includeHistorical: input.includeHistorical,
      ...(input.asOfDate ? { asOfDate: input.asOfDate } : {}),
      requestId: input.requestId,
    });

    if (!retrieval.decision.sufficient) {
      await this.recordAudit(input, {
        grounded: false,
        citationCount: 0,
        insufficientReason: retrieval.decision.diagnostics.reason,
      });

      return {
        answer: INSUFFICIENT_SOURCES_ANSWER,
        citations: [],
        grounded: false,
        insufficientSources: true,
        confidence: "low",
        detectedReferences: retrieval.references,
      };
    }

    // Retrieval succeeded but there is no model to write the explanation. The
    // passages are still the answer, so they are returned as citations rather
    // than discarded: a lawyer reading the article text directly is a degraded
    // experience, not a failed one.
    if (!this.config.groqApiKey) {
      throw new LegalKnowledgeUnavailableError("Groq is not configured");
    }

    const passages = retrieval.decision.accepted;
    const modelAnswer = await this.generate(input, buildSourceBlock(passages));
    const validated = validateCitations(modelAnswer, passages);

    if (validated.rejectedHandles.length > 0) {
      // Not fatal on its own — the invalid handles have already been stripped
      // and the remaining citations are real — but it is the signal that the
      // model tried to cite something it was never given, and it must be
      // visible in operations.
      this.logger.warn("legal.answer.invalid_citations", {
        requestId: input.requestId,
        rejectedCount: validated.rejectedHandles.length,
        suppliedPassageCount: passages.length,
        acceptedCitationCount: validated.citations.length,
      });
    }

    // The model declared the passages insufficient, or cited none of them. Both
    // mean the same thing: whatever it wrote is not supported by the corpus, so
    // it is not shown. Publishing an uncited legal explanation would be exactly
    // the unverifiable answer this pipeline exists to prevent.
    if (modelAnswer.insufficientSources || validated.citations.length === 0) {
      await this.recordAudit(input, {
        grounded: false,
        citationCount: 0,
        insufficientReason: modelAnswer.insufficientSources
          ? "model-declared-insufficient"
          : "model-cited-nothing",
      });

      return {
        answer: INSUFFICIENT_SOURCES_ANSWER,
        citations: [],
        grounded: false,
        insufficientSources: true,
        confidence: "low",
        detectedReferences: retrieval.references,
      };
    }

    await this.recordAudit(input, {
      grounded: true,
      citationCount: validated.citations.length,
      rejectedCitationCount: validated.rejectedHandles.length,
    });

    return {
      answer: validated.answer,
      citations: validated.citations,
      grounded: true,
      insufficientSources: false,
      // The retriever's judgement bounds the model's: a model may report less
      // confidence than the evidence supports, never more.
      confidence: weakest(retrieval.decision.confidence, modelAnswer.confidence),
      detectedReferences: retrieval.references,
    };
  }

  private async generate(input: LegalAskInput, sourceBlock: string) {
    let response: Response;
    try {
      response = await fetch(GROQ_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.groqApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: this.config.answerModel,
          messages: [
            { role: "system", content: LEGAL_SYSTEM_PROMPT },
            { role: "user", content: buildUserPrompt(input.question, sourceBlock) },
          ],
          // JSON mode rather than a JSON schema: it is supported across every
          // Groq chat model, and the response is validated against the real
          // schema server-side either way. Trusting a provider's schema
          // enforcement instead of validating would move the check outside the
          // application that depends on it.
          response_format: { type: "json_object" },
          max_tokens: 1400,
          // Legal drafting rewards fidelity to the source over variety.
          temperature: 0.1,
        }),
        signal: AbortSignal.timeout(GROQ_TIMEOUT_MS),
      });
    } catch {
      this.logger.error("legal.answer.provider_failed", {
        requestId: input.requestId,
        stage: "request",
      });
      throw new LegalKnowledgeUnavailableError("Groq request failed");
    }

    if (!response.ok) {
      this.logger.error("legal.answer.provider_failed", {
        requestId: input.requestId,
        stage: "response",
        status: response.status,
      });
      throw new LegalKnowledgeUnavailableError("Groq rejected the request");
    }

    const payload = (await response.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string } }>;
    } | null;
    const content = payload?.choices?.[0]?.message?.content?.trim();
    if (!content) throw new LegalKnowledgeUnavailableError("Groq returned no reply");

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      this.logger.error("legal.answer.invalid_json", { requestId: input.requestId });
      throw new LegalKnowledgeUnavailableError("Groq returned malformed JSON");
    }

    const result = groqLegalAnswerSchema.safeParse(parsed);
    if (!result.success) {
      // Never trust model JSON: a response that does not satisfy the contract
      // is a provider failure, not a partially usable answer.
      this.logger.error("legal.answer.schema_rejected", {
        requestId: input.requestId,
        issueCount: result.error.issues.length,
        issuePaths: result.error.issues.map((issue) => issue.path.join(".")),
      });
      throw new LegalKnowledgeUnavailableError("Groq returned a response outside the schema");
    }

    return result.data;
  }

  private enforceRateLimit(membershipId: string): void {
    const now = Date.now();
    const recent = (this.requestTimes.get(membershipId) ?? []).filter(
      (time) => time > now - REQUEST_WINDOW_MS,
    );
    if (recent.length >= MAX_REQUESTS_PER_MINUTE) {
      throw new LegalKnowledgeUnavailableError("Legal knowledge rate limit reached");
    }
    recent.push(now);
    this.requestTimes.set(membershipId, recent);
  }

  /**
   * Ids and counts only. A legal question can identify a matter as surely as a
   * dossier number, and the answer quotes the corpus — neither belongs in an
   * audit record that a wider group of administrators can read.
   */
  private async recordAudit(
    input: LegalAskInput,
    metadata: Record<string, string | number | boolean>,
  ): Promise<void> {
    await this.audit.record({
      cabinetId: input.cabinetId,
      actorUserId: input.actorUserId,
      action: "assistant.legal_knowledge.answered",
      requestId: input.requestId,
      metadata: { membershipId: input.membershipId, ...metadata },
    });
  }
}

function weakest(
  a: LegalAnswer["confidence"],
  b: LegalAnswer["confidence"],
): LegalAnswer["confidence"] {
  const order = { low: 0, medium: 1, high: 2 } as const;
  return order[a] <= order[b] ? a : b;
}

/**
 * The instruction set the model works under.
 *
 * Every rule here exists because its absence produces a specific, observed
 * failure: a plausible article number recalled from training data, a rule
 * attributed to Moroccan law that belongs to another jurisdiction, an analysis
 * presented in the register of an enacted text, or a quotation that paraphrases
 * the source it claims to reproduce. The retrieved passages are appended by the
 * caller, and the handles are the only citation vocabulary the model is given.
 */
export const LEGAL_SYSTEM_PROMPT = `أنت مساعد قانوني متخصص في القانون المغربي، تعمل لفائدة محامٍ مهني.

قواعد إلزامية:
1. اعتمد في المعلومات القانونية على المراجع المقدمة لك في هذه الرسالة فقط.
2. لا تخترع أي فصل أو مادة أو قرار قضائي.
3. لا تنسب قاعدة إلى القانون المغربي إذا لم يدعمها مصدر من المصادر المسترجعة.
4. عند ذكر قاعدة قانونية، اربطها بالمصدر المناسب باستعمال معرّفه (SOURCE_1، SOURCE_2 …).
5. إذا كانت المراجع المقدمة غير كافية للإجابة، صرّح بذلك بوضوح واضبط insufficientSources على true.
6. ميّز بوضوح بين النص القانوني والاجتهاد القضائي والتحليل الشخصي.
7. أعط الأولوية للنصوص الرسمية السارية على غيرها.
8. لا تستخدم ذاكرتك لتخمين رقم فصل أو مادة أو تاريخ أو رقم قانون.
9. لا تخترع روابط ولا أسماء قوانين ولا مصادر.
10. لا تدّعِ أن تحليلك هو نص قانوني حرفي.
11. عند الاقتباس الحرفي، استعمل النص الوارد في المصدر كما هو دون تغيير.
12. إذا كانت المراجع متعارضة أو مختلفة من حيث التاريخ أو السريان، نبّه المستخدم إلى ذلك صراحة.

قيود الاستشهاد:
- المعرّفات المسموح بها هي فقط تلك الواردة في قائمة المراجع أدناه.
- لا تكتب اسم مصدر أو رابطاً أو رقم جريدة رسمية؛ النظام هو من يعرض بيانات المصدر.
- كل معرّف تذكره ولم يرد في القائمة سيُرفض.

الأسلوب:
- أجب بالعربية فقط، بأسلوب مهني موجز وواضح.
- هذه معلومة قانونية مؤسَّسة على النصوص، وليست استشارة في نازلة بعينها؛ لا تحسب أجلاً ولا تقترح إجراءً في ملف واقعي.

أعد الجواب بصيغة JSON حصراً وفق هذا الشكل:
{
  "answer": "نص الجواب بالعربية مع الإحالة إلى المعرّفات",
  "citations": [{ "sourceId": "SOURCE_1", "claim": "القاعدة المستند إليها" }],
  "confidence": "high | medium | low",
  "insufficientSources": false
}`;

function buildUserPrompt(question: string, sourceBlock: string): string {
  return `السؤال:
${question}

المراجع القانونية المسترجعة من قاعدة المعرفة:

${sourceBlock}

اكتب الجواب اعتماداً على هذه المراجع وحدها، واذكر معرّفات المصادر التي استندت إليها.`;
}
