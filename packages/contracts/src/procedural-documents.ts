import { z } from "zod";

/**
 * الوثائق الإجرائية — the requests a Moroccan practice files to have a decision
 * served (التبليغ) or enforced (التنفيذ).
 *
 * Three distinctions run through this module and are load-bearing:
 *
 *   • A REQUEST is not a RESULT. `ProceduralDocument` is the lawyer's request.
 *     What happened afterwards lives on the procedure — `NotificationFile` or
 *     `EnforcementFile` — and is written only from a recorded fact.
 *
 *   • A TEMPLATE is not a prompt. Wording comes from a versioned template whose
 *     legal basis is stored with it, so «why does the request say this» has an
 *     answer that survives the model that happened to be running.
 *
 *   • A FIELD carries its PROVENANCE. Every value shown before generation says
 *     where it came from, and a value with no source is a gap that blocks the
 *     document rather than something to fill in.
 */

// --- Vocabulary -------------------------------------------------------------

export const PROCEDURAL_DOCUMENT_CATEGORIES = ["SERVICE", "ENFORCEMENT"] as const;
export const proceduralDocumentCategorySchema = z.enum(PROCEDURAL_DOCUMENT_CATEGORIES);
export type ProceduralDocumentCategory = z.infer<typeof proceduralDocumentCategorySchema>;

/**
 * The three choices presented by the unified request wizard.  A combined
 * request remains a single procedural-document request; the template registry
 * decides whether it produces one combined paper or a compatible set of
 * outputs.  The legacy procedure rows keep their own lifecycle below this
 * request layer.
 */
export const PROCEDURAL_DOCUMENT_REQUEST_TYPES = [
  "notification",
  "enforcement",
  "notification_and_enforcement",
] as const;
export const proceduralDocumentRequestTypeSchema = z.enum(PROCEDURAL_DOCUMENT_REQUEST_TYPES);
export type ProceduralDocumentRequestType = z.infer<typeof proceduralDocumentRequestTypeSchema>;

export const PROCEDURAL_DOCUMENT_REQUEST_TYPE_LABELS_AR: Record<
  ProceduralDocumentRequestType,
  string
> = {
  notification: "طلب تبليغ",
  enforcement: "طلب تنفيذ",
  notification_and_enforcement: "طلب تبليغ وتنفيذ",
};

export const PROCEDURAL_DOCUMENT_CATEGORY_LABELS_AR: Record<ProceduralDocumentCategory, string> = {
  SERVICE: "التبليغ",
  ENFORCEMENT: "التنفيذ",
};

export const PROCEDURAL_DOCUMENT_STATUSES = [
  "DRAFT",
  "APPROVED",
  "READY_TO_FILE",
  "FILED",
  "AWAITING_RESULT",
  "COMPLETED",
  "CANCELLED",
] as const;
export const proceduralDocumentStatusSchema = z.enum(PROCEDURAL_DOCUMENT_STATUSES);
export type ProceduralDocumentStatus = z.infer<typeof proceduralDocumentStatusSchema>;

/**
 * Labels chosen so a draft can never be mistaken for something filed. «مسودة»
 * means the document exists in the practice's own system and nowhere else.
 */
export const PROCEDURAL_DOCUMENT_STATUS_LABELS_AR: Record<ProceduralDocumentStatus, string> = {
  DRAFT: "مسودة",
  APPROVED: "معتمدة",
  READY_TO_FILE: "جاهزة للإيداع",
  FILED: "تم إيداع الطلب",
  AWAITING_RESULT: "في انتظار النتيجة",
  COMPLETED: "مكتملة",
  CANCELLED: "ملغاة",
};

/**
 * Where a value on the review screen came from. Shown next to every field so a
 * lawyer reviewing a request can tell a stored fact from something typed for
 * this document alone.
 */
export const FIELD_SOURCES = [
  "DOSSIER",
  "DECISION",
  "PARTY",
  "CLIENT",
  "CABINET",
  "LAWYER",
  "TEMPLATE",
  "MANUAL",
] as const;
export const fieldSourceSchema = z.enum(FIELD_SOURCES);
export type FieldSource = z.infer<typeof fieldSourceSchema>;

export const FIELD_SOURCE_LABELS_AR: Record<FieldSource, string> = {
  DOSSIER: "من القضية",
  DECISION: "من المقرر القضائي",
  PARTY: "من بيانات الطرف",
  CLIENT: "من بيانات الموكل",
  CABINET: "من إعدادات المكتب",
  LAWYER: "من البيانات المهنية للمحامي",
  TEMPLATE: "من النموذج المعتمد",
  MANUAL: "مُدخل يدوياً لهذه الوثيقة",
};

// --- Validation -------------------------------------------------------------

