import {
  DECISION_APPEAL_STATUS_LABELS_AR,
  JUDICIAL_DECISION_TYPE_LABELS_AR,
  SERVICE_RESULT_CODE_LABELS_AR,
  type CollectedField,
  type DecisionAppealStatus,
  type FieldConflict,
  type FieldSource,
  type JudicialDecisionType,
  type ServiceResultCode,
  type TemplateFieldSpec,
} from "@defaa/contracts";

import type { ProceduralTemplate } from "./procedural-template.registry.js";

/**
 * Turning stored records into the values a template reads — and nothing else.
 *
 * This module is pure. It receives what the database holds and produces the
 * collected fields with their provenance; it never queries, never formats a
 * value it was not given, and never substitutes a default for a missing one. A
 * field with no source comes out `null`, which is what makes the validation
 * that follows able to block instead of guess.
 *
 * Keeping it pure is also what makes the scenarios in the task list testable
 * without a database: «a case with no address for the defendant» is an input
 * here, not a fixture.
 */

export interface PartyFacts {
  id: string;
  displayName: string;
  type: "PERSON" | "COMPANY" | "ORGANIZATION" | "ADMINISTRATION" | "OTHER";
  addressLine: string | null;
  city: string | null;
  legalRepresentative: string | null;
  nationalId: string | null;
  registrationNumber: string | null;
  /** Role in THIS dossier, from the case link. */
  roleAr: string;
}

export interface DecisionFacts {
  id: string;
  dossierId: string;
  type: JudicialDecisionType;
  number: string | null;
  decisionDate: Date | null;
  issuingCourt: string | null;
  courtCaseNumber: string | null;
  confirmedOperativeText: string | null;
  rawOperativeText: string | null;
  appealStatus: DecisionAppealStatus;
  hasExecutoryCopy: boolean;
  executoryCopyIssuedAt: Date | null;
  isProvisionallyEnforceable: boolean;
  principalAmountMad: number | null;
  compensationAmountMad: number | null;
  costsAmountMad: number | null;
}

export interface PreviousAttemptFacts {
  attemptNumber: number;
  resultCode: ServiceResultCode | null;
  resultNotes: string | null;
  serviceDate: Date | null;
  /** The address that attempt was made at, as recorded on it. */
  address: string;
}

export interface EnforcementFileFacts {
  enforcementNumber: string | null;
  executionCourt: string | null;
  chosenDomicile: string | null;
  lastAction: string | null;
  lastActionAt: Date | null;
  recoveredAmountMad: number | null;
}

export interface ProceduralContext {
  dossier: {
    id: string;
    internalReference: string;
    courtReference: string | null;
    title: string;
    category?: string;
    court: string | null;
    chamber: string | null;
    city: string | null;
  };
  cabinet: {
    name: string;
    addressLine: string | null;
    barAssociation: string | null;
    phone: string | null;
    email: string | null;
    timezone: string;
  };
  lawyer: {
    displayName: string;
    professionalTitle: string | null;
    professionalNumber: string | null;
    professionalAccount: string | null;
  };
  /** The firm's client this request is made for. */
  client: PartyFacts | null;
  /** The party the request is directed at. */
  targetParty: PartyFacts | null;
  decision: DecisionFacts | null;
  previousAttempt: PreviousAttemptFacts | null;
  enforcementFile: EnforcementFileFacts | null;
  /** Number of parties this run is directed at, for النسخ التنفيذية. */
  targetPartyCount: number;
  /** The date the document carries. Supplied, so rendering is reproducible. */
  documentDate: Date;
  /** Values the lawyer typed over the collected ones, for this document only. */
  overrides: ReadonlyMap<string, string>;
}

// --- Formatting -------------------------------------------------------------

/**
 * `dd/MM/yyyy` in the cabinet's own timezone. Dates are read off decisions and
 * certificates, and a date that shifts a day because the server is in UTC is a
 * wrong date on a filing.
 */
export function formatDate(value: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(value);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")}/${get("month")}/${get("year")}`;
}

/**
 * `25.000,00` — grouped with a dot, two decimals after a comma, the convention
 * a Moroccan filing is written in. Never rounded to fewer decimals and never
 * abbreviated: the figure on the page is the figure in the decision.
 */
