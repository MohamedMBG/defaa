import { Prisma, type DeadlineKind, type PrismaClient } from "@prisma/client";

import type { DeadlineReminderMailer } from "./smtp-mailer.js";

export const DEADLINE_REMINDER_KIND = "BEFORE_48H";

const CLAIM_LOCK_MS = 5 * 60 * 1000;

export interface DeadlineReminderJobConfig {
  windowHours: number;
  batchSize: number;
  maxAttempts: number;
  appBaseUrl?: string;
}

export interface DeadlineReminderDeadline {
  id: string;
  cabinetId: string;
  dossierId: string;
  title: string;
  kind: DeadlineKind;
  dueAt: Date;
  emails: string[];
  cabinet: {
    name: string;
    timezone: string;
  };
  dossier: {
    internalReference: string;
  };
}

export interface DeadlineReminderDelivery {
  id: string;
  cabinetId: string;
  deadlineId: string;
  email: string;
  dueAt: Date;
}

export interface DeadlineReminderStore {
  findDueDeadlines(now: Date, horizon: Date, take: number): Promise<DeadlineReminderDeadline[]>;
  ensureDeliveries(
    deadline: DeadlineReminderDeadline,
    maxAttempts: number,
  ): Promise<DeadlineReminderDelivery[]>;
  claimDelivery(
    deliveryId: string,
    now: Date,
    lockExpiresAt: Date,
    maxAttempts: number,
  ): Promise<DeadlineReminderDelivery | null>;
  markSent(deliveryId: string, sentAt: Date): Promise<void>;
  markFailed(deliveryId: string, failedAt: Date, errorCode: string): Promise<void>;
  recordAudit(input: DeadlineReminderAuditInput): Promise<void>;
}

export interface DeadlineReminderAuditInput {
  cabinetId: string;
  action: "deadline.reminder.email_sent" | "deadline.reminder.email_failed";
  severity: "INFO" | "WARNING";
  metadata: Prisma.InputJsonValue;
}

export interface DeadlineReminderRunResult {
  deadlinesScanned: number;
  deliveriesClaimed: number;
  sent: number;
  failed: number;
  skipped: number;
}

const DELIVERY_SELECT = {
  id: true,
  cabinetId: true,
  deadlineId: true,
  email: true,
  dueAt: true,
} satisfies Prisma.DeadlineReminderDeliverySelect;

export class PrismaDeadlineReminderStore implements DeadlineReminderStore {
  constructor(private readonly prisma: PrismaClient) {}

  async findDueDeadlines(
    now: Date,
    horizon: Date,
    take: number,
  ): Promise<DeadlineReminderDeadline[]> {
    return this.prisma.deadline.findMany({
      where: {
        status: "PENDING",
        dueAt: { gt: now, lte: horizon },
        emails: { isEmpty: false },
      },
      select: {
        id: true,
        cabinetId: true,
        dossierId: true,
        title: true,
        kind: true,
        dueAt: true,
        emails: true,
        cabinet: { select: { name: true, timezone: true } },
        dossier: { select: { internalReference: true } },
      },
      orderBy: [{ dueAt: "asc" }, { id: "asc" }],
      take,
    });
  }

