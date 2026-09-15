import type { CollectedField, ValidationIssue } from "@defaa/contracts";

import type { ProceduralContext } from "./procedural-context.js";
import type { ProceduralTemplate } from "./procedural-template.registry.js";

/**
 * What stops a procedural request from being produced.
 *
 * Pure, and deliberately blunt: a BLOCKING issue means the document is not
 * generated at all. The alternative — generating it with a gap silently filled,
 * or with the sentence quietly dropped — is the failure this whole feature
 * exists to make impossible, because the resulting paper looks complete.
 *
 * The severity of a missing field is declared on the template, next to the
 * article that requires it, rather than decided here. This module applies those
 * declarations and adds the checks that span more than one field.
 */

const BLOCKING_CODES = {
  MISSING_FIELD: "MISSING_FIELD",
  DECISION_REQUIRED: "DECISION_REQUIRED",
  DECISION_WRONG_TYPE: "DECISION_WRONG_TYPE",
  DECISION_FOREIGN_DOSSIER: "DECISION_FOREIGN_DOSSIER",
  TARGET_PARTY_REQUIRED: "TARGET_PARTY_REQUIRED",
  PARTY_NOT_IN_DOSSIER: "PARTY_NOT_IN_DOSSIER",
  PARTY_IS_CLIENT: "PARTY_IS_CLIENT",
  NO_EXECUTORY_COPY: "NO_EXECUTORY_COPY",
  NO_FAILED_ATTEMPT: "NO_FAILED_ATTEMPT",
  INVALID_DATE: "INVALID_DATE",
} as const;

export interface ValidationInput {
  template: ProceduralTemplate;
  context: ProceduralContext;
  fields: readonly CollectedField[];
  /** Party ids linked to this dossier, for the guardrail checks. */
  dossierPartyIds: ReadonlySet<string>;
  /** Party ids the dossier marks as the firm's own client. */
  firmClientPartyIds: ReadonlySet<string>;
}

