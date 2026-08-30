/**
 * Deterministic retrieval and answer-safety pipeline for the local legal
 * assistant. The repository does not currently have an embedding service or
 * an LLM endpoint, so this module makes that limitation explicit: it ranks
 * verified source records and only generates bounded, source-aware guidance.
 */

export type LegalDomain =
  | "قانون الالتزامات والعقود"
  | "المسطرة المدنية"
  | "المسطرة الجنائية"
  | "مدونة الشغل"
  | "مدونة الأسرة"
  | "القانون التجاري"
  | "الكراء"
  | "التنفيذ"
  | "الآجال وطرق الطعن"
  | "الاجتهاد القضائي"
  | "غير محدد";

export type LegalIntent =
  | "contract-validity"
  | "debt-recovery"
  | "appeal-deadline"
  | "auction-increase"
  | "source-lookup"
  | "general-legal-question";

export type LegalSourceType =
  | "official-legislation"
  | "jurisprudence"
  | "administrative-guidance"
  | "commentary";

export type LegalSource = {
  id: string;
  title: string;
  lawNumber: string;
  status: string;
  publishedAt: string;
  gazette: string;
  officialUrl: string;
  keywords: string[];
  summary: string;
  answer?: string;
  domains: LegalDomain[];
  sourceType: LegalSourceType;
  jurisdiction: "Morocco";
  effectiveFrom?: string;
  effectiveTo?: string;
  articleNumbers?: string[];
};

export type QueryAnalysis = {
  original: string;
  normalized: string;
  tokens: string[];
  expandedTerms: string[];
  domains: LegalDomain[];
  intent: LegalIntent;
  eventDate?: string;
};

export type RetrievalHit = {
  source: LegalSource;
  score: number;
  lexicalScore: number;
  domainMatch: boolean;
  rejectedReason?: "domain-mismatch" | "effective-date" | "low-relevance";
};

export type RetrievalResult = {
  analysis: QueryAnalysis;
  hits: RetrievalHit[];
  relevantHits: RetrievalHit[];
  confidence: "high" | "medium" | "low";
  gap?: string;
};

export type AnswerValidation = {
  valid: boolean;
  reasons: string[];
  citedSourceIds: string[];
};

export type GeneratedLegalAnswer = {
  text: string;
  sources: LegalSource[];
  retrieval: RetrievalResult;
  validation: AnswerValidation;
};

