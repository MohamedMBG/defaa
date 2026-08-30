import { createFileRoute } from "@tanstack/react-router";
import { Bot, ExternalLink, FileSearch, Send, ShieldCheck, Sparkles } from "lucide-react";
import { useState } from "react";

import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n";
import { generateLegalAnswer, type LegalSource } from "@/lib/legal-assistant";

export const Route = createFileRoute("/legal-assistant")({
  head: () => ({ meta: [{ title: "المساعد القانوني — موكل" }] }),
  component: LegalAssistantPage,
});

type Message = { role: "user" | "assistant"; text: string; sources?: LegalSource[] };

function LegalAssistantPage() {
  const { t } = useI18n();
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);

  function ask(value = question) {
    const text = value.trim();
    if (!text) return;
    const answer = generateLegalAnswer(text);
    setMessages((current) => [
      ...current,
      { role: "user", text },
      {
        role: "assistant",
        text: answer.text,
        sources: answer.sources,
      },
    ]);
    setQuestion("");
  }

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1180px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-teal/10 px-3 py-1 text-xs font-medium text-teal-foreground">
              <Sparkles className="h-3.5 w-3.5" /> {t("legalAssistant.badge")}
            </div>
            <h1 className="text-display text-3xl text-foreground md:text-4xl">
              {t("legalAssistant.title")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              {t("legalAssistant.subtitle")}
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 text-teal" /> {t("legalAssistant.sourceStatus")}
          </div>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Card className="flex min-h-[560px] flex-col">
            <CardHeader className="border-b border-border">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bot className="h-5 w-5 text-teal" /> {t("legalAssistant.chatTitle")}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4 p-4 md:p-6">
              <div className="flex-1 space-y-4 overflow-y-auto" aria-live="polite">
                {messages.length === 0 && (
                  <div className="flex h-full min-h-[300px] flex-col items-center justify-center text-center text-muted-foreground">
                    <FileSearch className="mb-4 h-10 w-10 text-teal/70" />
                    <p className="max-w-md text-sm">{t("legalAssistant.empty")}</p>
                    <div className="mt-5 flex flex-wrap justify-center gap-2">
                      {["ما هو القانون 58.25؟", "ما الجديد في المسطرة الجنائية؟"].map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => ask(prompt)}
                          className="rounded-full border border-border px-3 py-2 text-xs hover:bg-accent"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {messages.map((message, index) => (
                  <div
                    key={`${message.role}-${index}`}
                    className={message.role === "user" ? "ms-8" : "me-8"}
                  >
                    <div
                      className={
                        message.role === "user"
                          ? "rounded-xl bg-navy px-4 py-3 text-sm text-navy-foreground"
                          : "rounded-xl border border-border bg-surface px-4 py-3 text-sm"
                      }
                    >
                      {message.text}
                    </div>
                    {message.sources?.map((source) => (
                      <SourceCard key={`${index}-${source.id}`} source={source} />
                    ))}
                  </div>
                ))}
              </div>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  ask();
                }}
                className="border-t border-border pt-4"
              >
                <div className="flex items-end gap-2">
                  <Textarea
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                    placeholder={t("legalAssistant.placeholder")}
                    aria-label={t("legalAssistant.placeholder")}
                    rows={2}
                  />
                  <Button
                    type="submit"
                    className="h-10 shrink-0 bg-teal text-teal-foreground hover:bg-teal/90"
                    disabled={!question.trim()}
                    aria-label={t("legalAssistant.send")}
                  >
                    <Send className="h-4 w-4 rtl-flip" />
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardHeader>
              <CardTitle className="text-base">{t("legalAssistant.guardrailsTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <p>{t("legalAssistant.guardrail1")}</p>
              <p>{t("legalAssistant.guardrail2")}</p>
              <p>{t("legalAssistant.guardrail3")}</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppLayout>
  );
}

function SourceCard({ source }: { source: LegalSource }) {
  return (
    <div className="mt-3 rounded-lg border border-teal/20 bg-teal/5 p-3 text-xs">
      <p className="font-semibold text-foreground">
        {source.title} — {source.lawNumber}
      </p>
      <p className="mt-1 text-muted-foreground">
        {source.gazette} · {source.publishedAt} · {source.status}
      </p>
      <p className="mt-2 text-muted-foreground">{source.summary}</p>
      <a
        className="mt-2 inline-flex items-center gap-1 text-teal underline-offset-4 hover:underline"
        href={source.officialUrl}
        target="_blank"
        rel="noreferrer"
      >
        المرجع الرسمي <ExternalLink className="h-3 w-3" />
      </a>
    </div>
  );
}