export function formatAmount(value: number): string {
  const fixed = Math.abs(value).toFixed(2);
  const [whole, fraction] = fixed.split(".");
  const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/gu, ".");
  return `${value < 0 ? "-" : ""}${grouped},${fraction}`;
}

/** Party type in Arabic, for «شخص ذاتي / شخص اعتباري». */
export function partyTypeAr(type: PartyFacts["type"]): string {
  return type === "PERSON" ? "شخص ذاتي" : "شخص اعتباري";
}

function isLegalPerson(party: PartyFacts): boolean {
  return party.type !== "PERSON";
}

function addressOf(party: PartyFacts | null): string | null {
  if (!party) return null;
  const parts = [party.addressLine, party.city].filter(
    (part): part is string => typeof part === "string" && part.trim().length > 0,
  );
  return parts.length > 0 ? parts.join("، ") : null;
}

/**
 * The money a decision awards, as its own recorded parts. Absent parts are
 * omitted rather than shown as zero, and the total is the sum of what IS
 * recorded — no interest, no estimate, and no total at all when nothing is.
 */
export function amountBreakdown(decision: DecisionFacts): {
  linesAr: string | null;
  totalAr: string | null;
} {
  const entries: Array<[string, number]> = [];
  if (decision.principalAmountMad !== null)
    entries.push(["أصل الدين", decision.principalAmountMad]);
  if (decision.compensationAmountMad !== null)
    entries.push(["التعويض", decision.compensationAmountMad]);
  if (decision.costsAmountMad !== null) entries.push(["المصاريف", decision.costsAmountMad]);
  if (entries.length === 0) return { linesAr: null, totalAr: null };
  const total = entries.reduce((sum, [, amount]) => sum + amount, 0);
  return {
    linesAr: entries.map(([label, amount]) => `${label}: ${formatAmount(amount)} درهم`).join("\n"),
    totalAr: `${formatAmount(total)} درهم`,
  };
}

/**
 * How the decision stands for enforcement purposes, in the words of what was
 * actually recorded. Returns null when nothing was — «غير مسجلة» is a claim
 * about the record and belongs in a validation message, not in the document.
 */
function finalityAr(decision: DecisionFacts): string | null {
  const parts: string[] = [];
  if (decision.appealStatus !== "UNKNOWN") {
    parts.push(DECISION_APPEAL_STATUS_LABELS_AR[decision.appealStatus]);
  }
  if (decision.isProvisionallyEnforceable) parts.push("مشمول بالنفاذ المعجل");
  return parts.length > 0 ? parts.join("، ") : null;
}

function executoryCopyAr(decision: DecisionFacts, timezone: string): string | null {
  if (!decision.hasExecutoryCopy) return null;
  return decision.executoryCopyIssuedAt
    ? `متوفرة، سُلمت بتاريخ ${formatDate(decision.executoryCopyIssuedAt, timezone)}`
    : "متوفرة";
}

// --- Collection -------------------------------------------------------------

/**
 * Every value a template can read, keyed the way the template keys it. Values
 * come only from the context; a key the context has no answer for is absent
 * from the map, and stays absent.
 */
