import { describe, expect, it } from "vitest";

import {
  HEARING_PAGE_SIZE_DEFAULT,
  HEARING_PAGE_SIZE_MAX,
  hearingCreateSchema,
  hearingListQuerySchema,
  hearingPurposeSchema,
  hearingResultSchema,
  hearingStatusSchema,
  hearingUpdateSchema,
} from "./hearings.js";

// الجلسة contracts: what the API accepts before a hearing ever reaches the
// database. Every case here is a request a client can actually send.

const minimal = { scheduledAt: "2026-09-15T09:00:00.000Z" };

describe("hearingCreateSchema", () => {
  it("accepts a minimal hearing and applies the documented defaults", () => {
    const parsed = hearingCreateSchema.parse(minimal);

    expect(parsed.scheduledAt).toBeInstanceOf(Date);
    expect(parsed.purpose).toBe("OTHER");
  });

  it("accepts a fully specified hearing", () => {
    const parsed = hearingCreateSchema.parse({
      ...minimal,
      purpose: "PLEADING",
      court: "المحكمة الابتدائية بالرباط",
      chamber: "الغرفة المدنية",
      courtroom: "القاعة الثالثة",
      judgePanel: "الرئيس ومستشاران",
      notes: "إحضار أصول الوثائق",
    });

    expect(parsed.purpose).toBe("PLEADING");
    expect(parsed.courtroom).toBe("القاعة الثالثة");
  });

  it("requires the sitting date", () => {
    expect(hearingCreateSchema.safeParse({}).success).toBe(false);
    expect(hearingCreateSchema.safeParse({ scheduledAt: "not-a-date" }).success).toBe(false);
  });

  it("cannot create a hearing that has already happened", () => {
    // Status and result are the record-result endpoint's to write. A create that
    // set HELD would produce a settled hearing with no recorded outcome, which
    // the database CHECK constraint refuses anyway.
    for (const field of ["status", "result", "resultRecordedAt", "nextHearingId"]) {
      expect(hearingCreateSchema.safeParse({ ...minimal, [field]: "x" }).success).toBe(false);
    }
  });

  it("rejects tenant, routing, and audit fields instead of silently dropping them", () => {
    const result = hearingCreateSchema.safeParse({
      ...minimal,
      cabinetId: "11111111-1111-4111-8111-111111111111",
      dossierId: "22222222-2222-4222-8222-222222222222",
      version: 9,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const rejected = result.error.issues.flatMap((issue) =>
        issue.code === "unrecognized_keys" ? issue.keys : [],
      );
      expect(rejected).toEqual(expect.arrayContaining(["cabinetId", "dossierId", "version"]));
    }
  });

  it("allows a free-text purpose only with purpose OTHER", () => {
    expect(
      hearingCreateSchema.safeParse({ ...minimal, purposeLabel: "جلسة تحقيق تكميلي" }).success,
    ).toBe(true);

    const named = hearingCreateSchema.safeParse({
      ...minimal,
      purpose: "JUDGMENT",
      purposeLabel: "جلسة تحقيق تكميلي",
    });
    expect(named.success).toBe(false);
    if (!named.success) {
      expect(named.error.issues[0]?.path).toEqual(["purposeLabel"]);
    }
  });
});

describe("hearingUpdateSchema", () => {
  it("accepts a single-field correction", () => {
    expect(hearingUpdateSchema.parse({ chamber: "الغرفة التجارية" })).toEqual({
      chamber: "الغرفة التجارية",
    });
  });

  it("rejects an empty update", () => {
    expect(hearingUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("cannot settle a hearing or write its outcome", () => {
    // Every one of these belongs to POST /hearings/:id/result, which requires
    // hearing.record_result rather than hearing.manage.
    for (const body of [
      { status: "HELD" },
      { status: "CANCELLED" },
      { result: "أجلت القضية" },
      { resultRecordedAt: "2026-09-15T12:00:00.000Z" },
      { nextHearingId: "33333333-3333-4333-8333-333333333333" },
      { cancelledAt: "2026-09-15T12:00:00.000Z" },
      { cancelReason: "سحب المقال" },
    ]) {
      expect(hearingUpdateSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it("cannot move a hearing to another cabinet or another file", () => {
    for (const field of ["cabinetId", "dossierId", "version", "createdBy"]) {
      expect(hearingUpdateSchema.safeParse({ [field]: "x" }).success).toBe(false);
    }
  });

  it("still refuses a free-text purpose beside a named one", () => {
    expect(
      hearingUpdateSchema.safeParse({ purpose: "EVIDENCE", purposeLabel: "خبرة إضافية" }).success,
    ).toBe(false);
    expect(hearingUpdateSchema.safeParse({ purposeLabel: "خبرة إضافية" }).success).toBe(true);
  });
});

describe("hearingResultSchema", () => {
  it("records an ordinary postponement with the follow-up date", () => {
    const parsed = hearingResultSchema.parse({
      status: "POSTPONED",
      result: "أجلت القضية بطلب من دفاع المدعى عليه",
      nextHearingAt: "2026-10-06T09:00:00.000Z",
      nextActionText: "إعداد المذكرة الجوابية",
      nextActionAt: "2026-09-29T00:00:00.000Z",
    });

    expect(parsed.status).toBe("POSTPONED");
    expect(parsed.nextHearingAt).toBeInstanceOf(Date);
  });

  it("refuses to settle a hearing without saying what happened", () => {
    expect(hearingResultSchema.safeParse({ status: "HELD" }).success).toBe(false);
    expect(hearingResultSchema.safeParse({ status: "HELD", result: "  " }).success).toBe(false);
  });

  it("cannot put a hearing back to SCHEDULED", () => {
    expect(hearingResultSchema.safeParse({ status: "SCHEDULED", result: "x" }).success).toBe(false);
  });

  it("requires a reason to cancel, and only then", () => {
    const noReason = hearingResultSchema.safeParse({
      status: "CANCELLED",
      result: "ألغيت الجلسة",
    });
    expect(noReason.success).toBe(false);
    if (!noReason.success) {
      expect(noReason.error.issues[0]?.path).toEqual(["cancelReason"]);
    }

    expect(
      hearingResultSchema.safeParse({
        status: "CANCELLED",
        result: "ألغيت الجلسة",
        cancelReason: "سحب المقال قبل انعقاد الجلسة",
      }).success,
    ).toBe(true);

    expect(
      hearingResultSchema.safeParse({
        status: "HELD",
        result: "انعقدت الجلسة",
        cancelReason: "سحب المقال",
      }).success,
    ).toBe(false);
  });

  it("does not let a cancelled sitting schedule a follow-up", () => {
    const result = hearingResultSchema.safeParse({
      status: "CANCELLED",
      result: "ألغيت الجلسة",
      cancelReason: "سحب المقال قبل انعقاد الجلسة",
      nextHearingAt: "2026-10-06T09:00:00.000Z",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path)).toContainEqual(["nextHearingAt"]);
    }
  });

  it("still requires the action behind a next-action date", () => {
    // The same rule dossierCreateSchema enforces, shared rather than duplicated:
    // a date with no action is a reminder nobody can act on.
    expect(
      hearingResultSchema.safeParse({
        status: "HELD",
        result: "حجزت القضية للمداولة",
        nextActionAt: "2026-10-01T00:00:00.000Z",
      }).success,
    ).toBe(false);
  });

  it("rejects tenant, id, and audit fields", () => {
    expect(
      hearingResultSchema.safeParse({
        status: "HELD",
        result: "انعقدت الجلسة",
        cabinetId: "11111111-1111-4111-8111-111111111111",
      }).success,
    ).toBe(false);
    expect(
      hearingResultSchema.safeParse({
        status: "HELD",
        result: "انعقدت الجلسة",
        resultRecordedAt: "2026-09-15T12:00:00.000Z",
      }).success,
    ).toBe(false);
  });
});

describe("hearingListQuerySchema", () => {
  it("defaults to a bounded first page", () => {
    const parsed = hearingListQuerySchema.parse({});

    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(HEARING_PAGE_SIZE_DEFAULT);
  });

  it("caps the page size so no caller can request the whole calendar", () => {
    expect(hearingListQuerySchema.safeParse({ pageSize: HEARING_PAGE_SIZE_MAX }).success).toBe(
      true,
    );
    expect(hearingListQuerySchema.safeParse({ pageSize: HEARING_PAGE_SIZE_MAX + 1 }).success).toBe(
      false,
    );
    expect(hearingListQuerySchema.safeParse({ page: 0 }).success).toBe(false);
  });

  it("accepts a calendar window and coerces query-string values", () => {
    const parsed = hearingListQuerySchema.parse({
      from: "2026-09-01T00:00:00.000Z",
      to: "2026-09-30T00:00:00.000Z",
      status: "SCHEDULED",
      page: "2",
      pageSize: "10",
    });

    expect(parsed.from).toBeInstanceOf(Date);
    expect(parsed).toMatchObject({ page: 2, pageSize: 10, status: "SCHEDULED" });
  });

  it("rejects an inverted range", () => {
    const result = hearingListQuerySchema.safeParse({
      from: "2026-09-30T00:00:00.000Z",
      to: "2026-09-01T00:00:00.000Z",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(["to"]);
    }
  });

  it("rejects an unknown filter rather than ignoring it", () => {
    expect(hearingListQuerySchema.safeParse({ cabinetId: "x" }).success).toBe(false);
    expect(hearingListQuerySchema.safeParse({ status: "COMPLETED" }).success).toBe(false);
  });
});

describe("hearing vocabularies", () => {
  it("keeps the canonical status vocabulary the database enum mirrors", () => {
    expect(hearingStatusSchema.options).toEqual([
      "SCHEDULED",
      "HELD",
      "POSTPONED",
      "ADJOURNED_FOR_DELIBERATION",
      "CANCELLED",
    ]);
  });

  it("keeps the canonical purpose vocabulary the database enum mirrors", () => {
    expect(hearingPurposeSchema.options).toEqual([
      "FIRST_HEARING",
      "PLEADING",
      "EVIDENCE",
      "EXPERT_REPORT",
      "DELIBERATION",
      "JUDGMENT",
      "ENFORCEMENT",
      "OTHER",
    ]);
  });
});
