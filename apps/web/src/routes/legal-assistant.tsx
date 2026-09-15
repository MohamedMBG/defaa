import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Bot, Library, Loader2, Send, Sparkles } from "lucide-react";
import { useRef, useEffect, useState } from "react";

import { AppLayout } from "@/components/app-layout";
import { LegalCitations } from "@/components/legal-citations";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { fetchLegalCodes } from "@/lib/api/legal";
import { useI18n } from "@/lib/i18n";
import { useLegalAssistant } from "@/hooks/use-legal-assistant";

export const Route = createFileRoute("/legal-assistant")({
  head: () => ({ meta: [{ title: "المساعد القانوني — دفاع" }] }),
  component: LegalAssistantPage,
});

/**
 * What the corpus actually contains, in the lawyer's own view.
 *
 * The retrieval pipeline answers only from ingested text and reports a gap
 * rather than inventing one. That is the right behaviour, and it is also
 * indistinguishable from a broken assistant unless the coverage is visible: a
 * run of "no sufficient source" answers over an empty corpus has to read as an
 * un-ingested knowledge base, not as a system that cannot answer.
 */
function CorpusCoverage() {
  const { t } = useI18n();
  const codes = useQuery({
    queryKey: ["legal", "codes"],
    queryFn: ({ signal }) => fetchLegalCodes(signal),
    staleTime: 5 * 60 * 1000,
  });

  const laws = codes.data ?? [];
  const indexed = laws.filter((law) => law.chunkCount > 0);
  const totalPassages = laws.reduce((sum, law) => sum + law.chunkCount, 0);

  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Library className="h-4 w-4 text-teal" />
          {t("legalAssistant.corpus.title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-muted-foreground">
        {codes.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}

        {codes.isError && <p className="text-xs">{t("legalAssistant.corpus.unavailable")}</p>}

        {!codes.isPending && !codes.isError && totalPassages === 0 && (
          <div className="rounded-lg border border-warning/30 bg-warning/5 p-3">
            <p className="text-xs font-medium text-foreground">
              {t("legalAssistant.corpus.emptyTitle")}
            </p>
            <p className="mt-1 text-xs">{t("legalAssistant.corpus.emptyBody")}</p>
          </div>
        )}

        {totalPassages > 0 && (
          <>
            <p className="text-xs">
              {t("legalAssistant.corpus.summary", {
                laws: indexed.length,
                passages: totalPassages,
              })}
            </p>
            <ul className="space-y-2">
              {indexed.map((law) => (
                <li key={law.code} className="rounded-md border border-border p-2">
                  <p className="text-xs font-medium text-foreground">{law.nameAr}</p>
                  <p className="mt-1 text-[11px]">
                    {t("legalAssistant.corpus.lawCounts", {
                      passages: law.chunkCount,
                      verified: law.verifiedChunkCount,
                    })}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function LegalAssistantPage() {
  const { t } = useI18n();
  const { messages, isLoading, error, sendMessage, mode, setMode } = useLegalAssistant();
  const [input, setInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to newest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;
    sendMessage(input);
    setInput("");
  };

  const quickPrompts =
    mode === "legal"
      ? [
          t("legalAssistant.legalPrompt1"),
          t("legalAssistant.legalPrompt2"),
          t("legalAssistant.legalPrompt3"),
        ]
      : [
          t("legalAssistant.quickPrompt1"),
          t("legalAssistant.quickPrompt2"),
          t("legalAssistant.quickPrompt3"),
        ];

  return (
    <AppLayout>
      <div className="app-page-content">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-teal/10 px-3 py-1 text-xs font-medium text-teal">
              <Sparkles className="h-3.5 w-3.5" />
              {t("legalAssistant.badge")}
            </div>
            <h1 className="text-display text-3xl text-foreground md:text-4xl">
              {t("legalAssistant.title")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              {t("legalAssistant.subtitle")}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
            <span className="inline-block h-2 w-2 rounded-full bg-success me-2" />
            {mode === "legal"
              ? t("legalAssistant.status.legal")
              : t("legalAssistant.status.product")}
          </div>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <Card className="flex min-h-[560px] flex-col">
            <CardHeader className="flex flex-col gap-3 border-b border-border sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bot className="h-5 w-5 text-teal" />
                {t("legalAssistant.chatTitle")}
              </CardTitle>
              <div className="flex gap-2" role="group" aria-label={t("legalAssistant.mode.label")}>
                <Button
                  type="button"
                  variant={mode === "legal" ? "default" : "outline"}
                  aria-pressed={mode === "legal"}
                  disabled={isLoading}
                  onClick={() => setMode("legal")}
                >
                  {t("legalAssistant.mode.legal")}
                </Button>
                <Button
                  type="button"
                  variant={mode === "product" ? "default" : "outline"}
                  aria-pressed={mode === "product"}
                  disabled={isLoading}
                  onClick={() => setMode("product")}
                >
                  {t("legalAssistant.mode.product")}
                </Button>
              </div>
            </CardHeader>

            <CardContent className="flex flex-1 flex-col gap-4 p-4 md:p-6">
              <div className="flex-1 space-y-4 overflow-y-auto" aria-live="polite">
                {messages.length === 0 ? (
                  <div className="flex h-full min-h-[300px] flex-col items-center justify-center text-center text-muted-foreground">
                    <Bot className="mb-4 h-10 w-10 text-teal/70" />
                    <p className="max-w-md text-sm">
                      {mode === "legal"
                        ? t("legalAssistant.empty.legal")
                        : t("legalAssistant.empty.product")}
                    </p>
                    <div className="mt-5 flex flex-wrap justify-center gap-2">
                      {quickPrompts.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => sendMessage(prompt)}
                          disabled={isLoading}
                          className="rounded-full border border-border px-3 py-2 text-xs hover:bg-accent disabled:opacity-50"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    {messages.map((message) => (
                      <div
                        key={message.id}
                        className={`flex gap-3 ${message.role === "user" ? "justify-end" : "justify-start"}`}
                      >
                        {message.role === "assistant" && (
                          <div className="h-6 w-6 shrink-0 rounded-full bg-teal/20 flex items-center justify-center">
                            <Bot className="h-4 w-4 text-teal" />
                          </div>
                        )}
                        <div className="max-w-[85%] lg:max-w-2xl">
                          <div
                            className={`rounded-lg px-4 py-3 text-sm whitespace-pre-wrap ${
                              message.role === "user"
                                ? "bg-navy text-navy-foreground"
                                : message.insufficientSources
                                  ? // A corpus gap is a professional answer, not
                                    // a failure. It is styled as a considered
                                    // response rather than an error banner,
                                    // because presenting it as breakage would
                                    // push a lawyer toward an unsourced one.
                                    "border border-warning/30 bg-warning/5 text-foreground"
                                  : "border border-border bg-surface text-foreground"
                            }`}
                          >
                            {message.text}
                          </div>

                          {message.grounded && message.confidence === "low" && (
                            <p className="mt-1.5 text-xs text-muted-foreground">
                              {t("legalAssistant.lowConfidence")}
                            </p>
                          )}

                          {message.citations && message.citations.length > 0 && (
                            <LegalCitations citations={message.citations} />
                          )}
                        </div>
                      </div>
                    ))}
                    {isLoading && (
                      <div className="flex gap-3 justify-start">
                        <div className="h-6 w-6 shrink-0 rounded-full bg-teal/20 flex items-center justify-center">
                          <Loader2 className="h-4 w-4 text-teal animate-spin" />
                        </div>
                        <div className="rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted-foreground">
                          {t("legalAssistant.thinking")}
                        </div>
                      </div>
                    )}
                    {error && (
                      <div className="flex gap-3 justify-start">
                        <AlertCircle className="h-5 w-5 text-destructive shrink-0" />
                        <div className="text-sm text-destructive">{error}</div>
                      </div>
                    )}
                  </>
                )}
                <div ref={messagesEndRef} />
              </div>

              <form onSubmit={handleSubmit} className="border-t border-border pt-4">
                <div className="flex items-end gap-2">
                  <Textarea
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && e.ctrlKey) {
                        handleSubmit(e as unknown as React.FormEvent);
                      }
                    }}
                    placeholder={
                      mode === "legal"
                        ? t("legalAssistant.placeholder.legal")
                        : t("legalAssistant.placeholder.product")
                    }
                    aria-label={t("legalAssistant.message")}
                    rows={2}
                    disabled={isLoading}
                    className="disabled:opacity-50"
                  />
                  <Button
                    type="submit"
                    className="h-10 shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    disabled={!input.trim() || isLoading}
                    aria-label={t("legalAssistant.send")}
                  >
                    <Send className="h-4 w-4 rtl-flip" />
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card className="h-fit">
              <CardHeader>
                <CardTitle className="text-base">{t("legalAssistant.guardrailsTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm text-muted-foreground">
                <div>
                  <p className="font-semibold text-foreground mb-1">
                    {t("legalAssistant.usageAlerts")}
                  </p>
                  <ul className="space-y-1 text-xs">
                    <li>✓ {t("legalAssistant.guardrail1")}</li>
                    <li>✓ {t("legalAssistant.guardrail2")}</li>
                    <li>✓ {t("legalAssistant.guardrail3")}</li>
                  </ul>
                </div>
                <div>
                  <p className="font-semibold text-foreground mb-1">
                    {t("legalAssistant.contextTitle")}
                  </p>
                  <p className="text-xs">
                    {mode === "legal"
                      ? t("legalAssistant.contextLegal")
                      : t("legalAssistant.contextProduct")}
                  </p>
                </div>
                <div className="rounded-lg bg-teal/5 p-3 border border-teal/20">
                  <p className="text-xs text-teal font-medium">{t("legalAssistant.tipTitle")}</p>
                  <p className="text-xs mt-1">{t("legalAssistant.tip")}</p>
                </div>
              </CardContent>
            </Card>

            <CorpusCoverage />
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