/** The starter corpus is intentionally small, but its metadata is explicit. */
export const LEGAL_SOURCES: LegalSource[] = [
  {
    id: "MA-CPC-479-SIXTH-INCREASE",
    title: "قانون المسطرة المدنية — الزيادة بالسدس في السمسرة العقارية",
    lawNumber: "الفصل 479",
    status: "نص مسطري خاص بالبيع القضائي بالمزاد",
    publishedAt: "النص الرسمي المجمّع ببوابة وزارة العدل",
    gazette: "قانون المسطرة المدنية",
    officialUrl:
      "https://adala.justice.gov.ma/api/uploads/2024/02/01/%D8%A7%D9%84%D9%85%D8%B3%D8%B7%D8%B1%D8%A9%20%D8%A7%D9%84%D9%85%D8%AF%D9%86%D9%8A%D8%A9-1706795354315.pdf",
    keywords: [
      "السدس",
      "الزيادة بالسدس",
      "البيوعات العقارية",
      "البيع العقاري",
      "المزاد",
      "السمسرة",
      "الفصل 479",
      "الحجز العقاري",
    ],
    summary: "ينظم الفصل 479 عرض الزيادة بالسدس بعد السمسرة في البيع القضائي للعقار.",
    answer:
      "تكون الزيادة بالسدس في البيع القضائي للعقار بالمزاد، لا في البيع الرضائي العادي. ووفق الفصل 479 من قانون المسطرة المدنية، يمكن لكل شخص داخل عشرة أيام من تاريخ السمسرة أن يقدم عرضاً يفوق بمقدار السدس ثمن البيع الأصلي والمصاريف، مع تعهد كتابي بالبقاء متزايداً. وبعد انصرام ثلاثين يوماً تجرى سمسرة نهائية وفق الإجراءات نفسها. يجب التحقق من طبيعة المسطرة والنص النافذ في الملف قبل الاعتماد.",
    domains: ["المسطرة المدنية"],
    sourceType: "official-legislation",
    jurisdiction: "Morocco",
    articleNumbers: ["479"],
  },
  {
    id: "MA-CPC-58-25",
    title: "قانون المسطرة المدنية",
    lawNumber: "القانون رقم 58.25",
    status: "يدخل حيز التنفيذ في 23 غشت 2026",
    publishedAt: "23 فبراير 2026",
    gazette: "الجريدة الرسمية عدد 7485",
    officialUrl: "https://www.sgg.gov.ma/BO/AR/3111/2026/BO_7485_Ar.pdf",
    keywords: ["المسطرة المدنية", "مدني", "قانون 58.25", "الجريدة الرسمية", "المحكمة"],
    summary:
      "مرجع تشريعي حديث للمسطرة المدنية، مع ضرورة التحقق من النص الرسمي وآخر تعديل قبل الاعتماد.",
    domains: ["المسطرة المدنية", "الآجال وطرق الطعن"],
    sourceType: "official-legislation",
    jurisdiction: "Morocco",
    effectiveFrom: "2026-08-23",
  },
  {
    id: "MA-CPP-AMEND-03-23",
    title: "قانون المسطرة الجنائية وتعديله",
    lawNumber: "القانون رقم 03.23 المعدل للقانون رقم 22.01",
    status: "يدخل حيز التنفيذ بعد ثلاثة أشهر من تاريخ النشر",
    publishedAt: "8 شتنبر 2025",
    gazette: "الجريدة الرسمية عدد 7437",
    officialUrl: "https://www.sgg.gov.ma/BO/AR/3130/2025/BO_7437_Ar.pdf",
    keywords: ["المسطرة الجنائية", "جنائي", "قانون 03.23", "قانون 22.01", "الجريدة الرسمية"],
    summary: "تعديل تشريعي للمسطرة الجنائية؛ يجب احتساب تاريخ النفاذ وفق النص الرسمي المنشور.",
    domains: ["المسطرة الجنائية"],
    sourceType: "official-legislation",
    jurisdiction: "Morocco",
    effectiveFrom: "2025-12-08",
  },
];

const STOP_WORDS = new Set(
  [
    "ما",
    "هو",
    "هي",
    "من",
    "في",
    "على",
    "عن",
    "الى",
    "إلى",
    "و",
    "أو",
    "وفق",
    "بموجب",
    "حول",
    "هل",
    "كيف",
    "ماهي",
    "المغربي",
    "المغربية",
    "قانون",
    "رقم",
  ].map(normalizeArabic),
);

const DOMAIN_TERMS: Record<LegalDomain, string[]> = {
  "قانون الالتزامات والعقود": ["عقد", "العقد", "صحه العقد", "الالتزامات", "التراضي", "الاهليه"],
  "المسطرة المدنية": ["مسطره مدنيه", "مدنيه", "المحكمه", "المقال", "السمسره", "المزاد"],
  "المسطرة الجنائية": ["مسطره جنائيه", "جنائي", "جريمه", "المتهم", "النيابه"],
  "مدونة الشغل": ["شغل", "اجير", "اجره", "فصل", "مشغل"],
  "مدونة الأسرة": ["اسره", "زواج", "طلاق", "نفقه", "حضانة"],
  "القانون التجاري": ["تجاري", "تاجر", "شركه", "افلاس", "صعوبه المقاوله"],
  الكراء: ["كراء", "ايجار", "مكري", "مكتري", "وجيبه"],
  التنفيذ: ["تنفيذ", "حجز", "منفذ عليه", "السند التنفيذي"],
  "الآجال وطرق الطعن": ["استئناف", "طعن", "اجل", "اخر يوم", "التبليغ", "التعرض", "النقض"],
  "الاجتهاد القضائي": ["اجتهاد", "قرار قضائي", "محكمه النقض"],
  "غير محدد": [],
};

