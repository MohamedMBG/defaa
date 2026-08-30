import { describe, expect, it } from "vitest";

import {
  CABINET_DEFAULT_TIME_ZONE,
  DEADLINE_PAGE_SIZE_DEFAULT,
  DEADLINE_PAGE_SIZE_MAX,
  deadlineCancelSchema,
  deadlineCompleteSchema,
  deadlineCreateSchema,
  deadlineEmailsSchema,
  deadlineKindSchema,
  deadlineListQuerySchema,
  deadlineRescheduleSchema,
  deadlineStatusSchema,
  deadlineUpdateSchema,
  deadlineUrgency,
  isOverdue,
} from "./deadlines.js";

// الأجل contracts. Deadlines are safety-critical (AGENTS.md §2): the cases below
// are the rules that keep a missed appeal period from being silently completed,
// silently moved, or silently removed.

const minimal = { title: "أجل الاستئناف", dueAt: "2026-09-30T23:59:00.000Z" };

describe("deadlineCreateSchema", () => {
  it("accepts a minimal deadline and applies the documented defaults", () => {
    const parsed = deadlineCreateSchema.parse(minimal);

    expect(parsed.kind).toBe("OTHER");
    expect(parsed.isCritical).toBe(false);
    expect(parsed.dueAt).toBeInstanceOf(Date);
  });

  it("accepts a fully specified critical deadline", () => {
    const parsed = deadlineCreateSchema.parse({
      ...minimal,
      kind: "APPEAL",
      isCritical: true,
      responsibleMembershipId: "22222222-2222-4222-8222-222222222222",
      emails: ["LAWYER@example.invalid", "assistant@example.invalid"],
      notes: "يحتسب الأجل من تاريخ التبليغ",
    });

    expect(parsed).toMatchObject({ kind: "APPEAL", isCritical: true });
    expect(parsed.emails).toEqual(["lawyer@example.invalid", "assistant@example.invalid"]);
  });

  it("requires a title and a due date", () => {
    expect(deadlineCreateSchema.safeParse({ dueAt: minimal.dueAt }).success).toBe(false);
    expect(deadlineCreateSchema.safeParse({ title: "أجل" }).success).toBe(false);
    expect(deadlineCreateSchema.safeParse({ ...minimal, dueAt: "not-a-date" }).success).toBe(false);
  });

  it("cannot create a deadline that is already settled or already verified", () => {
    // Each of these has exactly one writer, and each of those writers is a
    // dedicated, separately permissioned, audited endpoint.
    for (const field of [
      "status",
      "completedAt",
      "completedBy",
      "cancelledAt",
      "cancelledBy",
      "cancelReason",
      "verifiedAt",
      "verifiedBy",
      "reminderSentAt",
    ]) {
      expect(deadlineCreateSchema.safeParse({ ...minimal, [field]: "x" }).success, field).toBe(
        false,
      );
    }
  });

  it("rejects tenant, routing, and audit fields instead of silently dropping them", () => {
    const result = deadlineCreateSchema.safeParse({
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

  it("has no dismissed or snoozed state to create", () => {
    expect(deadlineCreateSchema.safeParse({ ...minimal, status: "DISMISSED" }).success).toBe(false);
    expect(
      deadlineCreateSchema.safeParse({ ...minimal, snoozedUntil: minimal.dueAt }).success,
    ).toBe(false);
  });
});

describe("deadlineEmailsSchema", () => {
  it("normalizes and deduplicates explicit SMTP recipients", () => {
    expect(
      deadlineEmailsSchema.parse([
        " Lawyer@Example.Invalid ",
        "lawyer@example.invalid",
        "assistant@example.invalid",
      ]),
    ).toEqual(["lawyer@example.invalid", "assistant@example.invalid"]);
  });

  it("accepts an empty list and refuses invalid or excessive lists", () => {
    expect(deadlineEmailsSchema.parse([])).toEqual([]);
    expect(deadlineEmailsSchema.safeParse(["not-an-email"]).success).toBe(false);
    expect(
      deadlineEmailsSchema.safeParse(
        Array.from({ length: 11 }, (_, index) => `member-${index}@example.invalid`),
      ).success,
    ).toBe(false);
  });
});

describe("deadlineUpdateSchema", () => {
  it("accepts a single-field correction", () => {
    expect(deadlineUpdateSchema.parse({ isCritical: true })).toEqual({ isCritical: true });
  });

  it("rejects an empty update", () => {
    expect(deadlineUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("cannot move the due date", () => {
    // The whole point of the reschedule endpoint: a date change must preserve
    // the previous value with a reason (AGENTS.md §2). A silent PATCH would not.
    expect(deadlineUpdateSchema.safeParse({ dueAt: "2026-10-15T00:00:00.000Z" }).success).toBe(
      false,
    );
  });

  it("cannot complete, cancel, or verify a deadline", () => {
    for (const body of [
      { status: "COMPLETED" },
      { status: "CANCELLED" },
      { completedAt: "2026-09-01T00:00:00.000Z" },
      { completedBy: "22222222-2222-4222-8222-222222222222" },
      { cancelledAt: "2026-09-01T00:00:00.000Z" },
      { cancelReason: "تمت التسوية" },
      { verifiedAt: "2026-09-01T00:00:00.000Z" },
      { verifiedBy: "22222222-2222-4222-8222-222222222222" },
    ]) {
      expect(deadlineUpdateSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it("cannot move a deadline to another cabinet or another file", () => {
    for (const field of ["cabinetId", "dossierId", "version", "createdBy"]) {
      expect(deadlineUpdateSchema.safeParse({ [field]: "x" }).success).toBe(false);
    }
  });

  it("distinguishes handing the deadline back from leaving its owner alone", () => {
    expect(deadlineUpdateSchema.parse({ responsibleMembershipId: null })).toEqual({
      responsibleMembershipId: null,
    });
    expect(deadlineUpdateSchema.safeParse({ responsibleMembershipId: "not-a-uuid" }).success).toBe(
      false,
    );
  });

  it("updates or clears SMTP reminder recipients without touching delivery state", () => {
    expect(
      deadlineUpdateSchema.parse({
        emails: ["lawyer@example.invalid", "assistant@example.invalid"],
      }).emails,
    ).toEqual(["lawyer@example.invalid", "assistant@example.invalid"]);
    expect(deadlineUpdateSchema.parse({ emails: [] }).emails).toEqual([]);
    expect(deadlineUpdateSchema.safeParse({ reminderSentAt: minimal.dueAt }).success).toBe(false);
  });
});

describe("deadlineCompleteSchema", () => {
  it("accepts an empty body — meeting a deadline needs no justification", () => {
    expect(deadlineCompleteSchema.parse({})).toEqual({});
  });

  it("accepts a note about how it was met", () => {
    expect(deadlineCompleteSchema.parse({ note: "وصل الإيداع رقم 4412" }).note).toBe(
      "وصل الإيداع رقم 4412",
    );
  });

  it("does not accept the completing member or the instant from the caller", () => {
    expect(
      deadlineCompleteSchema.safeParse({ completedBy: "22222222-2222-4222-8222-222222222222" })
        .success,
    ).toBe(false);
    expect(
      deadlineCompleteSchema.safeParse({ completedAt: "2026-09-01T00:00:00.000Z" }).success,
    ).toBe(false);
  });
});

describe("deadlineCancelSchema", () => {
  it("requires a reason", () => {
    expect(deadlineCancelSchema.safeParse({}).success).toBe(false);
    expect(deadlineCancelSchema.safeParse({ reason: "  " }).success).toBe(false);
    expect(deadlineCancelSchema.safeParse({ reason: "لا" }).success).toBe(false);
    expect(deadlineCancelSchema.parse({ reason: "تمت التسوية الودية" }).reason).toBe(
      "تمت التسوية الودية",
    );
  });

  it("cannot smuggle a status or a completion through the cancellation", () => {
    expect(
      deadlineCancelSchema.safeParse({ reason: "تمت التسوية الودية", status: "COMPLETED" }).success,
    ).toBe(false);
  });
});

describe("deadlineRescheduleSchema", () => {
  it("requires both the new date and the reason", () => {
    expect(deadlineRescheduleSchema.safeParse({ dueAt: "2026-10-15T00:00:00.000Z" }).success).toBe(
      false,
    );
    expect(deadlineRescheduleSchema.safeParse({ reason: "تأجيل الجلسة" }).success).toBe(false);

    const parsed = deadlineRescheduleSchema.parse({
      dueAt: "2026-10-15T00:00:00.000Z",
      reason: "تم تبليغ الحكم في تاريخ لاحق",
    });
    expect(parsed.dueAt).toBeInstanceOf(Date);
  });

  it("is not a way to settle a deadline", () => {
    expect(
      deadlineRescheduleSchema.safeParse({
        dueAt: "2026-10-15T00:00:00.000Z",
        reason: "تم تبليغ الحكم في تاريخ لاحق",
        status: "COMPLETED",
      }).success,
    ).toBe(false);
  });
});

describe("deadlineListQuerySchema", () => {
  it("defaults to a bounded first page over every pending state", () => {
    const parsed = deadlineListQuerySchema.parse({});

    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(DEADLINE_PAGE_SIZE_DEFAULT);
    expect(parsed.onlyOverdue).toBe(false);
  });

  it("caps the page size", () => {
    expect(deadlineListQuerySchema.safeParse({ pageSize: DEADLINE_PAGE_SIZE_MAX }).success).toBe(
      true,
    );
    expect(
      deadlineListQuerySchema.safeParse({ pageSize: DEADLINE_PAGE_SIZE_MAX + 1 }).success,
    ).toBe(false);
  });

  it("coerces the dashboard's overdue filter from a query string", () => {
    expect(deadlineListQuerySchema.parse({ onlyOverdue: "true" }).onlyOverdue).toBe(true);
  });

  it("refuses to ask for overdue deadlines that are already settled", () => {
    // An empty list would read as "nothing is overdue", which is the one wrong
    // answer this screen can give.
    const result = deadlineListQuerySchema.safeParse({ onlyOverdue: "true", status: "COMPLETED" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(["onlyOverdue"]);
    }
    expect(
      deadlineListQuerySchema.safeParse({ onlyOverdue: "true", status: "PENDING" }).success,
    ).toBe(true);
  });

  it("rejects an inverted range and an unknown filter", () => {
    expect(
      deadlineListQuerySchema.safeParse({
        from: "2026-09-30T00:00:00.000Z",
        to: "2026-09-01T00:00:00.000Z",
      }).success,
    ).toBe(false);
    expect(deadlineListQuerySchema.safeParse({ cabinetId: "x" }).success).toBe(false);
    expect(deadlineListQuerySchema.safeParse({ status: "DISMISSED" }).success).toBe(false);
  });
});

describe("isOverdue", () => {
  const dueAt = new Date("2026-08-22T09:00:00.000Z");

  it("is true only for a pending deadline whose date has passed", () => {
    expect(isOverdue({ status: "PENDING", dueAt }, new Date("2026-08-22T13:00:00.000Z"))).toBe(
      true,
    );
    expect(isOverdue({ status: "PENDING", dueAt }, new Date("2026-08-22T08:00:00.000Z"))).toBe(
      false,
    );
  });

  it("is false at exactly the due instant — the period has not lapsed yet", () => {
    expect(isOverdue({ status: "PENDING", dueAt }, new Date(dueAt))).toBe(false);
  });

  it("never reports a settled deadline as overdue, however old", () => {
    const long = new Date("2030-01-01T00:00:00.000Z");
    expect(isOverdue({ status: "COMPLETED", dueAt }, long)).toBe(false);
    expect(isOverdue({ status: "CANCELLED", dueAt }, long)).toBe(false);
  });
});

describe("deadlineUrgency", () => {
  it("settles first: a completed or cancelled deadline is never urgent", () => {
    const dueAt = new Date("2026-08-01T09:00:00.000Z");
    const now = new Date("2026-08-22T13:00:00.000Z");

    expect(deadlineUrgency({ status: "COMPLETED", dueAt }, now)).toBe("SETTLED");
    expect(deadlineUrgency({ status: "CANCELLED", dueAt }, now)).toBe("SETTLED");
  });

  it("reports a period that lapsed earlier today as OVERDUE, not DUE_TODAY", () => {
    // An appeal period that expired at 10:00 is lost by 14:00 on the same day.
    expect(
      deadlineUrgency(
        { status: "PENDING", dueAt: new Date("2026-08-22T09:00:00.000Z") },
        new Date("2026-08-22T13:00:00.000Z"),
      ),
    ).toBe("OVERDUE");
  });

  it("reports a pending deadline on today's date as DUE_TODAY", () => {
    expect(
      deadlineUrgency(
        { status: "PENDING", dueAt: new Date("2026-08-22T18:00:00.000Z") },
        new Date("2026-08-22T13:00:00.000Z"),
      ),
    ).toBe("DUE_TODAY");
  });

  it("treats the due instant itself as DUE_TODAY", () => {
    const at = new Date("2026-08-22T13:00:00.000Z");
    expect(deadlineUrgency({ status: "PENDING", dueAt: at }, at)).toBe("DUE_TODAY");
  });

  it("reports a later date as UPCOMING", () => {
    expect(
      deadlineUrgency(
        { status: "PENDING", dueAt: new Date("2026-09-30T09:00:00.000Z") },
        new Date("2026-08-22T13:00:00.000Z"),
      ),
    ).toBe("UPCOMING");
  });

  it("decides 'today' in the given timezone, not the runtime's", () => {
    // 23:30 UTC on the 22nd is already 00:30 on the 23rd in Casablanca, so the
    // firm's answer and UTC's answer differ. The zone is an argument precisely
    // so this is a decision and not an accident of where the process runs.
    const deadline = {
      status: "PENDING" as const,
      dueAt: new Date("2026-08-22T23:30:00.000Z"),
    };
    const now = new Date("2026-08-22T22:00:00.000Z");

    expect(deadlineUrgency(deadline, now, "UTC")).toBe("DUE_TODAY");
    expect(deadlineUrgency(deadline, now, CABINET_DEFAULT_TIME_ZONE)).toBe("UPCOMING");
  });

  it("defaults to the cabinet timezone", () => {
    const deadline = {
      status: "PENDING" as const,
      dueAt: new Date("2026-08-22T23:30:00.000Z"),
    };
    const now = new Date("2026-08-22T22:00:00.000Z");

    expect(deadlineUrgency(deadline, now)).toBe(
      deadlineUrgency(deadline, now, CABINET_DEFAULT_TIME_ZONE),
    );
  });
});

describe("deadline vocabularies", () => {
  it("keeps the canonical status vocabulary the database enum mirrors", () => {
    expect(deadlineStatusSchema.options).toEqual(["PENDING", "COMPLETED", "CANCELLED"]);
  });

  it("has no state a notification could write", () => {
    // Reading or dismissing a reminder must never complete a deadline
    // (AGENTS.md §2), so the vocabulary offers nothing to dismiss into.
    for (const forbidden of ["DISMISSED", "SNOOZED", "READ", "ACKNOWLEDGED", "RESCHEDULED"]) {
      expect(deadlineStatusSchema.options).not.toContain(forbidden);
    }
  });

  it("keeps the canonical kind vocabulary the database enum mirrors", () => {
    expect(deadlineKindSchema.options).toEqual([
      "APPEAL",
      "CASSATION",
      "OPPOSITION",
      "FILING",
      "EVIDENCE_SUBMISSION",
      "PAYMENT",
      "ENFORCEMENT",
      "ADMINISTRATIVE",
      "OTHER",
    ]);
  });
});
