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
  const [conversationId, setConversationId] = useState<string>("");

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
        const response = await fetch("/api/assistant/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: text.trim(),
            context: {
              currentPage: location.pathname,
              currentFeature: getCurrentFeature(),
              conversationId,
            },
          }),
        });

        if (!response.ok) {
          throw new Error(`API error: ${response.statusText}`);
        }

        const data = (await response.json()) as {
          reply: string;
          conversationId: string;
        };

        setConversationId(data.conversationId);

        const assistantMessage: Message = {
          id: `msg_${Date.now()}`,
          role: "assistant",
          text: data.reply,
          timestamp: Date.now(),
        };

        setMessages((prev) => [...prev, assistantMessage]);
      } catch (err) {
        const errorMsg =
          err instanceof Error ? err.message : "Failed to get response from assistant";
        setError(errorMsg);

        const errorMessage: Message = {
          id: `msg_${Date.now()}`,
          role: "assistant",
          text: `Error: ${errorMsg}. Please check if the Ollama service is running.`,
          timestamp: Date.now(),
        };

        setMessages((prev) => [...prev, errorMessage]);
      } finally {
        setIsLoading(false);
      }
    },
    [location.pathname, conversationId],
  );

  const clearMessages = useCallback(() => {
    setMessages([]);
    setConversationId("");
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
