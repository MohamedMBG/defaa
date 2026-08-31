import { useCallback, useEffect, useState } from "react";
import { useLocation } from "@tanstack/react-router";

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
};

type AssistantContext = {
  currentPage?: string;
  currentFeature?: string;
};

export function useLegalAssistant() {
  const location = useLocation();
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Extract current feature from route
  const getCurrentFeature = (): string => {
    const pathname = location.pathname;
    if (pathname.includes("dossiers")) return "dossiers";
    if (pathname.includes("clients")) return "clients";
    if (pathname.includes("parties")) return "parties";
    if (pathname.includes("deadlines")) return "deadlines";
    if (pathname.includes("calendrier")) return "hearings";
    if (pathname.includes("documents")) return "documents";
    if (pathname.includes("equipe")) return "team";
    if (pathname.includes("finances")) return "finances";
    return "general";
  };

  const sendMessage = useCallback(
    async (text: string) => {
      if (!text.trim()) return;

      const userMessage: Message = {
        id: `msg_${Date.now()}`,
        role: "user",
        text: text.trim(),
        timestamp: Date.now(),
      };

      setMessages((prev) => [...prev, userMessage]);
      setIsLoading(true);
      setError(null);

      try {
        const response = await fetch("/api/v1/assistant/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            message: text.trim(),
            context: {
              currentFeature: getCurrentFeature(),
            },
          }),
        });

        if (!response.ok) {
          throw new Error("تعذّر الاتصال بالمساعد. حاول مرة أخرى بعد قليل.");
        }

        const data = (await response.json()) as {
          reply: string;
        };

        const assistantMessage: Message = {
          id: `msg_${Date.now()}`,
          role: "assistant",
          text: data.reply,
          timestamp: Date.now(),
        };

        setMessages((prev) => [...prev, assistantMessage]);
      } catch (err) {
        const errorMsg =
          err instanceof Error ? err.message : "تعذّر الاتصال بالمساعد. حاول مرة أخرى بعد قليل.";
        setError(errorMsg);

        const errorMessage: Message = {
          id: `msg_${Date.now()}`,
          role: "assistant",
          text: errorMsg,
          timestamp: Date.now(),
        };

        setMessages((prev) => [...prev, errorMessage]);
      } finally {
        setIsLoading(false);
      }
    },
    [location.pathname],
  );

  const clearMessages = useCallback(() => {
    setMessages([]);
    setError(null);
  }, []);

  return {
    messages,
    isLoading,
    error,
    sendMessage,
    clearMessages,
    currentFeature: getCurrentFeature(),
  };
}
