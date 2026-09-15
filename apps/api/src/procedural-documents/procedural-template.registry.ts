import type {
  FieldRequirement,
  FieldSource,
  ProceduralDocumentCategory,
  TemplateFieldSpec,
  ValidationSeverity,
} from "@defaa/contracts";

/**
 * Template-first architecture for طلبات التبليغ والتنفيذ.
 *
 * The wording of a procedural request is NOT generated. It comes from one of
 * the templates below, each of which carries:
 *
 *   • its own version, so a request filed last year can still be reproduced
 *     exactly after the template has moved on;
 *   • the fields it reads, and — per field — whether a missing value blocks the
 *     document, warns, or is merely noted;
 *   • the articles the requirement comes from, by law code and article number.
 *
 * The article numbers here are citations into the stored corpus, not quotations
 * from it. `LegalBasisResolver` looks each one up in `legal_chunks` at request
 * time; an article the corpus does not hold is reported as unavailable rather
 * than printed from memory. Nothing in this file asserts what an article SAYS.
 *
 * Sources the field lists were taken from (both in `legal-data/legislation/`):
 *
 *   CPC       — القانون رقم 58.25 المتعلق بالمسطرة المدنية،
 *               الظهير الشريف رقم 1.26.07، بوابة عدالة.
 *   HUISSIER  — القانون رقم 46.21 المتعلق بتنظيم مهنة المفوضين القضائيين،
 *               الظهير الشريف رقم 1.25.49، ج.ر. عدد 7412، بوابة عدالة.
 *
 * ADDING A TEMPLATE: append a new entry. ADDING A VERSION: append a new entry
 * with the same `code`, a higher `version`, and an `effectiveFrom`; close the
 * previous one with `effectiveUntil` and `active: false`. Existing documents
 * keep pointing at the version they were built from, so nothing is rewritten
 * retroactively. See docs/features/procedural-documents.md.
 */

export interface LegalBasisCitation {
  lawCode: string;
  article: string;
  /** Why this template cites it, in Arabic — shown beside the citation. */
  noteAr: string;
}

/** The values a template can read, after collection and any override. */
export type TemplateValues = Readonly<Record<string, string | null>>;

export interface ProceduralTemplate {
  code: string;
  version: number;
  category: ProceduralDocumentCategory;
  titleAr: string;
  descriptionAr: string;
  /**
   * Court types this template is written for. Empty means it does not depend on
   * the court type.
   */
  applicableCourtTypes: readonly string[];
  /** Must a decision be chosen before the request can be prepared? */
  requiresDecision: boolean;
  /**
   * When set, only these decision types may be chosen. A طلب تبليغ قرار against
   * a first-instance حكم is a mis-filed request, not a stylistic choice.
   */
  decisionTypes?: readonly string[];
  /** One document per targeted party, each carrying only that party's data. */
  perParty: boolean;
  /** A registry-copy request concerns the decision and firm client, not an opposing party. */
  requiresTargetParty?: boolean;
  /** Copy requests do not themselves commence notification or enforcement. */
  procedureEffect?: "NONE";
  /** The formal court-registry layout used for requests to obtain copies. */
  pdfLayout?: "REGISTRY_COPY_REQUEST";
  fields: readonly TemplateFieldSpec[];
  legalBasis: readonly LegalBasisCitation[];
  /** الوثائق الواجب إرفاقها بالطلب, listed in the document itself. */
  attachmentsAr: readonly string[];
  effectiveFrom: string;
  effectiveUntil: string | null;
  active: boolean;
  /** Builds the Arabic body. Receives only resolved values, never a record. */
  render: (values: TemplateValues) => string;
}

// --- Field helpers ----------------------------------------------------------

function field(
  key: string,
  labelAr: string,
  source: FieldSource,
  requirement: FieldRequirement,
  missingSeverity: ValidationSeverity,
  missingMessageAr: string,
  options: {
    legalBasis?: { lawCode: string; article: string };
    editable?: boolean;
    defaultValue?: string;
  } = {},
): TemplateFieldSpec {
  return {
    key,
    labelAr,
    source,
    requirement,
    missingSeverity,
    missingMessageAr,
    editable: options.editable ?? true,
    ...(options.defaultValue !== undefined ? { defaultValue: options.defaultValue } : {}),
    ...(options.legalBasis ? { legalBasis: options.legalBasis } : {}),
  };
}

/**
 * The professional identity of the filing practice. Required on every request —
 * a request that does not say who is making it cannot be acted on — but the
 * telephone and the email are not required by any text, so they only inform.
 */
const OFFICE_FIELDS: readonly TemplateFieldSpec[] = [
  field(
    "lawyerName",
    "اسم المحامي",
    "LAWYER",
    "REQUIRED",
    "BLOCKING",
    "اسم المحامي غير مسجل. يرجى استكماله في إعدادات المكتب قبل إنشاء الطلب.",
  ),
  field("lawyerTitle", "الصفة المهنية", "LAWYER", "OPTIONAL", "INFO", "الصفة المهنية غير مسجلة."),
  field(
    "barAssociation",
    "هيئة المحامين",
    "CABINET",
    "OPTIONAL",
    "WARNING",
    "هيئة المحامين غير مسجلة في إعدادات المكتب.",
  ),
  field(
    "officeAddress",
    "عنوان المكتب",
    "CABINET",
    "REQUIRED",
    "BLOCKING",
    "عنوان المكتب غير مسجل. يرجى استكماله في إعدادات المكتب قبل إنشاء الطلب.",
  ),
  field("officePhone", "هاتف المكتب", "CABINET", "OPTIONAL", "INFO", "هاتف المكتب غير مسجل."),
  field(
    "officeEmail",
    "البريد الإلكتروني المهني",
    "CABINET",
    "OPTIONAL",
    "INFO",
    "البريد الإلكتروني المهني غير مسجل.",
  ),
];

/** The dossier's own identity: the firm's file number and the court's. */
const DOSSIER_FIELDS: readonly TemplateFieldSpec[] = [
  field(
    "dossierInternalReference",
    "رقم الملف بالمكتب",
    "DOSSIER",
    "REQUIRED",
    "BLOCKING",
    "رقم الملف بالمكتب غير مسجل.",
  ),
  field(
    "court",
    "المحكمة",
    "DOSSIER",
    "REQUIRED",
    "BLOCKING",
    "المحكمة غير مسجلة في هذا الملف. يرجى استكمالها قبل إنشاء الطلب.",
  ),
  field(
    "dossierCourtReference",
    "رقم الملف بالمحكمة",
    "DOSSIER",
    "CONDITIONAL",
    "WARNING",
    "رقم الملف بالمحكمة غير مسجل في هذا الملف.",
  ),
  field("chamber", "الغرفة / القسم", "DOSSIER", "OPTIONAL", "INFO", "الغرفة غير مسجلة."),
];