const CONCEPT_EXPANSIONS: Record<string, string[]> = {
  "اعتراف بدين": [
    "اقرار بالدين",
    "اثبات",
    "حلول الاجل",
    "اعذار",
    "امر بالاداء",
    "دعوى الاداء",
    "تنفيذ",
  ],
  "شروط صحه العقد": ["التراضي", "الاهليه", "المحل", "السبب", "الرضا", "الالتزام"],
  "اخر يوم للاستئناف": ["اجل الاستئناف", "حساب الاجل", "التبليغ", "العطلة", "يوم العمل"],
};

/** Normalize for matching only. Original text remains available to the UI. */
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

function terms(value: string): string[] {
  return normalizeArabic(value)
    .split(" ")
    .filter((term) => term.length > 1 && !STOP_WORDS.has(term));
}

function containsPhrase(value: string, phrase: string): boolean {
  return normalizeArabic(value).includes(normalizeArabic(phrase));
}

function detectEventDate(question: string): string | undefined {
  const months: Record<string, string> = {
    يناير: "01",
    فبراير: "02",
    مارس: "03",
    أبريل: "04",
    ابريل: "04",
    ماي: "05",
    يونيو: "06",
    يوليوز: "07",
    يوليو: "07",
    غشت: "08",
    شتنبر: "09",
    سبتمبر: "09",
    أكتوبر: "10",
    اكتوبر: "10",
    نونبر: "11",
    نوفمبر: "11",
    دجنبر: "12",
    ديسمبر: "12",
  };
  const match = normalizeArabic(question).match(/(\d{1,2})\s+([^\s]+)\s+(\d{4})/);
  if (!match || !months[match[2]]) return undefined;
  return `${match[3]}-${months[match[2]]}-${match[1].padStart(2, "0")}`;
}

export function analyzeLegalQuery(question: string): QueryAnalysis {
  const normalized = normalizeArabic(question);
  const queryTerms = terms(question);
  const domains = (Object.entries(DOMAIN_TERMS) as [LegalDomain, string[]][])
    .filter(([, signals]) => signals.some((signal) => containsPhrase(question, signal)))
    .map(([domain]) => domain)
    .filter((domain) => domain !== "غير محدد");

  let intent: LegalIntent = "general-legal-question";
  if (containsPhrase(question, "شروط صحة العقد") || containsPhrase(question, "اركان العقد")) {
    intent = "contract-validity";
    if (!domains.includes("قانون الالتزامات والعقود")) domains.unshift("قانون الالتزامات والعقود");
  } else if (
    containsPhrase(question, "اعتراف بدين") ||
    /اقرض|قرض|امتنع عن الاداء/.test(normalized)
  ) {
    intent = "debt-recovery";
    if (!domains.includes("التنفيذ")) domains.push("التنفيذ");
  } else if (
    containsPhrase(question, "اخر يوم للاستئناف") ||
    /اجل.*استئناف|استئناف.*اجل/.test(normalized)
  ) {
    intent = "appeal-deadline";
    if (!domains.includes("الآجال وطرق الطعن")) domains.unshift("الآجال وطرق الطعن");
  } else if (
    containsPhrase(question, "الزيادة بالسدس") ||
    containsPhrase(question, "السمسرة العقارية")
  ) {
    intent = "auction-increase";
    if (!domains.includes("المسطرة المدنية")) domains.unshift("المسطرة المدنية");
  } else if (/قانون رقم|القانون رقم|الفصل/.test(normalized)) {
    intent = "source-lookup";
  }

  const expandedTerms = new Set(queryTerms);
  for (const [phrase, expansion] of Object.entries(CONCEPT_EXPANSIONS)) {
    if (containsPhrase(question, phrase))
      expansion.forEach((term) => terms(term).forEach((item) => expandedTerms.add(item)));
  }
  return {
    original: question,
    normalized,
    tokens: queryTerms,
    expandedTerms: [...expandedTerms],
    domains: domains.length ? domains : ["غير محدد"],
    intent,
    eventDate: detectEventDate(question),
  };
}

function sourceText(source: LegalSource): string {
  return [
    source.title,
    source.lawNumber,
    source.gazette,
    source.summary,
    source.answer ?? "",
    ...source.keywords,
  ].join(" ");
}

