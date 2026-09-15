import { describe, expect, it } from "vitest";

import type { ProceduralContext } from "./procedural-context.js";
import { findActiveTemplate } from "./procedural-template.registry.js";
import { validateProceduralDocument } from "./procedural-validation.js";

function context(overrides: Partial<ProceduralContext> = {}): ProceduralContext {
  return {
    dossier: {
      id: "dossier-1",
      internalReference: "CAB-1",
      courtReference: "2026/1201/123",
      title: "ملف تجريبي",
      category: "CIVIL",
      court: "المحكمة الابتدائية بالرباط",
      chamber: null,
      city: "الرباط",
    },
    cabinet: {
      name: "مكتب تجريبي",
      addressLine: null,
      barAssociation: null,
      phone: null,
      email: null,
      timezone: "Africa/Casablanca",
    },
    lawyer: {
      displayName: "الأستاذة فاطمة العلوي",
      professionalTitle: null,
      professionalNumber: null,
      professionalAccount: null,
    },
    client: null,
    targetParty: null,
    decision: null,
    previousAttempt: null,
    enforcementFile: null,
    targetPartyCount: 0,
    documentDate: new Date("2026-09-15T00:00:00.000Z"),
    overrides: new Map(),
    ...overrides,
  };
}

describe("copy request validation", () => {
  it("rejects an impossible Moroccan date supplied as an override", () => {
    const template = findActiveTemplate("SERVICE_AND_EXECUTORY_COPY_REQUEST")!;
    const fields = template.fields.map((spec) => ({
      key: spec.key,
      labelAr: spec.labelAr,
      value:
        spec.key === "documentDate"
          ? "31/02/2026"
          : spec.key === "decisionDate"
            ? "10/09/2026"
            : spec.key === "requesterName"
              ? "الأستاذة فاطمة العلوي"
              : spec.key === "court"
                ? "المحكمة الابتدائية بالرباط"
                : spec.key === "dossierInternalReference"
                  ? "CAB-1"
                  : spec.key === "dossierCourtReference"
                    ? "2026/1201/123"
                    : spec.key === "decisionTypeAr"
                      ? "حكم"
                      : spec.key === "decisionNumber"
                        ? "456"
                        : (spec.defaultValue ?? null),
      source: spec.source,
      requirement: spec.requirement,
      editable: spec.editable,
      overridden: false,
    }));
    const issues = validateProceduralDocument({
      template,
      context: context({
        decision: {
          id: "decision-1",
          dossierId: "dossier-1",
          type: "JUDGMENT",
          number: "456",
          decisionDate: new Date("2026-09-10T00:00:00.000Z"),
          issuingCourt: "المحكمة الابتدائية بالرباط",
          courtCaseNumber: "2026/1201/123",
          confirmedOperativeText: null,
          rawOperativeText: null,
          appealStatus: "UNKNOWN",
          hasExecutoryCopy: false,
          executoryCopyIssuedAt: null,
          isProvisionallyEnforceable: false,
          principalAmountMad: null,
          compensationAmountMad: null,
          costsAmountMad: null,
        },
      }),
      fields,
      dossierPartyIds: new Set(),
      firmClientPartyIds: new Set(),
    });

    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "documentDate",
          code: "INVALID_DATE",
          severity: "BLOCKING",
        }),
      ]),
    );
  });

  it("allows a lawyer to complete decision fields manually when no decision row exists", () => {
    const template = findActiveTemplate("SERVICE_AND_EXECUTORY_COPY_REQUEST")!;
    const values: Record<string, string> = {
      requesterName: "الأستاذة فاطمة العلوي",
      documentDate: "15/09/2026",
      court: "المحكمة الابتدائية بالرباط",
      recipientTitle: "رئيس مصلحة كتابة الضبط",
      dossierInternalReference: "CAB-1",
      dossierCourtReference: "2026/1201/123",
      decisionTypeAr: "حكم",
      decisionNumber: "456",
      decisionDate: "10/09/2026",
    };
    const fields = template.fields.map((spec) => ({
      key: spec.key,
      labelAr: spec.labelAr,
      value: values[spec.key] ?? spec.defaultValue ?? null,
      source: values[spec.key] ? ("MANUAL" as const) : spec.source,
      requirement: spec.requirement,
      editable: spec.editable,
      overridden: Boolean(values[spec.key]),
    }));
    const issues = validateProceduralDocument({
      template,
      context: context(),
      fields,
      dossierPartyIds: new Set(),
      firmClientPartyIds: new Set(),
    });

    expect(issues).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "DECISION_REQUIRED" })]),
    );
    expect(issues.some((issue) => issue.severity === "BLOCKING")).toBe(false);
  });
});