/**
 * The decision a request concerns. Its number and date are BLOCKING because a
 * request that does not identify the decision identifies nothing — and because
 * inventing either is precisely the failure this system exists to prevent.
 */
const DECISION_FIELDS: readonly TemplateFieldSpec[] = [
  field("decisionTypeAr", "نوع المقرر", "DECISION", "REQUIRED", "BLOCKING", "نوع المقرر غير محدد."),
  field(
    "decisionNumber",
    "رقم المقرر",
    "DECISION",
    "REQUIRED",
    "BLOCKING",
    "رقم المقرر غير مسجل في هذا الملف. يرجى تسجيله قبل إنشاء الطلب.",
  ),
  field(
    "decisionDate",
    "تاريخ المقرر",
    "DECISION",
    "REQUIRED",
    "BLOCKING",
    "تاريخ المقرر غير مسجل في هذا الملف. يرجى تسجيله قبل إنشاء الطلب.",
  ),
  field(
    "decisionIssuingCourt",
    "المحكمة المصدرة",
    "DECISION",
    "REQUIRED",
    "BLOCKING",
    "المحكمة المصدرة للمقرر غير مسجلة.",
  ),
  field(
    "decisionCourtCaseNumber",
    "رقم الملف القضائي للمقرر",
    "DECISION",
    "OPTIONAL",
    "INFO",
    "رقم الملف القضائي المرتبط بالمقرر غير مسجل.",
  ),
];

/** The client the request is made for, and the party it is directed at. */
const CLIENT_FIELDS: readonly TemplateFieldSpec[] = [
  field("clientName", "اسم الموكل", "CLIENT", "REQUIRED", "BLOCKING", "اسم الموكل غير محدد."),
  field(
    "clientRoleAr",
    "صفة الموكل في الدعوى",
    "CLIENT",
    "REQUIRED",
    "BLOCKING",
    "صفة الموكل في الدعوى غير مسجلة.",
  ),
  field(
    "clientAddress",
    "عنوان الموكل",
    "CLIENT",
    "CONDITIONAL",
    "WARNING",
    "عنوان الموكل غير مسجل في بيانات الطرف.",
  ),
  field(
    "clientLegalRepresentative",
    "ممثل الموكل القانوني",
    "CLIENT",
    "CONDITIONAL",
    "WARNING",
    "الموكل شخص اعتباري ولم يُسجل ممثله القانوني.",
  ),
];

function targetFields(addressMessageAr: string): readonly TemplateFieldSpec[] {
  return [
    field(
      "targetPartyName",
      "اسم الطرف المعني",
      "PARTY",
      "REQUIRED",
      "BLOCKING",
      "لم يتم تحديد الطرف المعني بالإجراء.",
    ),
    field(
      "targetPartyRoleAr",
      "صفة الطرف في القضية",
      "PARTY",
      "REQUIRED",
      "BLOCKING",
      "صفة الطرف في القضية غير مسجلة.",
    ),
    field("targetPartyAddress", "عنوان الطرف", "PARTY", "REQUIRED", "BLOCKING", addressMessageAr, {
      legalBasis: { lawCode: "CPC", article: "84" },
    }),
    field("targetPartyCity", "مدينة الطرف", "PARTY", "OPTIONAL", "INFO", "مدينة الطرف غير مسجلة."),
    field(
      "targetPartyLegalRepresentative",
      "الممثل القانوني للطرف",
      "PARTY",
      "CONDITIONAL",
      "WARNING",
      "الطرف شخص اعتباري ولم يُسجل ممثله القانوني، والتبليغ يسلم لممثله القانوني أو من يقوم مقامه.",
      { legalBasis: { lawCode: "CPC", article: "84" } },
    ),
  ];
}

// --- Rendering helpers ------------------------------------------------------

/**
 * Every generated document opens with this line.
 *
 * The system never produces an official act of a مفوض قضائي or of a court, and
 * a draft must not be able to pass for one. The banner says what the paper is
 * before it says anything else, and `finalize` replaces «مسودة» with the
 * approved wording rather than removing the statement.
 */
export const DRAFT_BANNER_AR = "مسودة - وثيقة داخلية أعدها مكتب المحاماة، غير موقعة وغير مودعة.";
export const APPROVED_BANNER_AR =
  "وثيقة أعدها مكتب المحاماة لتقديمها إلى الجهة المختصة. لا تقوم مقام أي محضر أو شهادة صادرة عن مفوض قضائي أو عن المحكمة.";

function line(label: string, value: string | null): string | null {
  return value && value.trim().length > 0 ? `${label}: ${value.trim()}` : null;
}

function block(lines: Array<string | null>): string {
  return lines.filter((entry): entry is string => entry !== null).join("\n");
}

function join(sections: Array<string | null>): string {
  return sections
    .filter((section): section is string => section !== null && section.trim().length > 0)
    .join("\n\n");
}

/** The heading block every request carries: who is filing, and for which file. */
function officeHeader(values: TemplateValues): string {
  return block([
    line("الأستاذ", values.lawyerName),
    line("الصفة", values.lawyerTitle),
    line("هيئة المحامين", values.barAssociation),
    line("عنوان المكتب", values.officeAddress),
    line("الهاتف", values.officePhone),
    line("البريد الإلكتروني", values.officeEmail),
  ]);
}

function dossierBlock(values: TemplateValues): string {
  return block([
    line("المحكمة", values.court),
    line("الغرفة / القسم", values.chamber),
    line("رقم الملف بالمحكمة", values.dossierCourtReference),
    line("رقم الملف بالمكتب", values.dossierInternalReference),
  ]);
}

function decisionBlock(values: TemplateValues): string {
  return block([
    line("نوع المقرر", values.decisionTypeAr),
    line("عدد المقرر", values.decisionNumber),
    line("تاريخ المقرر", values.decisionDate),
    line("المحكمة المصدرة", values.decisionIssuingCourt),
    line("رقم الملف القضائي", values.decisionCourtCaseNumber),
  ]);
}

function partiesBlock(values: TemplateValues, targetLabel: string): string {
  return join([
    block([
      "لفائدة:",
      line("الاسم", values.clientName),
      line("الصفة", values.clientRoleAr),
      line("العنوان", values.clientAddress),
      line("الممثل القانوني", values.clientLegalRepresentative),
    ]),
    block([
      `${targetLabel}:`,
      line("الاسم", values.targetPartyName),
      line("الصفة", values.targetPartyRoleAr),
      line("العنوان", values.targetPartyAddress),
      line("المدينة", values.targetPartyCity),
      line("الممثل القانوني", values.targetPartyLegalRepresentative),
    ]),
  ]);
}

