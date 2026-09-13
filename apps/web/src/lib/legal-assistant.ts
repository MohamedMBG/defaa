/**
 * Routing between the two assistants the interface offers.
 *
 * The chat box answers two different kinds of question with two different
 * back-ends. "كيف أنشئ ملفاً جديداً؟" is product help: a model explains the
 * application, and nothing legal is at stake. "ما هي القوة الملزمة للعقد؟" is a
 * legal question, and it must go to `/legal/ask`, where it is answered only
 * from stored, cited Moroccan law.
 *
 * This module used to hold a small hard-coded index of Moroccan legal sources
 * and generate answers from it in the browser. That index is gone: the
 * knowledge base in the database is now the single source of truth, and a
 * second, differently-maintained copy of the law shipped in a JavaScript bundle
 * could only ever disagree with it. All that remains here is the routing
 * decision — which is a UI concern and belongs on this side.
 */

/**
 * Vocabulary that marks a question as being about the law rather than about
 * the software. Deliberately broad: a missed legal question falls through to
 * product help, which correctly refuses to interpret the law, whereas an
 * ambiguous one is better served by the grounded, cited path.
 */
const LEGAL_QUESTION_SIGNALS = [
  "القانون",
  "قانوني",
  "قانونية",
  "الفصل",
  "المادة",
  "المسطرة",
  "المحكمة",
  "الاستئناف",
  "الطعن",
  "النقض",
  "الحكم",
  "القرار",
  "القضية",
  "القضائي",
  "العقد",
  "العقود",
  "الالتزامات",
  "الدين",
  "المسؤولية",
  "التعويض",
  "الجريمة",
  "الجنحة",
  "العقوبة",
  "الطلاق",
  "النفقة",
  "الإرث",
  "التركة",
  "الكراء",
  "الشغل",
  "الشركة",
  "التجارة",
  "التجاري",
  "التنفيذ",
  "التبليغ",
  "الحجز",
  "المزاد",
  "التقادم",
  "الدعوى",
  "المرجع",
  "المراجع",
  "مدونة",
  "الأسرة",
  "اجتهاد",
  "نص قانوني",
];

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

/** True when the question should be answered from the legal knowledge base. */
export function isMoroccanLegalQuestion(question: string): boolean {
  const normalized = normalizeArabic(question);
  return LEGAL_QUESTION_SIGNALS.some((signal) => normalized.includes(normalizeArabic(signal)));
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
