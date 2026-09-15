import type { LegalAnswer, LegalCodeSummary, LegalConversationTurn } from "@defaa/contracts";
import { legalAnswerSchema } from "@defaa/contracts";

import { apiClient } from "./client";

/**
 * قاعدة المعرفة القانونية — the browser's view of the legal knowledge base.
 *
 * The response is validated against the shared contract before it is rendered.
 * The server already resolves and verifies every citation, so this is not a
 * second trust boundary; it is a guard against rendering a partially-shaped
 * answer — a citation card missing its law name reads as a broken reference,
 * and in a legal interface that is worse than an error message.
 */
export async function askLegalQuestion(
  question: string,
  options?: {
    includeHistorical?: boolean;
    asOfDate?: string;
    signal?: AbortSignal;
    conversation?: readonly LegalConversationTurn[];
  },
): Promise<LegalAnswer> {
  const payload = await apiClient.post<unknown>(
    "/legal/ask",
    {
      question,
      includeHistorical: options?.includeHistorical ?? false,
      ...(options?.asOfDate ? { asOfDate: options.asOfDate } : {}),
      ...(options?.conversation?.length ? { conversation: options.conversation } : {}),
    },
    options?.signal ? { signal: options.signal } : undefined,
  );

  return legalAnswerSchema.parse(payload);
}

/** The laws the corpus covers, with how much of each is actually stored. */
export async function fetchLegalCodes(signal?: AbortSignal): Promise<LegalCodeSummary[]> {
  const payload = await apiClient.get<{ codes: LegalCodeSummary[] }>("/legal/codes", signal);
  return payload.codes;
}