function attachmentsBlock(attachments: readonly string[]): string {
  return block(["الوثائق المرفقة:", ...attachments.map((entry) => `- ${entry}`)]);
}

function signatureBlock(values: TemplateValues): string {
  return block([
    line("حرر بـ", values.officeCity),
    line("بتاريخ", values.documentDate),
    "",
    "الأستاذ(ة) المحامي(ة)",
    values.lawyerName ?? "",
  ]);
}

// --- Service templates (التبليغ) --------------------------------------------

const SERVICE_ATTACHMENTS = [
  "نسخة من المقرر القضائي موضوع الطلب",
  "نسخة من هذا الطلب بعدد الأطراف المعنية",
] as const;

/**
 * Shared body for the four «طلب تبليغ مقرر» variants. They differ in title, in
 * the decision types they accept, and in nothing else — the procedure for
 * serving a حكم and a قرار is the same one.
 */
function renderServiceRequest(titleAr: string, values: TemplateValues): string {
  return join([
    officeHeader(values),
    block(["إلى السيد رئيس كتابة الضبط", values.court ? `بـ${values.court}` : null]),
    titleAr,
    dossierBlock(values),
    "بيانات المقرر المطلوب تبليغه:",
    decisionBlock(values),
    partiesBlock(values, "الطرف المراد تبليغه"),
    values.judicialOfficerName
      ? `المفوض القضائي المختار لإنجاز الإجراء: ${values.judicialOfficerName}`
      : null,
    block([
      "يلتمس الطالب، بصفته نائبا عن الطرف المذكور أعلاه، التفضل باتخاذ إجراءات تبليغ المقرر",
      "المشار إليه إلى الطرف المعني في العنوان المبين أعلاه، وفق الشكليات المقررة قانونا،",
      "وإرجاع ما يفيد إنجاز الإجراء إلى ملف القضية.",
    ]),
    attachmentsBlock(SERVICE_ATTACHMENTS),
    signatureBlock(values),
  ]);
}

const SERVICE_LEGAL_BASIS: readonly LegalBasisCitation[] = [
  { lawCode: "CPC", article: "115", noteAr: "تبليغ المقرر بناء على طلب، وأماكن التسليم." },
  { lawCode: "CPC", article: "83", noteAr: "الجهة المكلفة بالتبليغ." },
  { lawCode: "CPC", article: "84", noteAr: "من يسلم إليه الطي، وتبليغ الأشخاص الاعتبارية." },
  { lawCode: "CPC", article: "85", noteAr: "شهادة التسليم وبياناتها." },
  {
    lawCode: "HUISSIER",
    article: "43",
    noteAr: "اختصاص المفوض القضائي في تبليغ المقررات القضائية.",
  },
  {
    lawCode: "HUISSIER",
    article: "46",
    noteAr: "اختيار المفوض القضائي بدائرة نفوذ محكمة الاستئناف.",
  },
  { lawCode: "HUISSIER", article: "47", noteAr: "بيان اسم المفوض القضائي المختار في الطلب." },
];

const SERVICE_FIELDS = [
  ...OFFICE_FIELDS,
  ...DOSSIER_FIELDS,
  ...DECISION_FIELDS,
  ...CLIENT_FIELDS,
  ...targetFields(
    "عنوان الطرف المراد تبليغه غير متوفر. يرجى استكمال العنوان قبل إنشاء طلب التبليغ.",
  ),
  field(
    "judicialOfficerName",
    "المفوض القضائي المختار",
    "MANUAL",
    "CONDITIONAL",
    "WARNING",
    "لم يتم تعيين المفوض القضائي المختار. يبين طالب الإجراء اسمه في الطلب.",
    { legalBasis: { lawCode: "HUISSIER", article: "47" } },
  ),
  field("officeCity", "مكان التحرير", "CABINET", "OPTIONAL", "INFO", "مدينة المكتب غير مسجلة."),
  field(
    "documentDate",
    "تاريخ الوثيقة",
    "MANUAL",
    "REQUIRED",
    "BLOCKING",
    "تاريخ الوثيقة غير محدد.",
    {
      editable: false,
    },
  ),
] as const;

function serviceTemplate(
  code: string,
  titleAr: string,
  descriptionAr: string,
  decisionTypes: readonly string[] | undefined,
): ProceduralTemplate {
  return {
    code,
    version: 1,
    category: "SERVICE",
    titleAr,
    descriptionAr,
    applicableCourtTypes: [],
    requiresDecision: true,
    ...(decisionTypes ? { decisionTypes } : {}),
    perParty: true,
    fields: SERVICE_FIELDS,
    legalBasis: SERVICE_LEGAL_BASIS,
    attachmentsAr: SERVICE_ATTACHMENTS,
    effectiveFrom: "2026-08-23",
    effectiveUntil: null,
    active: true,
    render: (values) => renderServiceRequest(titleAr, values),
  };
}

/**
 * طلب إعادة التبليغ. Prepared only against a procedure whose attempt actually
 * failed, and it prints the reason that procedure RECORDED — never a new one.
 */
const RESERVICE_TEMPLATE: ProceduralTemplate = {
  code: "SERVICE_REATTEMPT_REQUEST",
  version: 1,
  category: "SERVICE",
  titleAr: "طلب إعادة تبليغ مقرر قضائي",
  descriptionAr:
    "يُعدّ بعد تعذر محاولة تبليغ سابقة مسجلة بالملف، ويتضمن سبب التعذر كما ورد في نتيجة الإجراء.",
  applicableCourtTypes: [],
  requiresDecision: true,
  perParty: true,
  fields: [
    ...SERVICE_FIELDS,
    field(
      "previousAttemptResultAr",
      "سبب تعذر المحاولة السابقة",
      "PARTY",
      "REQUIRED",
      "BLOCKING",
      "لا توجد محاولة تبليغ سابقة متعذرة مسجلة لهذا الطرف وهذا المقرر. لا يمكن إعداد طلب إعادة التبليغ دون نتيجة مسجلة.",
      { editable: false },
    ),
    field(
      "previousAttemptDate",
      "تاريخ المحاولة السابقة",
      "PARTY",
      "CONDITIONAL",
      "WARNING",
      "تاريخ المحاولة السابقة غير مسجل.",
      { editable: false },
    ),
    field(
      "previousAttemptNumber",
      "رقم المحاولة السابقة",
      "PARTY",
      "OPTIONAL",
      "INFO",
      "رقم المحاولة السابقة غير مسجل.",
      { editable: false },
    ),
  ],
  legalBasis: [
    ...SERVICE_LEGAL_BASIS,
    { lawCode: "CPC", article: "86", noteAr: "تعذر التبليغ والإجراءات المتخذة بشأنه." },
  ],
  attachmentsAr: [...SERVICE_ATTACHMENTS, "ما يفيد نتيجة محاولة التبليغ السابقة المسجلة بالملف"],
  effectiveFrom: "2026-08-23",
  effectiveUntil: null,
  active: true,
  render: (values) =>
    join([
      officeHeader(values),
      block(["إلى السيد رئيس كتابة الضبط", values.court ? `بـ${values.court}` : null]),
      "طلب إعادة تبليغ مقرر قضائي",
      dossierBlock(values),
      "بيانات المقرر المطلوب تبليغه:",
      decisionBlock(values),
      partiesBlock(values, "الطرف المراد تبليغه"),
      block([
        "نتيجة محاولة التبليغ السابقة المسجلة بالملف:",
        line("السبب", values.previousAttemptResultAr),
        line("التاريخ", values.previousAttemptDate),
        line("رقم المحاولة", values.previousAttemptNumber),
      ]),
      values.judicialOfficerName
        ? `المفوض القضائي المختار لإنجاز الإجراء: ${values.judicialOfficerName}`
        : null,
      block([
        "بناء على ما سبق، يلتمس الطالب التفضل بإعادة اتخاذ إجراءات تبليغ المقرر المشار إليه",
        "إلى الطرف المعني في العنوان المبين أعلاه، وإرجاع ما يفيد إنجاز الإجراء إلى ملف القضية.",
      ]),
      attachmentsBlock([
        ...SERVICE_ATTACHMENTS,
        "ما يفيد نتيجة محاولة التبليغ السابقة المسجلة بالملف",
      ]),
      signatureBlock(values),
    ]),
};