/**
 * How badly a gap matters.
 *
 * BLOCKING means the law or the practice requires the value and the document
 * cannot be produced without it. WARNING means the request can be filed but a
 * lawyer should look first. INFO is a remark.
 *
 * The classification per field follows the legal requirement, not convenience:
 * a missing address blocks طلب تبليغ because service is performed at an
 * address, while a missing phone number does not, because no text requires one.
 */
export const VALIDATION_SEVERITIES = ["BLOCKING", "WARNING", "INFO"] as const;
export const validationSeveritySchema = z.enum(VALIDATION_SEVERITIES);
export type ValidationSeverity = z.infer<typeof validationSeveritySchema>;

export const VALIDATION_SEVERITY_LABELS_AR: Record<ValidationSeverity, string> = {
  BLOCKING: "مانع",
  WARNING: "تحذير",
  INFO: "معلومة",
};

export interface ValidationIssue {
  severity: ValidationSeverity;
  /** The field key this concerns, or null for a whole-document issue. */
  field: string | null;
  /** Stable machine code, for tests and for the UI to key on. */
  code: string;
  /** The message a lawyer reads, in Arabic. */
  messageAr: string;
  /**
   * The article this requirement comes from, when it comes from one. Filled
   * from the legal knowledge base at request time and omitted when the corpus
   * does not hold the article — never written from memory.
   */
  legalBasis?: LegalBasisReference;
}

/**
 * A citation to a stored article. `lawCode` and `article` identify the row in
 * the legal corpus; `verified` and `sourceUrl` are copied from what the corpus
 * records about it, so the reader can tell a checked transcription from an
 * imported one. `resolved` is false when the corpus does not hold the article,
 * and the UI says so rather than showing a plausible reference.
 */
export interface LegalBasisReference {
  lawCode: string;
  lawNameAr: string;
  article: string;
  resolved: boolean;
  verified?: boolean;
  sourceUrl?: string | null;
  /** The stored text, when the caller asked for it and the corpus has it. */
  excerpt?: string;
}

// --- Templates --------------------------------------------------------------

export const FIELD_REQUIREMENTS = ["REQUIRED", "CONDITIONAL", "OPTIONAL"] as const;
export const fieldRequirementSchema = z.enum(FIELD_REQUIREMENTS);
export type FieldRequirement = z.infer<typeof fieldRequirementSchema>;

/** One field a template reads, and what happens when it is missing. */
export interface TemplateFieldSpec {
  key: string;
  labelAr: string;
  requirement: FieldRequirement;
  /** Severity raised when the field is absent. */
  missingSeverity: ValidationSeverity;
  /** The message shown when it is absent, in Arabic. */
  missingMessageAr: string;
  /** Where the value is normally collected from. */
  source: FieldSource;
  /** Article this field is required by, if any. */
  legalBasis?: { lawCode: string; article: string };
  /** May a lawyer type over the collected value for one document? */
  editable: boolean;
  /** A versioned, controlled initial value such as the registry recipient. */
  defaultValue?: string;
}

/**
 * A template as the UI sees it. The body itself is not exposed: the client
 * never renders the document, the API does, so a browser cannot produce a
 * request whose wording the server did not build.
 */
export interface ProceduralTemplateView {
  code: string;
  version: number;
  category: ProceduralDocumentCategory;
  requestType: ProceduralDocumentRequestType;
  titleAr: string;
  descriptionAr: string;
  /** Court types this template is written for; empty means any. */
  applicableCourtTypes: string[];
  fields: TemplateFieldSpec[];
  legalBasis: LegalBasisReference[];
  effectiveFrom: string;
  effectiveUntil: string | null;
  active: boolean;
  /** Whether this template produces one document per targeted party. */
  perParty: boolean;
  /** Whether the preparation form must select a party in the dossier. */
  requiresTargetParty: boolean;
  /** Whether a decision must be chosen before it can be prepared. */
  requiresDecision: boolean;
}

// --- Requests ---------------------------------------------------------------

/**
 * An override the lawyer typed on the review screen. `applyToRecord` is the
 * second, deliberately separate decision: correcting an address for one request
 * must not silently rewrite the party's file, and updating the party's file is
 * a different permission and a different confirmation.
 */
export const fieldOverrideSchema = z
  .object({
    key: z.string().trim().min(1).max(80),
    value: z.string().trim().max(20_000),
    applyToRecord: z.boolean().default(false),
  })
  .strict();
export type FieldOverride = z.infer<typeof fieldOverrideSchema>;

/**
 * Ask the server what a request would contain, without writing anything.
 *
 * This is what the review screen calls. It returns the collected fields with
 * their provenance and the validation issues, so a lawyer sees what is missing
 * before a document exists rather than after.
 */
