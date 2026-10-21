import { Inject, Injectable } from "@nestjs/common";

import { AuditService } from "../audit/audit.service.js";
import { ASSISTANT_CONFIG, type AssistantConfig } from "./assistant.config.js";

const MAX_REQUESTS_PER_MINUTE = 10;
const REQUEST_WINDOW_MS = 60_000;

export class AssistantUnavailableError extends Error {}

export interface AssistantChatInput {
  message: string;
  feature: string;
  cabinetId: string;
  actorUserId: string;
  membershipId: string;
  requestId: string;
}

@Injectable()
export class AssistantService {
  private readonly requestTimes = new Map<string, number[]>();

  constructor(
    @Inject(ASSISTANT_CONFIG) private readonly config: AssistantConfig,
    private readonly audit: AuditService,
  ) {}

  async chat(input: AssistantChatInput): Promise<{ reply: string }> {
    this.enforceRateLimit(input.membershipId);
    if (!this.config.apiKey) throw new AssistantUnavailableError("Groq is not configured");

    let response: Response;
    try {
      response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: this.config.model,
          messages: [
            { role: "system", content: this.systemPrompt(input.feature) },
            { role: "user", content: input.message },
          ],
          // gpt-oss models reason before answering, and reasoning tokens count
          // against this budget: a tight cap let reasoning consume all of it
          // and return an empty reply. Low effort keeps how-to answers fast.
          max_completion_tokens: 1500,
          ...(/gpt-oss/.test(this.config.model) ? { reasoning_effort: "low" } : {}),
          temperature: 0.2,
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new AssistantUnavailableError("Groq request failed");
    }

    if (!response.ok) throw new AssistantUnavailableError("Groq rejected the request");

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const reply = payload.choices?.[0]?.message?.content?.trim();
    if (!reply) throw new AssistantUnavailableError("Groq returned no reply");

    // Questions and answers can be confidential. The audit record keeps only
    // ids and the current feature, never the prompt or provider response.
    await this.audit.record({
      cabinetId: input.cabinetId,
      actorUserId: input.actorUserId,
      action: "assistant.chat.completed",
      requestId: input.requestId,
      metadata: { feature: input.feature, membershipId: input.membershipId },
    });

    return { reply };
  }

  private enforceRateLimit(membershipId: string): void {
    const now = Date.now();
    const recent = (this.requestTimes.get(membershipId) ?? []).filter(
      (time) => time > now - REQUEST_WINDOW_MS,
    );
    if (recent.length >= MAX_REQUESTS_PER_MINUTE) {
      throw new AssistantUnavailableError("Assistant rate limit reached");
    }
    recent.push(now);
    this.requestTimes.set(membershipId, recent);
  }

  private systemPrompt(feature: string): string {
    return `أنت مساعد لاستخدام نظام إدارة مكتب المحاماة. أجب بالعربية فقط وباختصار وبأسلوب مهني. لا تكتب أي كلمة أو تسمية أو اختصار باللغة الإنجليزية.
ساعد في شرح كيفية استخدام الميزة الحالية: ${feature}.
لا تخترع شاشة أو زرّاً أو مساراً غير موجود. لإضافة طرف: ينتقل المستخدم إلى «الأطراف»، ثم يختار «إضافة طرف»، ويدخل البيانات المطلوبة، ثم يختار «حفظ».
لا تقدّم رأياً قانونياً ولا تفسّر القانون. لا تدّعِ الاطلاع على أي ملف أو موكل أو وثيقة؛ لا يمكنك الوصول إلى بيانات المكتب. لا تطلب أو تعيد أي معلومات شخصية أو سرية. إذا كان السؤال خارج استخدام النظام، وضّح حدود المساعدة واقترح التواصل مع مسؤول المكتب.`;
  }
}