/**
 * طلب تسليم نسخة عادية مشهود بمطابقتها للأصل — المادة 114 من القانون 58.25.
 *
 * This is deliberately NOT called «طلب نسخة تبليغية». The stored text of 58.25
 * names two copies a party may obtain from كتابة الضبط: النسخة العادية
 * المشهود بمطابقتها للأصل (المادة 114) and النسخة التنفيذية (المادة 449).
 * «نسخة تبليغية» is practitioners' shorthand, not an instrument the law names,
 * so the template asks for the copy the law actually provides.
 */
const COPY_REQUEST_FIELDS: readonly TemplateFieldSpec[] = [
  field(
    "requesterName",
    "اسم مقدم الطلب",
    "CLIENT",
    "REQUIRED",
    "BLOCKING",
    "اسم مقدم الطلب غير محدد.",
  ),
  field(
    "requesterAddress",
    "عنوان مقدم الطلب",
    "CLIENT",
    "OPTIONAL",
    "INFO",
    "عنوان مقدم الطلب غير مسجل.",
  ),
  field("requesterProvince", "الإقليم", "CLIENT", "OPTIONAL", "INFO", "الإقليم غير محدد."),
  field(
    "requesterNationalId",
    "رقم البطاقة الوطنية",
    "CLIENT",
    "OPTIONAL",
    "INFO",
    "رقم البطاقة الوطنية غير محدد.",
  ),
  field("documentCity", "المدينة", "DOSSIER", "OPTIONAL", "INFO", "مدينة تحرير الطلب غير محددة."),
  field("documentDate", "تاريخ الطلب", "MANUAL", "REQUIRED", "BLOCKING", "تاريخ الطلب غير محدد."),
  field("court", "المحكمة", "DOSSIER", "REQUIRED", "BLOCKING", "يرجى تحديد المحكمة."),
  field(
    "recipientTitle",
    "الجهة الموجه إليها",
    "TEMPLATE",
    "REQUIRED",
    "BLOCKING",
    "يرجى تحديد الجهة الموجه إليها.",
    { defaultValue: "رئيس مصلحة كتابة الضبط" },
  ),
  field(
    "dossierInternalReference",
    "المرجع",
    "DOSSIER",
    "REQUIRED",
    "BLOCKING",
    "المرجع غير مسجل في الملف.",
  ),
  field("caseTypeAr", "نوع الملف", "DOSSIER", "OPTIONAL", "INFO", "نوع الملف غير محدد."),
  field(
    "dossierCourtReference",
    "عدد الملف بالمحكمة",
    "DOSSIER",
    "REQUIRED",
    "BLOCKING",
    "رقم الملف بالمحكمة غير مسجل. يرجى استكماله قبل إنشاء الطلب.",
  ),
  field(
    "decisionTypeAr",
    "نوع المقرر",
    "DECISION",
    "REQUIRED",
    "BLOCKING",
    "يرجى تحديد نوع المقرر.",
  ),
  field(
    "decisionNumber",
    "عدد المقرر",
    "DECISION",
    "REQUIRED",
    "BLOCKING",
    "يرجى تحديد عدد الحكم أو القرار.",
  ),
  field(
    "decisionDate",
    "تاريخ صدور المقرر",
    "DECISION",
    "REQUIRED",
    "BLOCKING",
    "يرجى تحديد تاريخ الحكم أو القرار.",
  ),
];

function renderCopyRequest(
  copyTextAr: string,
  requestTitleAr: string,
  values: TemplateValues,
): string {
  const decisionType = values.decisionTypeAr;
  const decisionLabel =
    decisionType === "حكم"
      ? "الحكم"
      : decisionType === "أمر"
        ? "الأمر"
        : decisionType?.includes("قرار")
          ? "القرار"
          : "المقرر";
  return join([
    "الحمد لله وحده",
    values.documentCity && values.documentDate
      ? `في ${values.documentCity} بتاريخ ${values.documentDate}`
      : values.documentCity
        ? `في ${values.documentCity}`
        : line("بتاريخ", values.documentDate),
    block([
      line("من", values.requesterName),
      line("الساكن", values.requesterAddress),
      line("إقليم", values.requesterProvince),
      line("ب.ت.و رقم", values.requesterNationalId),
    ]),
    block([
      "إلى جناب السيد:",
      values.recipientTitle ?? "رئيس مصلحة كتابة الضبط",
      values.court ? `لدى ${values.court}` : null,
    ]),
    `الموضوع: ${requestTitleAr}.`,
    "سلام تام بوجود مولانا الإمام.",
    "وبعد:",
    `يشرفني أن ألتمس من سيادتكم تزويدي ب${copyTextAr} من ${decisionLabel} الصادر في الملف المشار إلى مراجعه أسفله كما يلي:`,
    block([
      line("المرجع", values.dossierInternalReference),
      line("نوع الملف", values.caseTypeAr),
      line("عدد الملف", values.dossierCourtReference),
      line(`${decisionLabel} عدد`, values.decisionNumber),
      line("صدر بتاريخ", values.decisionDate),
    ]),
    "وتفضلوا بقبول عظيم الشكر والاحترام.",
    "والسلام./.",
    block(["إمضاء:"]),
  ]);
}

