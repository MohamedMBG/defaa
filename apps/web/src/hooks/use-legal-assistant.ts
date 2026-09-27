import type { LegalAnswer, LegalCitation } from "@defaa/contracts";
import { useLocation } from "@tanstack/react-router";
import { useCallback, useRef, useState } from "react";

import { askLegalQuestion } from "@/lib/api/legal";
import { isLegalReferenceOnlyRequest } from "@/lib/legal-assistant";
import { useI18n } from "@/lib/i18n";

/**
 * Conversation state for the legal assistant.
 *
 * Two back-ends sit behind one chat box. A question about the application goes
 * to `/assistant/chat`, which explains the software. A question about Moroccan
 * law goes to `/legal/ask`, which answers only from the stored corpus and
 * returns its citations as structured data.
 *
 * Citations are never parsed out of the answer text. They arrive as a separate
 * list the server has already resolved and verified, so a reference the browser
 * renders is a reference that exists — the interface has no way to invent one,
 * and no need to interpret prose to find one.
 */

export type AssistantMessage = {
  id: string;
  role: "user" | "assistant";
  mode: AssistantMode;
  text: string;
  timestamp: number;
  citations?: LegalCitation[];
  /** Answered from retrieved legal sources rather than product guidance. */
  grounded?: boolean;
  /** The corpus could not support an answer. A valid outcome, not a failure. */
  insufficientSources?: boolean;
  confidence?: LegalAnswer["confidence"];
};

export type AssistantMode = "legal" | "product";

const LEGAL_FEATURE_ROUTES: ReadonlyArray<[string, string]> = [
  ["dossiers", "dossiers"],
  ["clients", "clients"],
  ["parties", "parties"],
  ["deadlines", "deadlines"],
  ["calendrier", "hearings"],
  ["documents", "documents"],
  ["equipe", "team"],
  ["finances", "finances"],
];

export function useLegalAssistant() {
  const location = useLocation();
  const { t } = useI18n();
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  // Product guidance is the safest useful first interaction: a greeting or a
  // how-to question should not be treated as an unsupported legal query.
  // Legal analysis remains an explicit mode because it is grounded only in
  // the corpus, and must never be selected from wording alone.
  const [mode, setMode] = useState<AssistantMode>("product");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read inside the send handler rather than closed over, so `sendMessage`
  // stays stable and the effect that scrolls the transcript is not re-created
  // on every message.
  const messagesRef = useRef<AssistantMessage[]>([]);
  messagesRef.current = messages;

  const currentFeature = featureFromPath(location.pathname);

  const append = useCallback((message: AssistantMessage) => {
    setMessages((previous) => [...previous, message]);
  }, []);

  const sendMessage = useCallback(
    async (text: string) => {
      const question = text.trim();
      if (!question) return;

      const priorLegalMessages = messagesRef.current.filter((message) => message.mode === "legal");
      const conversation = priorLegalMessages.slice(-6).map(({ role, text: content }) => ({
        role,
        content,
      }));
      append({ id: messageId(), role: "user", mode, text: question, timestamp: Date.now() });
      setIsLoading(true);
      setError(null);

      try {
        if (mode === "legal") {
          // «اعطني المرجع فقط» refers back to the previous legal answer. Its
          // citations were already validated server-side, so they are re-shown
          // as they are rather than asked for again — a second round trip could
          // return a different set for what the user experiences as one answer.
          if (isLegalReferenceOnlyRequest(question)) {
            const previous = [...priorLegalMessages]
              .reverse()
              .find((message) => message.role === "assistant" && message.citations?.length);

            if (previous?.citations?.length) {
              append({
                id: messageId(),
                role: "assistant",
                mode: "legal",
                text: t("legalAssistant.referenceOnlyAnswer"),
                timestamp: Date.now(),
                citations: previous.citations,
                grounded: true,
                insufficientSources: false,
                ...(previous.confidence ? { confidence: previous.confidence } : {}),
              });
              return;
            }
          }

          const answer = await askLegalQuestion(question, { conversation });
          append({
            id: messageId(),
            role: "assistant",
            mode: "legal",
            text: answer.answer,
            timestamp: Date.now(),
            citations: answer.citations,
            grounded: answer.grounded,
            insufficientSources: answer.insufficientSources,
            confidence: answer.confidence,
          });
          return;
        }

        const reply = await askProductAssistant(question, currentFeature);
        append({
          id: messageId(),
          role: "assistant",
          mode: "product",
          text: reply,
          timestamp: Date.now(),
        });
      } catch {
        // One message for every failure mode. Which dependency was unavailable
        // is an operational fact recorded server-side; a lawyer's only useful
        // response to any of them is the same.
        const message = t("legalAssistant.error");
        setError(message);
        append({
          id: messageId(),
          role: "assistant",
          mode,
          text: message,
          timestamp: Date.now(),
        });
      } finally {
        setIsLoading(false);
      }
    },
    [append, currentFeature, mode, t],
  );

  const clearMessages = useCallback(() => {
    setMessages([]);
    setError(null);
  }, []);

  return { messages, isLoading, error, sendMessage, clearMessages, currentFeature, mode, setMode };
}

function featureFromPath(pathname: string): string {
  return LEGAL_FEATURE_ROUTES.find(([segment]) => pathname.includes(segment))?.[1] ?? "general";
}

function messageId(): string {
  return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function askProductAssistant(message: string, feature: string): Promise<string> {
  const response = await fetch("/api/v1/assistant/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ message, context: { currentFeature: feature } }),
  });

  if (!response.ok) throw new Error("assistant unavailable");

  const data = (await response.json()) as { reply?: unknown };
  if (typeof data.reply !== "string" || !data.reply.trim()) {
    throw new Error("assistant returned no reply");
  }
  return data.reply;
}
