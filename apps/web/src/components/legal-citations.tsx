import type { LegalCitation } from "@defaa/contracts";
import { BadgeCheck, ExternalLink, FileWarning, History } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n";

/**
 * المراجع القانونية — the citation cards under a grounded legal answer.
 *
 * Every field here comes from a stored row that the server resolved after the
 * model finished writing; none of it is parsed out of the answer text. The
 * card therefore shows the things a lawyer needs in order to decide whether to
 * rely on the passage, and shows them even when the answer is fluent: which law
 * and article, who published it, whether that publisher is official, whether
 * anyone has verified the transcription, and whether the text is still in
 * force. A citation with a source URL is a link; one without says so rather
 * than pretending to be clickable.
 */

const SOURCE_TYPE_KEY: Record<LegalCitation["sourceType"], string> = {
  LEGISLATION: "legalAssistant.sourceType.legislation",
  JURISPRUDENCE: "legalAssistant.sourceType.jurisprudence",
  REGULATION: "legalAssistant.sourceType.regulation",
  DOCTRINE: "legalAssistant.sourceType.doctrine",
  PROCEDURE: "legalAssistant.sourceType.procedure",
  TEMPLATE: "legalAssistant.sourceType.template",
};

export function LegalCitations({ citations }: { citations: readonly LegalCitation[] }) {
  const { t } = useI18n();
  if (citations.length === 0) return null;

  return (
    <section
      className="mt-3 rounded-lg border border-teal/20 bg-teal/5 p-3 text-xs"
      aria-label={t("legalAssistant.references")}
    >
      <h3 className="mb-3 font-semibold text-teal">{t("legalAssistant.references")}</h3>
      <ol className="space-y-3">
        {citations.map((citation) => (
          <li
            key={citation.id}
            className="border-t border-teal/10 pt-3 first:border-t-0 first:pt-0"
          >
            <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
              {/* The marker matches the [n] the answer text uses. */}
              <span className="font-semibold text-teal">[{citation.marker}]</span>
              <span className="font-semibold text-foreground">
                {citation.lawName}
                {citation.articleNumber
                  ? ` — ${t("legalAssistant.article")} ${citation.articleNumber}`
                  : ""}
              </span>
            </div>

            {citation.articleTitle && (
              <p className="mt-1 text-muted-foreground">{citation.articleTitle}</p>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Badge variant="outline" className="border-teal/30 font-normal">
                {t(SOURCE_TYPE_KEY[citation.sourceType])}
              </Badge>

              {citation.officialSource && citation.verification === "OFFICIAL_VERIFIED" && (
                <Badge variant="outline" className="border-success/40 font-normal text-success">
                  <BadgeCheck className="me-1 h-3 w-3" aria-hidden />
                  {t("legalAssistant.badge.official")}
                </Badge>
              )}

              {citation.verification !== "OFFICIAL_VERIFIED" && (
                // An unverified transcription is still usable, but a lawyer has
                // to know they are the one checking it against the source.
                <Badge variant="outline" className="border-warning/40 font-normal text-warning">
                  <FileWarning className="me-1 h-3 w-3" aria-hidden />
                  {t("legalAssistant.badge.unverified")}
                </Badge>
              )}

              {!citation.isCurrent && (
                // Only shown for superseded text. Marking every current article
                // "in force" would turn the signal into decoration, and the one
                // case that matters is the text that no longer applies.
                <Badge variant="outline" className="border-warning/40 font-normal text-warning">
                  <History className="me-1 h-3 w-3" aria-hidden />
                  {citation.effectiveUntil
                    ? t("legalAssistant.badge.supersededOn", { date: citation.effectiveUntil })
                    : t("legalAssistant.badge.superseded")}
                </Badge>
              )}
            </div>

            <p className="mt-2 text-muted-foreground">{citation.sourceName}</p>
            {citation.versionLabel && (
              <p className="mt-1 text-muted-foreground">{citation.versionLabel}</p>
            )}

            <blockquote className="mt-2 border-e-2 border-teal/30 pe-2 text-foreground/80">
              {citation.excerpt}
            </blockquote>

            {citation.sourceUrl ? (
              <a
                href={citation.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 font-medium text-teal underline underline-offset-2 hover:text-teal/80"
              >
                {t("legalAssistant.openSource")}
                <ExternalLink className="h-3 w-3 rtl-flip" aria-hidden />
              </a>
            ) : (
              <p className="mt-2 text-muted-foreground">{t("legalAssistant.noSourceUrl")}</p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