const ORDINARY_COPY_TEMPLATE: ProceduralTemplate = {
  code: "SERVICE_ORDINARY_COPY_REQUEST",
  version: 1,
  category: "SERVICE",
  titleAr: "طلب سحب نسخة تبليغية",
  descriptionAr: "طلب موجه إلى كتابة الضبط للحصول على نسخة تبليغية من الحكم أو القرار أو الأمر.",
  applicableCourtTypes: [],
  requiresDecision: true,
  perParty: false,
  requiresTargetParty: false,
  procedureEffect: "NONE",
  pdfLayout: "REGISTRY_COPY_REQUEST",
  fields: COPY_REQUEST_FIELDS,
  legalBasis: [
    {
      lawCode: "CPC",
      article: "114",
      noteAr: "تسليم نسخة عادية من الحكم مشهود بمطابقتها للأصل لمن يطلبها من الأطراف.",
    },
  ],
  attachmentsAr: ["ما يفيد صفة الطالب في الدعوى"],
  effectiveFrom: "2026-08-23",
  effectiveUntil: null,
  active: true,
  render: (values) => renderCopyRequest("نسخة تبليغية", "طلب سحب نسخة تبليغية", values),
};

/**
 * طلب سحب نسخة تبليغية وتنفيذية, in the practitioners' expression. The legal
 * labels used in the request are the ordinary copy certified as conforming to
 * the original and the executory copy. It deliberately does not create either
 * follow-up file: submitting a request for a copy is not service or execution.
 */
const ORDINARY_AND_EXECUTORY_COPY_TEMPLATE: ProceduralTemplate = {
  code: "SERVICE_AND_EXECUTORY_COPY_REQUEST",
  version: 1,
  category: "SERVICE",
  titleAr: "طلب سحب نسخة تبليغية وتنفيذية",
  descriptionAr:
    "طلب موحد إلى كتابة الضبط للحصول على نسخة معدة للتبليغ ونسخة تنفيذية من المقرر نفسه. يمكن إعداد كل طلب على حدة عند الحاجة.",
  applicableCourtTypes: [],
  requiresDecision: true,
  perParty: false,
  requiresTargetParty: false,
  procedureEffect: "NONE",
  pdfLayout: "REGISTRY_COPY_REQUEST",
  fields: COPY_REQUEST_FIELDS,
  legalBasis: [
    {
      lawCode: "CPC",
      article: "114",
      noteAr: "تسليم نسخة عادية من الحكم مشهود بمطابقتها للأصل لمن يطلبها من الأطراف.",
    },
    {
      lawCode: "CPC",
      article: "449",
      noteAr: "حق الطرف المستفيد في الحصول على نسخ تنفيذية بعدد الأطراف المنفذ ضدهم.",
    },
  ],
  attachmentsAr: ["ما يفيد صفة الطالب في الدعوى"],
  effectiveFrom: "2026-08-23",
  effectiveUntil: null,
  active: true,
  render: (values) =>
    renderCopyRequest("نسخة تبليغية وأخرى تنفيذية", "طلب سحب نسخة تبليغية وتنفيذية", values),
};

// --- Enforcement templates (التنفيذ) ----------------------------------------

/**
 * The fields المادة 481 من القانون 58.25 requires طلب التنفيذ to carry:
 * the identity and domicile of both طالب التنفيذ and المطلوب فيه، a موطن مختار
 * inside the enforcing court's jurisdiction، and — where المنفذ له is
 * represented by a lawyer — that lawyer's professional electronic account and
 * national number. The attachments it requires: السند التنفيذي، copies of the
 * request and of the title by the number of parties enforced against.
 */
const ENFORCEMENT_FIELDS: readonly TemplateFieldSpec[] = [
  ...OFFICE_FIELDS,
  field(
    "lawyerProfessionalNumber",
    "الرقم الوطني للمحامي",
    "LAWYER",
    "REQUIRED",
    "BLOCKING",
    "الرقم الوطني للمحامي غير مسجل. يتعين على المحامي تحديده في طلب التنفيذ.",
    { legalBasis: { lawCode: "CPC", article: "481" } },
  ),
  field(
    "lawyerProfessionalAccount",
    "الحساب الإلكتروني المهني للمحامي",
    "LAWYER",
    "REQUIRED",
    "BLOCKING",
    "الحساب الإلكتروني المهني للمحامي غير مسجل. يتعين على المحامي تحديده في طلب التنفيذ.",
    { legalBasis: { lawCode: "CPC", article: "481" } },
  ),
  ...DOSSIER_FIELDS,
  field(
    "executionCourt",
    "المحكمة المختصة بالتنفيذ",
    "MANUAL",
    "REQUIRED",
    "BLOCKING",
    "المحكمة المختصة بالتنفيذ غير محددة. يرجى تحديدها قبل إنشاء طلب التنفيذ.",
    { legalBasis: { lawCode: "CPC", article: "475" } },
  ),
  field(
    "chosenDomicile",
    "الموطن المختار بدائرة محكمة التنفيذ",
    "MANUAL",
    "REQUIRED",
    "BLOCKING",
    "الموطن المختار بدائرة اختصاص محكمة التنفيذ غير محدد.",
    { legalBasis: { lawCode: "CPC", article: "481" } },
  ),
  ...DECISION_FIELDS,
  field(
    "executoryCopyStateAr",
    "النسخة التنفيذية",
    "DECISION",
    "REQUIRED",
    "BLOCKING",
    "لا توجد نسخة تنفيذية مسجلة لهذا المقرر. لا يجوز التنفيذ الجبري إلا بمقتضى سند تنفيذي.",
    { legalBasis: { lawCode: "CPC", article: "450" }, editable: false },
  ),
  field(
    "decisionFinalityAr",
    "وضعية المقرر من حيث الطعن",
    "DECISION",
    "CONDITIONAL",
    "WARNING",
    "لم تُسجل نهائية المقرر ولا شموله بالنفاذ المعجل. لا تكون المقررات قابلة للتنفيذ إلا إذا كانت نهائية، مع مراعاة المقتضيات المتعلقة بالتنفيذ المعجل.",
    { legalBasis: { lawCode: "CPC", article: "449" }, editable: false },
  ),
  ...CLIENT_FIELDS,
  field(
    "clientAddressForExecution",
    "موطن طالب التنفيذ",
    "CLIENT",
    "REQUIRED",
    "BLOCKING",
    "موطن طالب التنفيذ غير مسجل. يتضمن طلب التنفيذ هوية كل من طالب التنفيذ والمطلوب فيه وموطنهما.",
    { legalBasis: { lawCode: "CPC", article: "481" } },
  ),
  ...targetFields(
    "موطن المنفذ عليه غير متوفر. يتضمن طلب التنفيذ هوية كل من طالب التنفيذ والمطلوب فيه وموطنهما.",
  ),
  field("officeCity", "مكان التحرير", "CABINET", "OPTIONAL", "INFO", "مدينة المكتب غير مسجلة."),
  field(
    "documentDate",
    "تاريخ الوثيقة",
    "MANUAL",
    "REQUIRED",
    "BLOCKING",
    "تاريخ الوثيقة غير محدد.",
    {
      editable: false,
    },
  ),
];