function collectValues(context: ProceduralContext): Map<string, string> {
  const { dossier, cabinet, lawyer, client, targetParty, decision } = context;
  const timezone = cabinet.timezone;
  const values = new Map<string, string>();

  const put = (key: string, value: string | null | undefined) => {
    if (typeof value === "string" && value.trim().length > 0) values.set(key, value.trim());
  };

  put("lawyerName", lawyer.displayName);
  put("lawyerTitle", lawyer.professionalTitle);
  put("lawyerProfessionalNumber", lawyer.professionalNumber);
  put("lawyerProfessionalAccount", lawyer.professionalAccount);
  put("barAssociation", cabinet.barAssociation);
  put("officeAddress", cabinet.addressLine);
  put("officePhone", cabinet.phone);
  put("officeEmail", cabinet.email);
  put("officeCity", dossier.city);
  put("documentCity", dossier.city);

  put("dossierInternalReference", dossier.internalReference);
  put("dossierCourtReference", dossier.courtReference);
  put("caseTypeAr", dossierCategoryLabel(dossier.category));
  put("court", dossier.court);
  put("chamber", dossier.chamber);

  if (decision) {
    put("decisionTypeAr", JUDICIAL_DECISION_TYPE_LABELS_AR[decision.type]);
    put("decisionNumber", decision.number);
    put("decisionDate", decision.decisionDate ? formatDate(decision.decisionDate, timezone) : null);
    put("decisionIssuingCourt", decision.issuingCourt);
    put("decisionCourtCaseNumber", decision.courtCaseNumber);
    // Only the CONFIRMED operative part reaches a document. Extracted text is
    // held on the decision for review and is never printed unreviewed.
    put("operativeText", decision.confirmedOperativeText);
    put("executoryCopyStateAr", executoryCopyAr(decision, timezone));
    put("decisionFinalityAr", finalityAr(decision));
    const amounts = amountBreakdown(decision);
    put("amountBreakdownAr", amounts.linesAr);
    put("totalAmountAr", amounts.totalAr);
  }

  if (client) {
    put("clientName", client.displayName);
    put("clientRoleAr", client.roleAr);
    put("clientAddress", addressOf(client));
    put("clientAddressForExecution", addressOf(client));
    // The registry request is made for the dossier's own client in the normal
    // case. Start the applicant block with those stored facts so the lawyer
    // reviews instead of retyping them; every one remains editable as a
    // document-only override.
    put("requesterName", client.displayName);
    put("requesterAddress", addressOf(client));
    put("requesterProvince", client.city);
    put("requesterNationalId", client.nationalId);
    if (isLegalPerson(client)) put("clientLegalRepresentative", client.legalRepresentative);
  }

  if (targetParty) {
    put("targetPartyName", targetParty.displayName);
    put("targetPartyRoleAr", targetParty.roleAr);
    put("targetPartyAddress", targetParty.addressLine);
    put("targetPartyCity", targetParty.city);
    if (isLegalPerson(targetParty)) {
      put("targetPartyLegalRepresentative", targetParty.legalRepresentative);
    }
  }

  if (context.previousAttempt) {
    const attempt = context.previousAttempt;
    put(
      "previousAttemptResultAr",
      attempt.resultCode ? SERVICE_RESULT_CODE_LABELS_AR[attempt.resultCode] : null,
    );
    put(
      "previousAttemptDate",
      attempt.serviceDate ? formatDate(attempt.serviceDate, timezone) : null,
    );
    put("previousAttemptNumber", String(attempt.attemptNumber));
  }

  if (context.enforcementFile) {
    const file = context.enforcementFile;
    put("enforcementFileNumber", file.enforcementNumber);
    put("executionCourt", file.executionCourt);
    put("chosenDomicile", file.chosenDomicile);
    put(
      "lastActionAr",
      file.lastAction && file.lastActionAt
        ? `${file.lastAction} (${formatDate(file.lastActionAt, timezone)})`
        : file.lastAction,
    );
    put(
      "recoveredAmountAr",
      file.recoveredAmountMad !== null ? `${formatAmount(file.recoveredAmountMad)} درهم` : null,
    );
  }

  put("enforcementTargetCount", String(context.targetPartyCount));
  put("documentDate", formatDate(context.documentDate, timezone));

  return values;
}

/** One collected field, with its provenance and whether it was typed over. */
export function collectFields(
  template: ProceduralTemplate,
  context: ProceduralContext,
): CollectedField[] {
  const collected = collectValues(context);
  return template.fields.map((spec) => toCollectedField(spec, collected, context.overrides));
}

function toCollectedField(
  spec: TemplateFieldSpec,
  collected: ReadonlyMap<string, string>,
  overrides: ReadonlyMap<string, string>,
): CollectedField {
  const hasCollectedValue = collected.has(spec.key);
  const original = hasCollectedValue ? collected.get(spec.key)! : (spec.defaultValue ?? null);
  const override = spec.editable ? overrides.get(spec.key) : undefined;
  const overridden = typeof override === "string";
  return {
    key: spec.key,
    labelAr: spec.labelAr,
    value: overridden ? override.trim() : original,
    // A value the lawyer typed is labelled as typed, whatever it replaced.
    source: overridden
      ? ("MANUAL" as FieldSource)
      : !hasCollectedValue && spec.defaultValue !== undefined
        ? ("TEMPLATE" as FieldSource)
        : spec.source,
    requirement: spec.requirement,
    editable: spec.editable,
    overridden,
    ...(overridden ? { originalValue: original } : {}),
  };
}

