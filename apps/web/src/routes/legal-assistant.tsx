import { createFileRoute } from "@tanstack/react-router";
import { AlertCircle, Bot, Loader2, Send, Sparkles } from "lucide-react";
import { useRef, useEffect, useState } from "react";

import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n";
import { useLegalAssistant } from "@/hooks/use-legal-assistant";

export const Route = createFileRoute("/legal-assistant")({
  head: () => ({ meta: [{ title: "المساعد القانوني — موكل" }] }),
  component: LegalAssistantPage,
});

function LegalAssistantPage() {
  const { t } = useI18n();
  const { messages, isLoading, error, sendMessage, currentFeature } = useLegalAssistant();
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

  const quickPrompts = [
    t("legalAssistant.quickPrompt1") || "كيف أنشئ ملف قضية جديد؟",
    t("legalAssistant.quickPrompt2") || "كيف أضيف عميل؟",
    t("legalAssistant.quickPrompt3") || "كيف أتابع المواعيد؟",
  ];

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1180px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-teal/10 px-3 py-1 text-xs font-medium text-teal">
              <Sparkles className="h-3.5 w-3.5" />
              AI مساعد
            </div>
            <h1 className="text-display text-3xl text-foreground md:text-4xl">
              {t("legalAssistant.title") || "المساعد القانوني"}
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              {t("legalAssistant.subtitle") ||
                "احصل على مساعدة حول استخدام موكل وإدارة قضاياك القانونية"}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
            <span className="inline-block h-2 w-2 rounded-full bg-success me-2" />
            {currentFeature === "general" ? "جاهز للمساعدة" : `يساعدك مع: ${currentFeature}`}
          </div>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <Card className="flex min-h-[560px] flex-col">
            <CardHeader className="border-b border-border">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bot className="h-5 w-5 text-teal" />
                محادثة مع المساعد
              </CardTitle>
            </CardHeader>

            <CardContent className="flex flex-1 flex-col gap-4 p-4 md:p-6">
              <div className="flex-1 space-y-4 overflow-y-auto" aria-live="polite">
                {messages.length === 0 ? (
                  <div className="flex h-full min-h-[300px] flex-col items-center justify-center text-center text-muted-foreground">
                    <Bot className="mb-4 h-10 w-10 text-teal/70" />
                    <p className="max-w-md text-sm">
                      {t("legalAssistant.empty") ||
                        "ابدأ المحادثة بطرح سؤال عن كيفية استخدام موكل أو أي استفسار قانوني"}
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
                        <div
                          className={`max-w-xs rounded-lg px-4 py-3 text-sm lg:max-w-md ${
                            message.role === "user"
                              ? "bg-navy text-navy-foreground"
                              : "border border-border bg-surface text-foreground"
                          }`}
                        >
                          {message.text}
                        </div>
                      </div>
                    ))}
                    {isLoading && (
                      <div className="flex gap-3 justify-start">
                        <div className="h-6 w-6 shrink-0 rounded-full bg-teal/20 flex items-center justify-center">
                          <Loader2 className="h-4 w-4 text-teal animate-spin" />
                        </div>
                        <div className="rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted-foreground">
                          {t("legalAssistant.thinking") || "جارٍ التفكير..."}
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
                    placeholder={t("legalAssistant.placeholder") || "اطرح سؤالاً..."}
                    aria-label="رسالة"
                    rows={2}
                    disabled={isLoading}
                    className="disabled:opacity-50"
                  />
                  <Button
                    type="submit"
                    className="h-10 shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    disabled={!input.trim() || isLoading}
                    aria-label={t("legalAssistant.send") || "إرسال"}
                  >
                    <Send className="h-4 w-4 rtl-flip" />
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardHeader>
              <CardTitle className="text-base">إعدادات المساعد</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm text-muted-foreground">
              <div>
                <p className="font-semibold text-foreground mb-1">الميزات:</p>
                <ul className="space-y-1 text-xs">
                  <li>✓ المساعدة حول استخدام المنصة</li>
                  <li>✓ توجيهات لكل ميزة</li>
                  <li>✓ أفضل الممارسات</li>
                  <li>✓ الدعم بالعربية والإنجليزية</li>
                </ul>
              </div>
              <div>
                <p className="font-semibold text-foreground mb-1">السياق الحالي:</p>
                <p className="text-xs">
                  {currentFeature === "general"
                    ? "عام — يمكنني مساعدتك في أي شيء"
                    : `${currentFeature} — سأركز على هذه الميزة`}
                </p>
              </div>
              <div className="rounded-lg bg-teal/5 p-3 border border-teal/20">
                <p className="text-xs text-teal font-medium">💡 نصيحة:</p>
                <p className="text-xs mt-1">
                  كن محدداً في أسئلتك للحصول على إجابات أفضل
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppLayout>
  );
}