const ENFORCEMENT_LEGAL_BASIS: readonly LegalBasisCitation[] = [
  { lawCode: "CPC", article: "449", noteAr: "قابلية المقررات للتنفيذ، والنسخ التنفيذية." },
  {
    lawCode: "CPC",
    article: "450",
    noteAr: "السند التنفيذي والحق محقق الوجود حال الأداء معين المقدار.",
  },
  { lawCode: "CPC", article: "475", noteAr: "الاختصاص المحلي لقاضي التنفيذ." },
  {
    lawCode: "CPC",
    article: "476",
    noteAr: "إجراء التنفيذ بواسطة كتابة الضبط أو المفوضين القضائيين.",
  },
  { lawCode: "CPC", article: "479", noteAr: "التنفيذ بناء على طلب الطرف المستفيد أو من ينوب عنه." },
  { lawCode: "CPC", article: "480", noteAr: "تقييد طلبات التنفيذ وفتح ملف لكل طلب." },
  { lawCode: "CPC", article: "481", noteAr: "بيانات طلب التنفيذ والوثائق المرفقة به." },
  { lawCode: "CPC", article: "482", noteAr: "محل المخابرة بدائرة اختصاص محكمة التنفيذ." },
  { lawCode: "CPC", article: "485", noteAr: "تبليغ نسخة من السند والإعذار بالتنفيذ الاختياري." },
  {
    lawCode: "HUISSIER",
    article: "43",
    noteAr: "اختصاص المفوض القضائي في تنفيذ المقررات والسندات التنفيذية.",
  },
];

const ENFORCEMENT_ATTACHMENTS = [
  "السند التنفيذي",
  "نسخ من هذا الطلب بقدر عدد المنفذ عليهم",
  "نسخ من السند التنفيذي بقدر عدد المنفذ عليهم",
] as const;

function enforcementCore(values: TemplateValues, titleAr: string, request: string[]): string {
  return join([
    officeHeader(values),
    block([
      line("الرقم الوطني للمحامي", values.lawyerProfessionalNumber),
      line("الحساب الإلكتروني المهني", values.lawyerProfessionalAccount),
    ]),
    block(["إلى السيد قاضي التنفيذ", values.executionCourt ? `بـ${values.executionCourt}` : null]),
    titleAr,
    dossierBlock(values),
    block([
      "طالب التنفيذ:",
      line("الاسم", values.clientName),
      line("الصفة", values.clientRoleAr),
      line("الموطن", values.clientAddressForExecution),
      line("الممثل القانوني", values.clientLegalRepresentative),
      line("ينوب عنه الأستاذ(ة)", values.lawyerName),
      line("الموطن المختار", values.chosenDomicile),
    ]),
    block([
      "المنفذ عليه:",
      line("الاسم", values.targetPartyName),
      line("الصفة", values.targetPartyRoleAr),
      line("الموطن", values.targetPartyAddress),
      line("المدينة", values.targetPartyCity),
      line("الممثل القانوني", values.targetPartyLegalRepresentative),
    ]),
    "بيانات السند التنفيذي:",
    block([
      line("النوع", values.decisionTypeAr),
      line("العدد", values.decisionNumber),
      line("التاريخ", values.decisionDate),
      line("المحكمة المصدرة", values.decisionIssuingCourt),
      line("رقم الملف القضائي", values.decisionCourtCaseNumber),
      line("النسخة التنفيذية", values.executoryCopyStateAr),
      line("وضعية المقرر", values.decisionFinalityAr),
    ]),
    values.operativeText ? block(["منطوق المقرر:", values.operativeText]) : null,
    values.amountBreakdownAr ? block(["المبالغ المحكوم بها:", values.amountBreakdownAr]) : null,
    block(request),
    attachmentsBlock(ENFORCEMENT_ATTACHMENTS),
    signatureBlock(values),
  ]);
}

const MONEY_FIELDS: readonly TemplateFieldSpec[] = [
  field(
    "amountBreakdownAr",
    "تفصيل المبالغ المحكوم بها",
    "DECISION",
    "REQUIRED",
    "BLOCKING",
    "لم تُسجل أي مبالغ في هذا المقرر. لا يمكن إعداد طلب تنفيذ بأداء مبلغ مالي دون مبلغ مسجل.",
    { editable: false },
  ),
  field(
    "totalAmountAr",
    "المبلغ الإجمالي",
    "DECISION",
    "REQUIRED",
    "BLOCKING",
    "المبلغ الإجمالي غير محسوب من المبالغ المسجلة.",
    { editable: false },
  ),
];

const OPERATIVE_TEXT_FIELD = field(
  "operativeText",
  "منطوق المقرر",
  "DECISION",
  "CONDITIONAL",
  "WARNING",
  "منطوق المقرر غير مؤكد. النص المستخرج آليا لا يُدرج في الوثيقة قبل مراجعته واعتماده.",
  { editable: false },
);

function enforcementTemplate(
  code: string,
  titleAr: string,
  descriptionAr: string,
  options: {
    decisionTypes?: readonly string[];
    extraFields?: readonly TemplateFieldSpec[];
    extraLegalBasis?: readonly LegalBasisCitation[];
    request: string[];
  },
): ProceduralTemplate {
  return {
    code,
    version: 1,
    category: "ENFORCEMENT",
    titleAr,
    descriptionAr,
    applicableCourtTypes: [],
    requiresDecision: true,
    ...(options.decisionTypes ? { decisionTypes: options.decisionTypes } : {}),
    perParty: true,
    fields: [...ENFORCEMENT_FIELDS, OPERATIVE_TEXT_FIELD, ...(options.extraFields ?? [])],
    legalBasis: [...ENFORCEMENT_LEGAL_BASIS, ...(options.extraLegalBasis ?? [])],
    attachmentsAr: ENFORCEMENT_ATTACHMENTS,
    effectiveFrom: "2026-08-23",
    effectiveUntil: null,
    active: true,
    render: (values) => enforcementCore(values, titleAr, options.request),
  };
}

const GENERIC_ENFORCEMENT_REQUEST = [
  "يلتمس طالب التنفيذ، بواسطة نائبه، تقييد هذا الطلب وفتح ملف للتنفيذ، واتخاذ ما يلزم من",
  "إجراءات لتنفيذ السند التنفيذي المشار إليه أعلاه في مواجهة المنفذ عليه، بما في ذلك تبليغه",
  "نسخة من السند مع إعذاره بتنفيذ ما يقضي به اختياريا.",
];