export const proceduralDocumentPrepareSchema = z
  .object({
    dossierId: z.string().uuid(),
    templateCode: z.string().trim().min(1).max(80),
    decisionId: z.string().uuid().optional(),
    /**
     * The parties the request is directed at. More than one produces one
     * document per party, each carrying only that party's data.
     */
    targetPartyIds: z.array(z.string().uuid()).max(50).default([]),
    clientId: z.string().uuid().optional(),
    overrides: z.array(fieldOverrideSchema).max(60).default([]),
  })
  .strict();
export type ProceduralDocumentPrepare = z.infer<typeof proceduralDocumentPrepareSchema>;

/**
 * Produce the draft(s). Same input as the preparation call, so what the lawyer
 * reviewed is what gets written.
 */
export const proceduralDocumentGenerateSchema = proceduralDocumentPrepareSchema.extend({
  /**
   * Proceed although warnings are present. Never lets a BLOCKING issue through
   * — those are refused whatever this says.
   */
  acknowledgeWarnings: z.boolean().default(false),
});
export type ProceduralDocumentGenerate = z.infer<typeof proceduralDocumentGenerateSchema>;

export const proceduralDocumentUpdateSchema = z
  .object({
    /** Edited body. Only a DRAFT accepts one. */
    bodyText: z.string().trim().min(1).max(200_000).optional(),
    status: z
      .enum(["READY_TO_FILE", "FILED", "AWAITING_RESULT", "COMPLETED", "CANCELLED"])
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one procedural document field must be updated.",
  });
export type ProceduralDocumentUpdate = z.infer<typeof proceduralDocumentUpdateSchema>;

export const proceduralDocumentListQuerySchema = z
  .object({
    dossierId: z.string().uuid().optional(),
    category: proceduralDocumentCategorySchema.optional(),
    status: proceduralDocumentStatusSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
export type ProceduralDocumentListQuery = z.infer<typeof proceduralDocumentListQuerySchema>;

// --- Views ------------------------------------------------------------------

/** One collected value, with where it came from and whether it is present. */
export interface CollectedField {
  key: string;
  labelAr: string;
  value: string | null;
  source: FieldSource;
  requirement: FieldRequirement;
  editable: boolean;
  /** True when the lawyer typed over the collected value for this document. */
  overridden: boolean;
  /** The value that was collected, when an override replaced it. */
  originalValue?: string | null;
}

/**
 * A disagreement between two records about the same fact — the party file says
 * الرباط and the judgment says سلا. Surfaced, never resolved: the lawyer picks.
 */
export interface FieldConflict {
  key: string;
  labelAr: string;
  values: Array<{ source: FieldSource; sourceLabelAr: string; value: string }>;
  messageAr: string;
}

/** What one prepared request looks like before anything is written. */
export interface ProceduralDocumentPreparation {
  templateCode: string;
  templateVersion: number;
  category: ProceduralDocumentCategory;
  requestType: ProceduralDocumentRequestType;
  titleAr: string;
  /** Parties in the selected dossier that can be addressed by the request. */
  partyOptions: Array<{
    id: string;
    displayName: string;
    roleAr: string;
    isFirmClient: boolean;
  }>;
  /** Recorded decisions available on the dossier for an explicit choice. */
  decisionOptions?: Array<{
    id: string;
    type: string;
    typeAr: string;
    number: string | null;
    decisionDate: string | null;
    sourceDocumentId: string | null;
    sourceDocumentName: string | null;
  }>;
  /** The sole recorded decision is selected automatically; otherwise null. */
  selectedDecisionId?: string | null;
  /** One entry per targeted party, in the order they were requested. */
  perParty: Array<{
    partyId: string;
    partyName: string;
    partyRoleAr: string;
    fields: CollectedField[];
    issues: ValidationIssue[];
    conflicts: FieldConflict[];
    /** The body as it would be rendered, when nothing blocks it. */
    previewBody: string | null;
  }>;
  legalBasis: LegalBasisReference[];
  /** True when no party has a BLOCKING issue. */
  canGenerate: boolean;
}

export interface ProceduralDocumentView {
  id: string;
  dossierId: string;
  category: ProceduralDocumentCategory;
  requestType: ProceduralDocumentRequestType;
  templateCode: string;
  templateVersion: number;
  titleAr: string;
  status: ProceduralDocumentStatus;
  decisionId: string | null;
  targetPartyId: string | null;
  targetPartyName: string | null;
  clientId: string | null;
  bodyText: string;
  documentId: string | null;
  notificationFileId: string | null;
  enforcementFileId: string | null;
  batchId: string | null;
  approvedAt: string | null;
  createdAt: string;
  createdByName: string | null;
  dossier: {
    internalReference: string;
    title: string;
    court: string | null;
  };
  clientName: string | null;
  decisionNumber: string | null;
  decisionDate: string | null;
  fields: CollectedField[];
  legalBasis: LegalBasisReference[];
}
