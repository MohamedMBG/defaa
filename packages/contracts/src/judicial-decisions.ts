import { z } from "zod";

/**
 * المقرر القضائي — the vocabulary of a recorded judicial decision.
 *
 * A dossier holds several: a first-instance حكم, an appeal قرار, a cassation
 * قرار, an استعجالي أمر. Every procedural request names exactly one of them, so
 * a decision is a row of its own rather than an attribute of the dossier or a
 * property read off the newest uploaded document.
 *
 * Nothing in this module is ever produced by a language model. Every field is
 * either typed by a lawyer or extracted from a decision's own PDF and then
 * confirmed by one — and an absent field stays absent.
 */

export const JUDICIAL_DECISION_TYPES = [
  "JUDGMENT",
  "APPEAL_RULING",
  "CASSATION_RULING",
  "ORDER",
  "SETTLEMENT_RECORD",
  "OTHER",
] as const;
export const judicialDecisionTypeSchema = z.enum(JUDICIAL_DECISION_TYPES);
export type JudicialDecisionType = z.infer<typeof judicialDecisionTypeSchema>;

/** Arabic labels, in the words a Moroccan practice uses for each. */
export const JUDICIAL_DECISION_TYPE_LABELS_AR: Record<JudicialDecisionType, string> = {
  JUDGMENT: "حكم",
  APPEAL_RULING: "قرار استئنافي",
  CASSATION_RULING: "قرار عن محكمة النقض",
  ORDER: "أمر",
  SETTLEMENT_RECORD: "محضر صلح",
  OTHER: "مقرر آخر",
};

export const DECISION_APPEAL_STATUSES = [
  "UNKNOWN",
  "NOT_APPEALED",
  "OPPOSITION_PENDING",
  "APPEAL_PENDING",
  "CASSATION_PENDING",
  "FINAL",
] as const;
export const decisionAppealStatusSchema = z.enum(DECISION_APPEAL_STATUSES);
export type DecisionAppealStatus = z.infer<typeof decisionAppealStatusSchema>;

export const DECISION_APPEAL_STATUS_LABELS_AR: Record<DecisionAppealStatus, string> = {
  UNKNOWN: "غير مسجلة",
  NOT_APPEALED: "لم يقع الطعن فيه",
  OPPOSITION_PENDING: "التعرض جارٍ",
  APPEAL_PENDING: "الاستئناف جارٍ",
  CASSATION_PENDING: "النقض جارٍ",
  FINAL: "نهائي",
};

export const OPERATIVE_TEXT_SOURCES = ["MANUAL", "EXTRACTED"] as const;
export const operativeTextSourceSchema = z.enum(OPERATIVE_TEXT_SOURCES);
export type OperativeTextSource = z.infer<typeof operativeTextSourceSchema>;

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().min(1).max(max).optional();

/**
 * A monetary amount in MAD, as recorded from the decision. Two decimals, never
 * negative, and never computed: if the decision awards 25 000,00 درهم then
 * 25000.00 is what is stored and what is printed.
 */
const amountMad = z
  .number()
  .nonnegative()
  .max(1_000_000_000_000)
  .refine((value) => Number.isFinite(value) && Math.round(value * 100) === value * 100, {
    message: "Amounts are recorded to two decimals.",
  });

export const judicialDecisionCreateSchema = z
  .object({
    dossierId: z.string().uuid(),
    type: judicialDecisionTypeSchema,
    number: optionalText(100),
    decisionDate: z.coerce.date().optional(),
    issuingCourt: optionalText(300),
    courtCaseNumber: optionalText(100),
    /**
     * منطوق الحكم as typed by a lawyer. Recording it here marks it confirmed:
     * a person wrote it. Text pulled out of a PDF arrives through
     * `rawOperativeText` instead and has to be confirmed separately.
     */
    confirmedOperativeText: z.string().trim().min(1).max(50_000).optional(),
    rawOperativeText: z.string().trim().min(1).max(50_000).optional(),
    operativeTextSource: operativeTextSourceSchema.optional(),
    operativeTextConfidence: z.number().min(0).max(1).optional(),
    operativeTextPage: z.number().int().min(1).max(10_000).optional(),
    appealStatus: decisionAppealStatusSchema.default("UNKNOWN"),
    hasExecutoryCopy: z.boolean().default(false),
    executoryCopyIssuedAt: z.coerce.date().optional(),
    isProvisionallyEnforceable: z.boolean().default(false),
    principalAmountMad: amountMad.optional(),
    compensationAmountMad: amountMad.optional(),
    costsAmountMad: amountMad.optional(),
    sourceDocumentId: z.string().uuid().optional(),
    notes: z.string().trim().max(10_000).optional(),
  })
  .strict()
  .refine((value) => !value.executoryCopyIssuedAt || value.hasExecutoryCopy, {
    path: ["executoryCopyIssuedAt"],
    message: "An issue date for النسخة التنفيذية requires that the copy is held.",
  });