/**
 * طلب متابعة التنفيذ. Attaches to an enforcement file that already exists, so
 * the file number is required and the request states what has been done rather
 * than opening anything.
 */
const ENFORCEMENT_FOLLOWUP_TEMPLATE: ProceduralTemplate = {
  code: "ENFORCEMENT_FOLLOWUP_REQUEST",
  version: 1,
  category: "ENFORCEMENT",
  titleAr: "طلب متابعة التنفيذ في ملف تنفيذ مفتوح",
  descriptionAr: "يُقدّم في ملف تنفيذ سبق فتحه، ويتضمن رقم ملف التنفيذ وآخر إجراء مسجل به.",
  applicableCourtTypes: [],
  requiresDecision: true,
  perParty: true,
  fields: [
    ...ENFORCEMENT_FIELDS,
    field(
      "enforcementFileNumber",
      "رقم ملف التنفيذ",
      "MANUAL",
      "REQUIRED",
      "BLOCKING",
      "رقم ملف التنفيذ غير مسجل. لا يمكن إعداد طلب متابعة دون ملف تنفيذ مفتوح.",
    ),
    field(
      "lastActionAr",
      "آخر إجراء مسجل",
      "MANUAL",
      "CONDITIONAL",
      "WARNING",
      "لم يُسجل أي إجراء في ملف التنفيذ.",
      { editable: false },
    ),
    field(
      "recoveredAmountAr",
      "المبلغ المحصل",
      "MANUAL",
      "OPTIONAL",
      "INFO",
      "لم يُسجل أي مبلغ محصل.",
      { editable: false },
    ),
  ],
  legalBasis: [
    ...ENFORCEMENT_LEGAL_BASIS,
    {
      lawCode: "CPC",
      article: "476",
      noteAr: "عرض الأمر على قاضي التنفيذ عند امتناع المكلف بالتنفيذ.",
    },
  ],
  attachmentsAr: ["نسخة من هذا الطلب"],
  effectiveFrom: "2026-08-23",
  effectiveUntil: null,
  active: true,
  render: (values) =>
    join([
      officeHeader(values),
      block([
        line("الرقم الوطني للمحامي", values.lawyerProfessionalNumber),
        line("الحساب الإلكتروني المهني", values.lawyerProfessionalAccount),
      ]),
      block([
        "إلى السيد قاضي التنفيذ",
        values.executionCourt ? `بـ${values.executionCourt}` : null,
      ]),
      "طلب متابعة التنفيذ في ملف تنفيذ مفتوح",
      block([
        line("رقم ملف التنفيذ", values.enforcementFileNumber),
        line("رقم الملف بالمكتب", values.dossierInternalReference),
      ]),
      block([
        "طالب التنفيذ:",
        line("الاسم", values.clientName),
        line("الموطن", values.clientAddressForExecution),
        line("الموطن المختار", values.chosenDomicile),
      ]),
      block([
        "المنفذ عليه:",
        line("الاسم", values.targetPartyName),
        line("الموطن", values.targetPartyAddress),
      ]),
      "بيانات السند التنفيذي:",
      block([
        line("النوع", values.decisionTypeAr),
        line("العدد", values.decisionNumber),
        line("التاريخ", values.decisionDate),
        line("المحكمة المصدرة", values.decisionIssuingCourt),
      ]),
      block([
        "وضعية الملف:",
        line("آخر إجراء مسجل", values.lastActionAr),
        line("المبلغ المحصل", values.recoveredAmountAr),
      ]),
      block([
        "يلتمس طالب التنفيذ، بواسطة نائبه، التفضل بمتابعة إجراءات التنفيذ في الملف المشار إليه",
        "أعلاه، واتخاذ ما يلزم من إجراءات في مواجهة المنفذ عليه.",
      ]),
      attachmentsBlock(["نسخة من هذا الطلب"]),
      signatureBlock(values),
    ]),
};

/**
 * طلب تسليم نسخة تنفيذية — المادة 449. Addressed to كتابة الضبط of the court
 * that gave the decision, and not per party: المادة 449 grants copies «بعدد
 * الأطراف التي سيجري التنفيذ ضدهم» on one request.
 */
const EXECUTORY_COPY_TEMPLATE: ProceduralTemplate = {
  code: "ENFORCEMENT_EXECUTORY_COPY_REQUEST",
  version: 1,
  category: "ENFORCEMENT",
  titleAr: "طلب سحب نسخة تنفيذية",
  descriptionAr: "طلب موجه إلى كتابة ضبط المحكمة المصدرة للمقرر للحصول على نسخة تنفيذية.",
  applicableCourtTypes: [],
  requiresDecision: true,
  perParty: false,
  requiresTargetParty: false,
  procedureEffect: "NONE",
  pdfLayout: "REGISTRY_COPY_REQUEST",
  fields: COPY_REQUEST_FIELDS,
  legalBasis: [
    {
      lawCode: "CPC",
      article: "449",
      noteAr: "حق الطرف المستفيد في الحصول على نسخ تنفيذية بعدد الأطراف المنفذ ضدهم.",
    },
  ],
  attachmentsAr: ["ما يفيد صفة الطالب في الدعوى"],
  effectiveFrom: "2026-08-23",
  effectiveUntil: null,
  active: true,
  render: (values) => renderCopyRequest("نسخة تنفيذية", "طلب سحب نسخة تنفيذية", values),
};

// --- The registry -----------------------------------------------------------

