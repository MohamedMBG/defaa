/**
 * Text matching helpers for the explicit legal-assistant mode.
 *
 * The chat box answers two different kinds of question with two different
 * back-ends. "كيف أنشئ ملفاً جديداً؟" is product help: a model explains the
 * application, and nothing legal is at stake. "ما هي القوة الملزمة للعقد؟" is a
 * legal question, and it must go to `/legal/ask`, where it is answered only
 * from stored, cited Moroccan law.
 *
 * The interface lets the lawyer choose legal research or product guidance,
 * rather than guessing from the words in a question. This helper handles a
 * citation-only follow-up and Arabic matching; legal content stays server-side.
 */

/**
 * Matching-only normalization. The original wording is what gets sent to the
 * server and what the user sees; this form exists solely so «العقد» matches
 * «العقـد» and «٢٣٠» matches «230» while deciding which route to take.
 */
export function normalizeArabic(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[إأآٱا]/g, "ا")
    .replace(/[يى]/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[٫٬]/g, ".")
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[^\p{L}\p{N}.]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Identifies a follow-up that asks for the source rather than an explanation
 * («اعطني المرجع فقط»). The interface answers it by re-showing the citations of
 * the previous legal answer instead of asking the model to restate them, which
 * keeps the references identical to the ones already validated.
 */
export function isLegalReferenceOnlyRequest(question: string): boolean {
  const normalized = normalizeArabic(question);
  return (
    /(?:المرجع|المراجع|السند|النص).*(?:فقط|وحده)/.test(normalized) ||
    /(?:فقط|وحده).*(?:المرجع|المراجع|السند|النص)/.test(normalized)
  );
}