export type JudicialDecisionCreate = z.infer<typeof judicialDecisionCreateSchema>;

export const judicialDecisionUpdateSchema = z
  .object({
    type: judicialDecisionTypeSchema.optional(),
    number: text(100).nullable().optional(),
    decisionDate: z.coerce.date().nullable().optional(),
    issuingCourt: text(300).nullable().optional(),
    courtCaseNumber: text(100).nullable().optional(),
    appealStatus: decisionAppealStatusSchema.optional(),
    hasExecutoryCopy: z.boolean().optional(),
    executoryCopyIssuedAt: z.coerce.date().nullable().optional(),
    isProvisionallyEnforceable: z.boolean().optional(),
    principalAmountMad: amountMad.nullable().optional(),
    compensationAmountMad: amountMad.nullable().optional(),
    costsAmountMad: amountMad.nullable().optional(),
    sourceDocumentId: z.string().uuid().nullable().optional(),
    notes: z.string().trim().max(10_000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one decision field must be updated.",
  });
export type JudicialDecisionUpdate = z.infer<typeof judicialDecisionUpdateSchema>;

/**
 * Confirming منطوق الحكم. The lawyer is shown whatever extraction produced and
 * submits the text they accept — which may be the extracted text unchanged, or
 * a correction of it. The extracted text is kept either way, so what the
 * extractor saw and what the lawyer accepted stay separately answerable.
 */
export const operativeTextConfirmSchema = z
  .object({
    confirmedOperativeText: z.string().trim().min(1).max(50_000),
  })
  .strict();
export type OperativeTextConfirm = z.infer<typeof operativeTextConfirmSchema>;

export const judicialDecisionListQuerySchema = z
  .object({
    dossierId: z.string().uuid(),
    type: judicialDecisionTypeSchema.optional(),
  })
  .strict();
export type JudicialDecisionListQuery = z.infer<typeof judicialDecisionListQuerySchema>;

/**
 * What a decision looks like to a caller, including the service history read
 * from real `NotificationFile` rows. `serviceHistory` is derived, never stored
 * on the decision: «هل سبق تبليغ هذا الحكم؟» is answered by the procedures that
 * actually recorded a result, so it cannot drift from them.
 */
export interface JudicialDecisionView {
  id: string;
  dossierId: string;
  type: JudicialDecisionType;
  number: string | null;
  decisionDate: string | null;
  issuingCourt: string | null;
  courtCaseNumber: string | null;
  rawOperativeText: string | null;
  confirmedOperativeText: string | null;
  operativeTextSource: OperativeTextSource | null;
  operativeTextConfidence: number | null;
  operativeTextPage: number | null;
  operativeConfirmedAt: string | null;
  appealStatus: DecisionAppealStatus;
  hasExecutoryCopy: boolean;
  executoryCopyIssuedAt: string | null;
  isProvisionallyEnforceable: boolean;
  principalAmountMad: string | null;
  compensationAmountMad: string | null;
  costsAmountMad: string | null;
  /** Sum of the recorded parts. Null when no part is recorded — never zero. */
  totalAmountMad: string | null;
  sourceDocumentId: string | null;
  notes: string | null;
  /** One entry per recorded service procedure against this decision. */
  serviceHistory: Array<{
    notificationFileId: string;
    partyId: string;
    partyName: string;
    status: string;
    attemptNumber: number;
    serviceDate: string | null;
    resultCode: string | null;
    returnedDocumentId: string | null;
  }>;
}