  async ensureDeliveries(
    deadline: DeadlineReminderDeadline,
    maxAttempts: number,
  ): Promise<DeadlineReminderDelivery[]> {
    const emails = [...new Set(deadline.emails.map((email) => email.trim().toLowerCase()))].filter(
      Boolean,
    );
    if (emails.length === 0) return [];

    await this.prisma.deadlineReminderDelivery.createMany({
      data: emails.map((email) => ({
        cabinetId: deadline.cabinetId,
        deadlineId: deadline.id,
        kind: DEADLINE_REMINDER_KIND,
        email,
        dueAt: deadline.dueAt,
      })),
      skipDuplicates: true,
    });

    return this.prisma.deadlineReminderDelivery.findMany({
      where: {
        deadlineId: deadline.id,
        kind: DEADLINE_REMINDER_KIND,
        dueAt: deadline.dueAt,
        email: { in: emails },
        status: { not: "SENT" },
        attemptCount: { lt: maxAttempts },
      },
      select: DELIVERY_SELECT,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
  }

  async claimDelivery(
    deliveryId: string,
    now: Date,
    lockExpiresAt: Date,
    maxAttempts: number,
  ): Promise<DeadlineReminderDelivery | null> {
    const claimed = await this.prisma.deadlineReminderDelivery.updateMany({
      where: {
        id: deliveryId,
        attemptCount: { lt: maxAttempts },
        OR: [
          { status: { in: ["PENDING", "FAILED"] } },
          { status: "SENDING", lockExpiresAt: { lt: now } },
        ],
      },
      data: {
        status: "SENDING",
        attemptCount: { increment: 1 },
        lastAttemptAt: now,
        lockExpiresAt,
      },
    });
    if (claimed.count !== 1) return null;

    return this.prisma.deadlineReminderDelivery.findUnique({
      where: { id: deliveryId },
      select: DELIVERY_SELECT,
    });
  }

  async markSent(deliveryId: string, sentAt: Date): Promise<void> {
    await this.prisma.deadlineReminderDelivery.update({
      where: { id: deliveryId },
      data: {
        status: "SENT",
        sentAt,
        lockExpiresAt: null,
        lastErrorCode: null,
      },
    });
  }

  async markFailed(deliveryId: string, failedAt: Date, errorCode: string): Promise<void> {
    await this.prisma.deadlineReminderDelivery.update({
      where: { id: deliveryId },
      data: {
        status: "FAILED",
        lastAttemptAt: failedAt,
        lockExpiresAt: null,
        lastErrorCode: errorCode,
      },
    });
  }

  async recordAudit(input: DeadlineReminderAuditInput): Promise<void> {
    await this.prisma.auditEvent.create({
      data: {
        cabinetId: input.cabinetId,
        actorUserId: null,
        action: input.action,
        severity: input.severity,
        requestId: null,
        metadata: input.metadata,
      },
    });
  }
}

export class DeadlineReminderService {
  constructor(
    private readonly store: DeadlineReminderStore,
    private readonly mailer: DeadlineReminderMailer,
    private readonly config: DeadlineReminderJobConfig,
  ) {}

  async runOnce(now: Date = new Date()): Promise<DeadlineReminderRunResult> {
    const horizon = addHours(now, this.config.windowHours);
    const result: DeadlineReminderRunResult = {
      deadlinesScanned: 0,
      deliveriesClaimed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
    };

    const deadlines = await this.store.findDueDeadlines(now, horizon, this.config.batchSize);
    result.deadlinesScanned = deadlines.length;

    for (const deadline of deadlines) {
      const deliveries = await this.store.ensureDeliveries(deadline, this.config.maxAttempts);

      for (const delivery of deliveries) {
        const claimed = await this.store.claimDelivery(
          delivery.id,
          now,
          new Date(now.getTime() + CLAIM_LOCK_MS),
          this.config.maxAttempts,
        );
        if (!claimed) {
          result.skipped += 1;
          continue;
        }

        result.deliveriesClaimed += 1;
        try {
          const mail = renderDeadlineReminderEmail({
            deadline,
            to: claimed.email,
            appBaseUrl: this.config.appBaseUrl,
          });
          await this.mailer.send(mail);
          const sentAt = new Date();
          await this.store.markSent(claimed.id, sentAt);
          await this.store.recordAudit({
            cabinetId: deadline.cabinetId,
            action: "deadline.reminder.email_sent",
            severity: "INFO",
            metadata: {
              deadlineId: deadline.id,
              dossierId: deadline.dossierId,
              deliveryId: claimed.id,
              kind: DEADLINE_REMINDER_KIND,
              dueAt: deadline.dueAt.toISOString(),
              recipientCount: 1,
            },
          });
          result.sent += 1;
        } catch (error) {
          const failedAt = new Date();
          const errorCode = reminderErrorCode(error);
          await this.store.markFailed(claimed.id, failedAt, errorCode);
          await this.store.recordAudit({
            cabinetId: deadline.cabinetId,
            action: "deadline.reminder.email_failed",
            severity: "WARNING",
            metadata: {
              deadlineId: deadline.id,
              dossierId: deadline.dossierId,
              deliveryId: claimed.id,
              kind: DEADLINE_REMINDER_KIND,
              dueAt: deadline.dueAt.toISOString(),
              errorCode,
            },
          });
          result.failed += 1;
        }
      }
    }

    return result;
  }
}

export interface RenderDeadlineReminderInput {
  deadline: DeadlineReminderDeadline;
  to: string;
  appBaseUrl?: string;
}

export function renderDeadlineReminderEmail(input: RenderDeadlineReminderInput) {
  const { deadline, to, appBaseUrl } = input;
  const timeZone = deadline.cabinet.timezone || "Africa/Casablanca";
  const dueAt = formatZonedDateTime(deadline.dueAt, timeZone);
  const kind = deadlineKindArabic(deadline.kind);
  const dossierHref = appBaseUrl
    ? new URL(`/dossiers/${deadline.dossierId}`, appBaseUrl).toString()
    : undefined;

  const subject = `تذكير بالأجل خلال 48 ساعة: ${kind}`;
  const textLines = [
    "تذكير بالأجل",
    "",
    `المكتب: ${deadline.cabinet.name}`,
    `الملف: ${deadline.dossier.internalReference}`,
    `الأجل: ${deadline.title}`,
    `النوع: ${kind}`,
    `تاريخ الاستحقاق: ${dueAt}`,
    "",
    "يرجى فتح الملف داخل نظام إدارة مكتب المحاماة واتخاذ الإجراء المناسب.",
    ...(dossierHref ? ["", dossierHref] : []),
  ];
  const htmlLines = [
    "<p>تذكير بالأجل</p>",
    "<ul>",
    `<li><strong>المكتب:</strong> ${escapeHtml(deadline.cabinet.name)}</li>`,
    `<li><strong>الملف:</strong> <span dir="auto">${escapeHtml(
      deadline.dossier.internalReference,
    )}</span></li>`,
    `<li><strong>الأجل:</strong> ${escapeHtml(deadline.title)}</li>`,
    `<li><strong>النوع:</strong> ${escapeHtml(kind)}</li>`,
    `<li><strong>تاريخ الاستحقاق:</strong> ${escapeHtml(dueAt)}</li>`,
    "</ul>",
    "<p>يرجى فتح الملف داخل نظام إدارة مكتب المحاماة واتخاذ الإجراء المناسب.</p>",
    ...(dossierHref
      ? [`<p><a href="${escapeHtml(dossierHref)}">${escapeHtml(dossierHref)}</a></p>`]
      : []),
  ];

  return {
    to,
    subject,
    text: textLines.join("\n"),
    html: `<div dir="rtl" lang="ar">${htmlLines.join("\n")}</div>`,
  };
}

export function reminderErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const candidate = error as { code?: unknown; responseCode?: unknown; name?: unknown };
    if (typeof candidate.code === "string" && candidate.code.trim()) {
      return cleanErrorCode(candidate.code);
    }
    if (typeof candidate.responseCode === "number") {
      return cleanErrorCode(`SMTP_${candidate.responseCode}`);
    }
    if (typeof candidate.name === "string" && candidate.name.trim()) {
      return cleanErrorCode(candidate.name);
    }
  }

  return "SMTP_SEND_FAILED";
}

function addHours(value: Date, hours: number): Date {
  return new Date(value.getTime() + hours * 60 * 60 * 1000);
}

function formatZonedDateTime(value: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("ar-MA", {
    timeZone,
    dateStyle: "full",
    timeStyle: "short",
  }).format(value);
}

function deadlineKindArabic(kind: DeadlineKind): string {
  switch (kind) {
    case "APPEAL":
      return "أجل الاستئناف";
    case "CASSATION":
      return "أجل النقض";
    case "OPPOSITION":
      return "أجل التعرض";
    case "FILING":
      return "أجل الإيداع";
    case "EVIDENCE_SUBMISSION":
      return "أجل الإدلاء بالوثائق";
    case "PAYMENT":
      return "أجل الأداء";
    case "ENFORCEMENT":
      return "أجل التنفيذ";
    case "ADMINISTRATIVE":
      return "أجل إداري";
    case "OTHER":
      return "أجل آخر";
  }
}

function cleanErrorCode(value: string): string {
  const cleaned = value
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 80);
  return cleaned || "SMTP_SEND_FAILED";
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