function isEffective(source: LegalSource, eventDate?: string): boolean {
  if (eventDate && source.effectiveFrom && eventDate < source.effectiveFrom) return false;
  if (eventDate && source.effectiveTo && eventDate > source.effectiveTo) return false;
  return source.jurisdiction === "Morocco";
}

function rankSource(source: LegalSource, analysis: QueryAnalysis): RetrievalHit {
  const text = normalizeArabic(sourceText(source));
  const title = normalizeArabic(source.title);
  const queryTerms = analysis.expandedTerms;
  const lexicalScore = queryTerms.reduce((score, term) => {
    if (!text.includes(term)) return score;
    return (
      score +
      (title.includes(term)
        ? 3
        : source.keywords.some((keyword) => normalizeArabic(keyword).includes(term))
          ? 2
          : 1)
    );
  }, 0);
  const domainMatch =
    analysis.domains.includes("غير محدد") ||
    analysis.domains.some((domain) => source.domains.includes(domain));
  const phraseBoost = Object.keys(CONCEPT_EXPANSIONS).some(
    (phrase) => containsPhrase(analysis.original, phrase) && containsPhrase(text, phrase),
  )
    ? 4
    : 0;
  const lawNumberBoost = analysis.normalized.includes(normalizeArabic(source.lawNumber)) ? 8 : 0;
  return {
    source,
    lexicalScore,
    score: lexicalScore + (domainMatch ? 5 : -8) + phraseBoost + lawNumberBoost,
    domainMatch,
    rejectedReason: !isEffective(source, analysis.eventDate)
      ? "effective-date"
      : !domainMatch
        ? "domain-mismatch"
        : undefined,
  };
}

export function retrieveLegalSources(question: string): RetrievalResult {
  const analysis = analyzeLegalQuery(question);
  const hits = LEGAL_SOURCES.map((source) => rankSource(source, analysis))
    .map((hit) => ({
      ...hit,
      rejectedReason: !isEffective(hit.source, analysis.eventDate)
        ? "effective-date"
        : hit.rejectedReason,
    }))
    .sort((a, b) => b.score - a.score);
  const relevantHits = hits.filter(
    (hit) => !hit.rejectedReason && hit.lexicalScore > 0 && hit.score >= 5,
  );
  const best = relevantHits[0]?.score ?? 0;
  const confidence = best >= 12 ? "high" : best >= 7 ? "medium" : "low";
  let gap: string | undefined;
  if (!relevantHits.length) {
    gap =
      analysis.intent === "contract-validity"
        ? "قاعدة المعرفة الحالية لا تتضمن نصوصاً مفهرسة مباشرة حول شروط صحة العقد في قانون الالتزامات والعقود."
        : analysis.intent === "debt-recovery"
          ? "قاعدة المعرفة الحالية لا تتضمن سنداً مفهرساً مباشرة لمساطر استيفاء الدين أو الأمر بالأداء."
          : analysis.intent === "appeal-deadline"
            ? "لا يوجد في الفهرس الحالي سند كافٍ لتحديد أجل الاستئناف أو طريقة احتسابه."
            : "لا يوجد في الفهرس الحالي سند كافٍ يرتبط مباشرة بهذا السؤال.";
  }
  return { analysis, hits, relevantHits, confidence, gap };
}

/** Backward-compatible source-only API used by the existing page and tests. */
export function searchLegalSources(question: string): LegalSource[] {
  return retrieveLegalSources(question).relevantHits.map((hit) => hit.source);
}

/** A citation is useful only when its indexed passage carries the claim's terms. */
export function sourceSupportsClaim(claim: string, source: LegalSource): boolean {
  const claimTerms = new Set(terms(claim));
  if (!claimTerms.size) return false;
  const evidenceTerms = new Set(terms(`${source.title} ${source.summary} ${source.answer ?? ""}`));
  const matched = [...claimTerms].filter((term) => evidenceTerms.has(term)).length;
  return matched / claimTerms.size >= 0.35;
}

/** Removes unsupported citation cards instead of attaching every retrieved hit. */
export function filterSupportedSources(claim: string, sources: LegalSource[]): LegalSource[] {
  return sources.filter((source) => sourceSupportsClaim(claim, source));
}