const TEMPLATES: readonly ProceduralTemplate[] = [
  // التبليغ
  serviceTemplate(
    "SERVICE_JUDGMENT_REQUEST",
    "طلب تبليغ حكم",
    "طلب موجه إلى كتابة الضبط لتبليغ حكم صادر عن محكمة الدرجة الأولى إلى طرف معين.",
    ["JUDGMENT"],
  ),
  serviceTemplate(
    "SERVICE_APPEAL_RULING_REQUEST",
    "طلب تبليغ قرار",
    "طلب موجه إلى كتابة الضبط لتبليغ قرار استئنافي أو قرار صادر عن محكمة النقض إلى طرف معين.",
    ["APPEAL_RULING", "CASSATION_RULING"],
  ),
  serviceTemplate(
    "SERVICE_ORDER_REQUEST",
    "طلب تبليغ أمر قضائي",
    "طلب موجه إلى كتابة الضبط لتبليغ أمر قضائي إلى طرف معين.",
    ["ORDER"],
  ),
  serviceTemplate(
    "SERVICE_DECISION_REQUEST",
    "طلب تبليغ مقرر قضائي",
    "صيغة عامة لتبليغ أي مقرر قضائي مسجل بالملف إلى طرف معين.",
    undefined,
  ),
  RESERVICE_TEMPLATE,
  ORDINARY_COPY_TEMPLATE,
  ORDINARY_AND_EXECUTORY_COPY_TEMPLATE,

  // التنفيذ
  enforcementTemplate(
    "ENFORCEMENT_JUDGMENT_REQUEST",
    "طلب تنفيذ حكم",
    "طلب موجه إلى قاضي التنفيذ لتنفيذ حكم صادر عن محكمة الدرجة الأولى.",
    { decisionTypes: ["JUDGMENT"], request: GENERIC_ENFORCEMENT_REQUEST },
  ),
  enforcementTemplate(
    "ENFORCEMENT_APPEAL_RULING_REQUEST",
    "طلب تنفيذ قرار",
    "طلب موجه إلى قاضي التنفيذ لتنفيذ قرار استئنافي أو قرار صادر عن محكمة النقض.",
    { decisionTypes: ["APPEAL_RULING", "CASSATION_RULING"], request: GENERIC_ENFORCEMENT_REQUEST },
  ),
  enforcementTemplate(
    "ENFORCEMENT_ORDER_REQUEST",
    "طلب تنفيذ أمر",
    "طلب موجه إلى قاضي التنفيذ لتنفيذ أمر قضائي.",
    { decisionTypes: ["ORDER"], request: GENERIC_ENFORCEMENT_REQUEST },
  ),
  enforcementTemplate(
    "ENFORCEMENT_TITLE_REQUEST",
    "طلب تنفيذ سند تنفيذي",
    "طلب موجه إلى قاضي التنفيذ لتنفيذ سند تنفيذي مسجل بالملف، بما في ذلك محاضر الصلح المصادق عليها والمحررات الرسمية.",
    { request: GENERIC_ENFORCEMENT_REQUEST },
  ),
  enforcementTemplate(
    "ENFORCEMENT_FILE_OPEN_REQUEST",
    "طلب فتح ملف التنفيذ",
    "طلب تقييد طلب التنفيذ بكتابة الضبط وفتح ملف تودع فيه وثائق وإجراءات وأوامر التنفيذ.",
    {
      request: [
        "يلتمس طالب التنفيذ، بواسطة نائبه، التفضل بتقييد هذا الطلب بالسجل المعد لهذه الغاية",
        "وفتح ملف للتنفيذ تودع به جميع الوثائق والإجراءات والأوامر المتعلقة به.",
      ],
    },
  ),
  enforcementTemplate(
    "ENFORCEMENT_MONEY_REQUEST",
    "طلب تنفيذ حكم بأداء مبلغ مالي",
    "طلب تنفيذ مقرر يقضي بأداء مبلغ مالي، مع بيان المبالغ المسجلة بالمقرر.",
    {
      extraFields: MONEY_FIELDS,
      extraLegalBasis: [
        {
          lawCode: "CPC",
          article: "487",
          noteAr: "قبض المكلف بالتنفيذ للدين وإيداعه بصندوق المحكمة.",
        },
      ],
      request: [
        "يلتمس طالب التنفيذ، بواسطة نائبه، تقييد هذا الطلب وفتح ملف للتنفيذ، واتخاذ ما يلزم من",
        "إجراءات لاستيفاء المبالغ المحكوم بها والمبينة أعلاه في مواجهة المنفذ عليه، بما في ذلك",
        "تبليغه نسخة من السند مع إعذاره بالأداء اختياريا.",
      ],
    },
  ),
  enforcementTemplate(
    "ENFORCEMENT_OBLIGATION_ACT_REQUEST",
    "طلب تنفيذ التزام بعمل",
    "طلب تنفيذ مقرر يلزم المنفذ عليه بالقيام بعمل، مع إثبات الامتناع في محضر المكلف بالتنفيذ عند الاقتضاء.",
    {
      extraLegalBasis: [
        {
          lawCode: "CPC",
          article: "470",
          noteAr: "رفض أداء التزام بعمل، إثباته في المحضر، وعرض الأمر على قاضي التنفيذ.",
        },
      ],
      request: [
        "يلتمس طالب التنفيذ، بواسطة نائبه، تقييد هذا الطلب وفتح ملف للتنفيذ، واتخاذ ما يلزم من",
        "إجراءات لإلزام المنفذ عليه بتنفيذ الالتزام بعمل المقضي به، وإثبات أي امتناع في محضر",
        "المكلف بالتنفيذ لعرضه على قاضي التنفيذ.",
      ],
    },
  ),
  enforcementTemplate(
    "ENFORCEMENT_OBLIGATION_ABSTAIN_REQUEST",
    "طلب تنفيذ التزام بالامتناع عن عمل",
    "طلب تنفيذ مقرر يلزم المنفذ عليه بالامتناع عن عمل، مع إثبات المخالفة في محضر المكلف بالتنفيذ عند الاقتضاء.",
    {
      extraLegalBasis: [
        {
          lawCode: "CPC",
          article: "470",
          noteAr: "مخالفة إلزام بالامتناع عن عمل، إثباتها في المحضر، وعرض الأمر على قاضي التنفيذ.",
        },
      ],
      request: [
        "يلتمس طالب التنفيذ، بواسطة نائبه، تقييد هذا الطلب وفتح ملف للتنفيذ، واتخاذ ما يلزم من",
        "إجراءات بشأن الإلزام بالامتناع عن عمل المقضي به، وإثبات أي مخالفة في محضر المكلف",
        "بالتنفيذ لعرضه على قاضي التنفيذ.",
      ],
    },
  ),
  EXECUTORY_COPY_TEMPLATE,
  ENFORCEMENT_FOLLOWUP_TEMPLATE,
];

const BY_CODE = new Map<string, ProceduralTemplate[]>();
for (const template of TEMPLATES) {
  const versions = BY_CODE.get(template.code) ?? [];
  versions.push(template);
  BY_CODE.set(template.code, versions);
}
for (const versions of BY_CODE.values()) versions.sort((a, b) => b.version - a.version);

/** Every active template, in the order the wizard should offer them. */
export function listActiveTemplates(
  category?: ProceduralDocumentCategory,
): readonly ProceduralTemplate[] {
  return TEMPLATES.filter(
    (template) => template.active && (category === undefined || template.category === category),
  );
}

/**
 * The version of a template that is in force. Preparing a new request always
 * uses this one; an existing document uses `findTemplateVersion` with the
 * version it was written against.
 */
export function findActiveTemplate(code: string): ProceduralTemplate | null {
  return BY_CODE.get(code)?.find((template) => template.active) ?? null;
}

/**
 * The exact version a stored document was built from, so its wording and its
 * legal basis can still be shown after the template has moved on.
 */
export function findTemplateVersion(code: string, version: number): ProceduralTemplate | null {
  return BY_CODE.get(code)?.find((template) => template.version === version) ?? null;
}