function dossierCategoryLabel(category: string | undefined): string | null {
  if (!category) return null;
  const labels: Record<string, string> = {
    CIVIL: "مدني",
    COMMERCIAL: "تجاري",
    CRIMINAL: "جنائي",
    FAMILY: "أسري",
    ADMINISTRATIVE: "إداري",
    LABOR: "اجتماعي",
    REAL_ESTATE: "عقاري",
    PRESIDENT_URGENT: "قضاء استعجالي",
    PRESIDENT_PAYMENT_ORDER: "أمر بالأداء",
    PRESIDENT_REQUEST_ORDER: "أمر مبني على طلب",
    PRESIDENT_PRECAUTIONARY_ATTACHMENT: "حجز تحفظي",
    PRESIDENT_THIRD_PARTY_ATTACHMENT: "حجز لدى الغير",
    PRESIDENT_PRELIMINARY_REGISTRATION: "تقييد احتياطي",
    PRESIDENT_REAL_ESTATE_WARNING: "إنذار عقاري",
    PRESIDENT_RENT_WARNING: "إنذار بالكراء",
    PRESIDENT_REFERRAL: "إحالة",
    PRESIDENT_COUNSEL_CHAMBER: "غرفة المشورة",
    PRESIDENT_OTHER: "قضاء الرئيس — أخرى",
    OTHER: "أخرى",
  };
  return labels[category] ?? null;
}

/** The values a template's `render` reads, keyed and resolved. */
export function toTemplateValues(fields: readonly CollectedField[]): Record<string, string | null> {
  return Object.fromEntries(fields.map((field) => [field.key, field.value]));
}

// --- Conflicts --------------------------------------------------------------

/**
 * Disagreements between two records the firm actually holds.
 *
 * Nothing here is resolved: both values are shown with where each came from,
 * and the lawyer chooses. Inventing a winner is how a request ends up served at
 * the wrong address with the file showing it was served correctly.
 */
export function detectConflicts(context: ProceduralContext): FieldConflict[] {
  const conflicts: FieldConflict[] = [];

  const partyAddress = context.targetParty?.addressLine?.trim();
  const attemptAddress = context.previousAttempt?.address.trim();
  if (partyAddress && attemptAddress && partyAddress !== attemptAddress) {
    conflicts.push({
      key: "targetPartyAddress",
      labelAr: "عنوان الطرف",
      values: [
        { source: "PARTY", sourceLabelAr: "العنوان المسجل بملف الطرف", value: partyAddress },
        {
          source: "MANUAL",
          sourceLabelAr: "العنوان المستعمل في محاولة التبليغ السابقة",
          value: attemptAddress,
        },
      ],
      messageAr:
        "تم اكتشاف اختلاف في عنوان الطرف بين ما هو مسجل بملفه وما استُعمل في محاولة التبليغ السابقة. يرجى تحديد العنوان الذي سيُستعمل في هذا الطلب.",
    });
  }

  const dossierCourt = context.dossier.court?.trim();
  const issuingCourt = context.decision?.issuingCourt?.trim();
  if (dossierCourt && issuingCourt && dossierCourt !== issuingCourt) {
    conflicts.push({
      key: "court",
      labelAr: "المحكمة",
      values: [
        { source: "DOSSIER", sourceLabelAr: "المحكمة المسجلة بالقضية", value: dossierCourt },
        { source: "DECISION", sourceLabelAr: "المحكمة المصدرة للمقرر", value: issuingCourt },
      ],
      messageAr:
        "المحكمة المسجلة بالقضية تختلف عن المحكمة المصدرة للمقرر. يرجى التأكد من الجهة التي يوجه إليها الطلب.",
    });
  }

  return conflicts;
}