function fallbackAnswer(retrieval: RetrievalResult): string {
  switch (retrieval.analysis.intent) {
    case "debt-recovery":
      return "المعطيات تشير إلى مطالبة بدين مثبتة باعتراف بالدين. لا تتضمن قاعدة المعرفة الحالية سنداً مباشراً يتيح اختيار المسطرة أو الجزم بنتيجتها. قبل توجيه الإجراء، يلزم التحقق من: هل الاعتراف مكتوب وموقع؟ هل الدين حالّ الأداء؟ هل حُدد تاريخ للأداء؟ هل وُجّه إعذار؟ ما هوية المدين وعنوانه؟ هل الوثيقة رسمية أم عرفية؟ هل الدين محل منازعة؟ وهل تتوافر شروط الأمر بالأداء أو يلزم بحث دعوى الأداء والتنفيذ؟ كما يجب التحقق من المحكمة المختصة وأي تقادم محتمل.";
    case "appeal-deadline":
      return "لا يمكن تحديد آخر يوم للاستئناف من تاريخ التبليغ وحده. يلزم أولاً تحديد نوع القضية والمحكمة والقرار، وهل هو قابل للاستئناف، والنص الذي يحدد الأجل، وصحة وطريقة التبليغ، وما إذا كان يوم التبليغ يُحتسب، وأثر نهايات الأسبوع والعطل الرسمية وأي قاعدة انتقالية أو خاصة. بعد استكمال هذه المعطيات يمكن إجراء الحساب بصورة شفافة مع بيان السند المستعمل.";
    case "contract-validity":
      return (
        retrieval.gap ??
        "لم يُتحقق من سند مباشر حول شروط صحة العقد في الفهرس الحالي؛ لا ينبغي استبداله بنصوص مسطرية غير مرتبطة."
      );
    default:
      return (
        retrieval.gap ??
        "لم يُتحقق من سند مباشر يرتبط بالسؤال في قاعدة المعرفة الحالية. يرجى تحديد المجال أو النص المطلوب، دون افتراض أن نتيجة مشابهة لفظياً تصلح سنداً."
      );
  }
}

function validateAnswer(
  question: string,
  text: string,
  sources: LegalSource[],
  retrieval: RetrievalResult,
): AnswerValidation {
  const reasons: string[] = [];
  const citedSourceIds = sources.map((source) => source.id);
  if (retrieval.relevantHits.some((hit) => !sources.some((source) => source.id === hit.source.id)))
    reasons.push("retrieved source omitted from citation set");
  if (retrieval.analysis.intent === "contract-validity" && /الفصل 479|الزيادة بالسدس/.test(text))
    reasons.push("contract answer contains auction-only material");
  if (
    retrieval.analysis.intent === "appeal-deadline" &&
    /آخر يوم هو|اخر يوم هو|ينتهي في \d/.test(text)
  )
    reasons.push("deadline stated without sufficient facts");
  if (
    sources.some(
      (source) =>
        source.effectiveFrom &&
        retrieval.analysis.eventDate &&
        retrieval.analysis.eventDate < source.effectiveFrom,
    )
  )
    reasons.push("future-effective source cited for an earlier event");
  if (sources.some((source) => source.jurisdiction !== "Morocco"))
    reasons.push("non-Moroccan source cited");
  if (sources.some((source) => !sourceSupportsClaim(text, source)))
    reasons.push("citation passage does not support answer");
  if (!text.trim()) reasons.push("empty answer");
  return { valid: reasons.length === 0, reasons, citedSourceIds };
}

export function generateLegalAnswer(question: string): GeneratedLegalAnswer {
  const retrieval = retrieveLegalSources(question);
  const sources = retrieval.relevantHits.map((hit) => hit.source);
  const text = sources[0]?.answer ?? fallbackAnswer(retrieval);
  const validation = validateAnswer(question, text, sources, retrieval);
  if (!validation.valid) {
    const safeRetrieval = {
      ...retrieval,
      relevantHits: [],
      gap: "تعذر اجتياز فحص الصلة؛ لا يمكن عرض السند المسترجع بأمان.",
    };
    return { text: fallbackAnswer(safeRetrieval), sources: [], retrieval, validation };
  }
  return { text, sources, retrieval, validation };
}
