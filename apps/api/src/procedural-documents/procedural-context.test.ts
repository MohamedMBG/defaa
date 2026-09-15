import { describe, expect, it } from "vitest";

import { collectFields, type ProceduralContext } from "./procedural-context.js";
import { findActiveTemplate } from "./procedural-template.registry.js";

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
      addressLine: "12 شارع الحسن الثاني، الرباط",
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

describe("procedural copy-request automatic fields", () => {
  it("prefills applicant facts from the dossier client while keeping them editable", () => {
    const template = findActiveTemplate("SERVICE_AND_EXECUTORY_COPY_REQUEST")!;
    const fields = collectFields(
      template,
      context({
        client: {
          id: "client-1",
          displayName: "محمد بن يوسف",
          type: "PERSON",
          addressLine: "حي الرياض، زنقة 4",
          city: "الرباط",
          legalRepresentative: null,
          nationalId: "AB123456",
          registrationNumber: null,
          roleAr: "المدعي",
        },
      }),
    );

    expect(fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "requesterName",
          value: "محمد بن يوسف",
          source: "CLIENT",
          editable: true,
        }),
        expect.objectContaining({
          key: "requesterAddress",
          value: "حي الرياض، زنقة 4، الرباط",
          source: "CLIENT",
          editable: true,
        }),
        expect.objectContaining({
          key: "requesterProvince",
          value: "الرباط",
          source: "CLIENT",
          editable: true,
        }),
        expect.objectContaining({
          key: "requesterNationalId",
          value: "AB123456",
          source: "CLIENT",
          editable: true,
        }),
      ]),
    );
  });
});