export function validateProceduralDocument(input: ValidationInput): ValidationIssue[] {
  const { template, context, fields } = input;
  const issues: ValidationIssue[] = [];
  const byKey = new Map(fields.map((field) => [field.key, field]));

  // --- Guardrails: the request must be ABOUT this dossier ------------------
  //
  // These run first and are absolute. A request built from another file's
  // judgment, or aimed at a party who is not in this matter, is not a document
  // with a gap in it — it is the wrong document.

  const manualDecisionFieldsComplete =
    template.pdfLayout === "REGISTRY_COPY_REQUEST" &&
    ["decisionTypeAr", "decisionNumber", "decisionDate"].every((key) => {
      const field = fields.find((candidate) => candidate.key === key);
      return Boolean(field?.value?.trim());
    });
  if (template.requiresDecision && !context.decision && !manualDecisionFieldsComplete) {
    issues.push({
      severity: "BLOCKING",
      field: "decisionId",
      code: BLOCKING_CODES.DECISION_REQUIRED,
      messageAr: "لم يتم اختيار المقرر القضائي موضوع الطلب.",
    });
  }

  if (context.decision && context.decision.dossierId !== context.dossier.id) {
    issues.push({
      severity: "BLOCKING",
      field: "decisionId",
      code: BLOCKING_CODES.DECISION_FOREIGN_DOSSIER,
      messageAr: "المقرر المختار لا ينتمي إلى هذا الملف.",
    });
  }

  if (
    context.decision &&
    template.decisionTypes &&
    !template.decisionTypes.includes(context.decision.type)
  ) {
    issues.push({
      severity: "BLOCKING",
      field: "decisionId",
      code: BLOCKING_CODES.DECISION_WRONG_TYPE,
      messageAr: "نوع المقرر المختار لا يناسب نوع الوثيقة المطلوبة.",
    });
  }

  if (template.requiresTargetParty !== false && !context.targetParty) {
    issues.push({
      severity: "BLOCKING",
      field: "targetPartyId",
      code: BLOCKING_CODES.TARGET_PARTY_REQUIRED,
      messageAr: "لم يتم تحديد الطرف المعني بالإجراء في هذا الملف.",
    });
  }

  if (context.targetParty) {
    if (!input.dossierPartyIds.has(context.targetParty.id)) {
      issues.push({
        severity: "BLOCKING",
        field: "targetPartyId",
        code: BLOCKING_CODES.PARTY_NOT_IN_DOSSIER,
        messageAr: "الطرف المختار غير مسجل ضمن أطراف هذه القضية.",
      });
    } else if (input.firmClientPartyIds.has(context.targetParty.id)) {
      // Directing a service or enforcement request at the firm's own client is
      // the mix-up that produces a filing against the person it was meant to
      // protect, so it is refused rather than warned about.
      issues.push({
        severity: "BLOCKING",
        field: "targetPartyId",
        code: BLOCKING_CODES.PARTY_IS_CLIENT,
        messageAr: "الطرف المختار هو موكل المكتب في هذه القضية. لا يمكن توجيه الإجراء ضده.",
      });
    }
  }

  // --- Declared field requirements ----------------------------------------

  for (const spec of template.fields) {
    const field = byKey.get(spec.key);
    const missing = !field || field.value === null || field.value.trim().length === 0;
    if (!missing) continue;
    if (spec.requirement === "OPTIONAL" && spec.missingSeverity === "INFO") {
      issues.push({
        severity: "INFO",
        field: spec.key,
        code: BLOCKING_CODES.MISSING_FIELD,
        messageAr: spec.missingMessageAr,
        ...(spec.legalBasis ? { legalBasis: unresolvedBasis(spec.legalBasis) } : {}),
      });
      continue;
    }
    issues.push({
      severity: spec.missingSeverity,
      field: spec.key,
      code: BLOCKING_CODES.MISSING_FIELD,
      messageAr: spec.missingMessageAr,
      ...(spec.legalBasis ? { legalBasis: unresolvedBasis(spec.legalBasis) } : {}),
    });
  }

  // Dates are entered in the Moroccan-facing dd/MM/yyyy form. A syntactically
  // plausible but impossible date (31/02) would otherwise be frozen into the
  // document and is more dangerous than a missing value.
  for (const key of ["documentDate", "decisionDate"] as const) {
    const value = byKey.get(key)?.value?.trim();
    if (!value || isValidMoroccanDate(value)) continue;
    issues.push({
      severity: "BLOCKING",
      field: key,
      code: BLOCKING_CODES.INVALID_DATE,
      messageAr:
        key === "documentDate"
          ? "يرجى إدخال تاريخ الطلب بصيغة يوم/شهر/سنة صحيحة."
          : "يرجى إدخال تاريخ صدور المقرر بصيغة يوم/شهر/سنة صحيحة.",
    });
  }

  // --- Cross-field rules ---------------------------------------------------

  if (template.category === "ENFORCEMENT" && context.decision) {
    if (!context.decision.hasExecutoryCopy) {
      // Already reported as a missing field; this states WHY it blocks, which
      // is the sentence the lawyer needs in order to act on it.
      issues.push({
        severity: "BLOCKING",
        field: "executoryCopyStateAr",
        code: BLOCKING_CODES.NO_EXECUTORY_COPY,
        messageAr:
          "لا توجد نسخة تنفيذية مسجلة لهذا المقرر. يمكن طلب تسليم النسخة التنفيذية أولا ثم إعداد طلب التنفيذ.",
        legalBasis: unresolvedBasis({ lawCode: "CPC", article: "450" }),
      });
    }
    if (
      context.decision.appealStatus === "UNKNOWN" &&
      !context.decision.isProvisionallyEnforceable
    ) {
      issues.push({
        severity: "WARNING",
        field: "decisionFinalityAr",
        code: "DECISION_FINALITY_UNRECORDED",
        messageAr:
          "لم تُسجل وضعية المقرر من حيث الطعن ولا شموله بالنفاذ المعجل. يرجى التحقق من قابليته للتنفيذ قبل تقديم الطلب.",
        legalBasis: unresolvedBasis({ lawCode: "CPC", article: "449" }),
      });
    }
    if (
      context.decision.confirmedOperativeText === null &&
      context.decision.rawOperativeText !== null
    ) {
      issues.push({
        severity: "WARNING",
        field: "operativeText",
        code: "OPERATIVE_TEXT_UNCONFIRMED",
        messageAr:
          "توجد صيغة مستخرجة آليا لمنطوق المقرر لم تُعتمد بعد. لن تُدرج في الوثيقة قبل مراجعتها واعتمادها.",
      });
    }
  }

  if (template.code === "SERVICE_REATTEMPT_REQUEST") {
    const attempt = context.previousAttempt;
    const failed =
      attempt !== null && attempt.resultCode !== null && attempt.resultCode !== "SERVED";
    if (!failed) {
      issues.push({
        severity: "BLOCKING",
        field: "previousAttemptResultAr",
        code: BLOCKING_CODES.NO_FAILED_ATTEMPT,
        messageAr:
          "لا توجد محاولة تبليغ سابقة متعذرة مسجلة لهذا الطرف بخصوص هذا المقرر. لا يمكن إعداد طلب إعادة التبليغ دون نتيجة مسجلة.",
      });
    }
  }

  return dedupe(issues);
}

function isValidMoroccanDate(value: string): boolean {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/u.exec(value);
  if (!match) return false;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= lastDay;
}

/** True when nothing prevents the document from being produced. */
export function canGenerate(issues: readonly ValidationIssue[]): boolean {
  return !issues.some((issue) => issue.severity === "BLOCKING");
}

/**
 * A citation as the validator can state it: identified, but not yet looked up.
 * `LegalBasisResolver` replaces these with what the corpus actually holds, and
 * leaves `resolved: false` where it holds nothing — so a message never asserts
 * the content of an article this system cannot produce.
 */
function unresolvedBasis(basis: { lawCode: string; article: string }) {
  return {
    lawCode: basis.lawCode,
    lawNameAr: basis.lawCode,
    article: basis.article,
    resolved: false,
  };
}

/**
 * One issue per (field, code). A field that is both missing and the subject of
 * a cross-field rule is reported twice on purpose — the codes differ — but the
 * same rule firing twice is noise.
 */
function dedupe(issues: readonly ValidationIssue[]): ValidationIssue[] {
  const seen = new Set<string>();
  const result: ValidationIssue[] = [];
  const order = { BLOCKING: 0, WARNING: 1, INFO: 2 } as const;
  for (const issue of [...issues].sort((a, b) => order[a.severity] - order[b.severity])) {
    const key = `${issue.field ?? ""}::${issue.code}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(issue);
  }
  return result;
}
