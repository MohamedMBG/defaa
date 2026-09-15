import { z } from "zod";

export const NOTIFICATION_FILE_TYPES = [
  "JUDICIAL",
  "EXTRAJUDICIAL",
  "FORMAL_NOTICE",
  "OTHER",
] as const;
export const notificationFileTypeSchema = z.enum(NOTIFICATION_FILE_TYPES);
export type NotificationFileType = z.infer<typeof notificationFileTypeSchema>;

/**
 * Lifecycle of ONE service procedure (مسطرة التبليغ).
 *
 * The states from SERVED onward are OUTCOMES. They are written only by
 * `recordServiceResult`, from a returned شهادة التسليم or a fact a person
 * entered — never by preparing, generating, approving, or exporting طلب تبليغ.
 * Producing a request means the practice asked for service; it never means
 * «تم التبليغ».
 *
 * PREPARED predates the procedural-document feature and is kept so existing
 * rows stay readable; it and REQUESTED both mean the request is ready. New
 * procedures use REQUESTED.
 */
export const NOTIFICATION_FILE_STATUSES = [
  "DRAFT",
  "PREPARED",
  "REQUESTED",
  "ASSIGNED",
  "IN_PROGRESS",
  "SERVED",
  "FAILED",
  "RETURNED",
  "COMPLETED",
  "CANCELLED",
] as const;
export const notificationFileStatusSchema = z.enum(NOTIFICATION_FILE_STATUSES);
export type NotificationFileStatus = z.infer<typeof notificationFileStatusSchema>;

export const NOTIFICATION_FILE_STATUS_LABELS_AR: Record<NotificationFileStatus, string> = {
  DRAFT: "مسودة",
  PREPARED: "جاهز",
  REQUESTED: "تم تقديم الطلب",
  ASSIGNED: "أُسند إلى المكلف بالتبليغ",
  IN_PROGRESS: "التبليغ جارٍ",
  SERVED: "تم التبليغ",
  FAILED: "تعذر التبليغ",
  RETURNED: "أُرجعت نتيجة الإجراء",
  COMPLETED: "مكتمل",
  CANCELLED: "ملغى",
};

/**
 * Who carries the service out. The channels قانون المسطرة المدنية 58.25
 * recognises: a مفوض قضائي by default (المادة 83)، كتابة الضبط أو الطريقة
 * الإدارية أو البريد المضمون (same article and المادة 334)، المنصة الإلكترونية
 * (المادة 634)، and the diplomatic route for a party abroad (المادة 83).
 */
export const NOTIFICATION_METHODS = [
  "JUDICIAL_OFFICER",
  "COURT_CLERK",
  "ADMINISTRATIVE",
  "REGISTERED_MAIL",
  "ELECTRONIC_PLATFORM",
  "DIPLOMATIC",
] as const;
export const notificationMethodSchema = z.enum(NOTIFICATION_METHODS);
export type NotificationMethod = z.infer<typeof notificationMethodSchema>;

export const NOTIFICATION_METHOD_LABELS_AR: Record<NotificationMethod, string> = {
  JUDICIAL_OFFICER: "بواسطة مفوض قضائي",
  COURT_CLERK: "بواسطة كتابة الضبط",
  ADMINISTRATIVE: "بالطريقة الإدارية",
  REGISTERED_MAIL: "عن طريق البريد المضمون",
  ELECTRONIC_PLATFORM: "عبر المنصة الإلكترونية",
  DIPLOMATIC: "بالطريقة الدبلوماسية",
};

/**
 * What actually happened on one attempt. Recorded from the returned certificate
 * or record; never inferred, and never chosen by a model.
 */
export const SERVICE_RESULT_CODES = [
  "SERVED",
  "REFUSED_RECEIPT",
  "ADDRESS_INVALID",
  "RECIPIENT_UNKNOWN",
  "MOVED_AWAY",
  "UNREACHABLE",
  "OTHER",
] as const;
export const serviceResultCodeSchema = z.enum(SERVICE_RESULT_CODES);
export type ServiceResultCode = z.infer<typeof serviceResultCodeSchema>;

export const SERVICE_RESULT_CODE_LABELS_AR: Record<ServiceResultCode, string> = {
  SERVED: "تم التبليغ",
  REFUSED_RECEIPT: "رفض التسلم",
  ADDRESS_INVALID: "العنوان غير صحيح",
  RECIPIENT_UNKNOWN: "المرسل إليه غير موجود بالعنوان",
  MOVED_AWAY: "انتقل من العنوان",
  UNREACHABLE: "تعذر الوصول",
  OTHER: "سبب آخر",
};

/**
 * Record what a service attempt produced.
 *
 * This is the only way SERVED, FAILED, or RETURNED is ever written. `resultCode`
 * decides the status: SERVED gives SERVED, anything else gives FAILED, and a
 * returned document without a decided outcome gives RETURNED. `serviceDate` is
 * the date on the certificate, not the date this was typed.
 */
export const serviceResultRecordSchema = z
  .object({
    resultCode: serviceResultCodeSchema,
    serviceDate: z.coerce.date().optional(),
    resultNotes: z.string().trim().max(10_000).optional(),
    /** The uploaded شهادة التسليم or محضر that evidences the result. */
    returnedDocumentId: z.string().uuid().optional(),
  })
  .strict()
  .refine((value) => value.resultCode !== "SERVED" || value.serviceDate !== undefined, {
    path: ["serviceDate"],
    message: "Recording تم التبليغ requires the date service actually happened.",
  });
export type ServiceResultRecord = z.infer<typeof serviceResultRecordSchema>;

const text = (max: number) => z.string().trim().min(1).max(max);

export const notificationStepCreateSchema = z
  .object({
    label: text(300),
    dueAt: z.coerce.date().optional(),
  })
  .strict();
export type NotificationStepCreate = z.infer<typeof notificationStepCreateSchema>;

export const notificationFileCreateSchema = z
  .object({
    dossierId: z.string().uuid(),
    clientId: z.string().uuid(),
    partyToNotifyId: z.string().uuid(),
    address: text(1000),
    type: notificationFileTypeSchema,
    subject: text(500),
    court: text(300),
    templateText: z.string().trim().max(100_000).optional(),
    notes: z.string().trim().max(10_000).optional(),
    responsibleMembershipId: z.string().uuid().optional(),
    steps: z.array(notificationStepCreateSchema).max(50).default([]),
  })
  .strict();
export type NotificationFileCreate = z.infer<typeof notificationFileCreateSchema>;

export const notificationFileUpdateSchema = z
  .object({
    address: text(1000).optional(),
    type: notificationFileTypeSchema.optional(),
    subject: text(500).optional(),
    court: text(300).optional(),
    templateText: z.string().trim().max(100_000).nullable().optional(),
    notes: z.string().trim().max(10_000).nullable().optional(),
    responsibleMembershipId: z.string().uuid().nullable().optional(),
    status: notificationFileStatusSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one notification file field must be updated.",
  });
export type NotificationFileUpdate = z.infer<typeof notificationFileUpdateSchema>;

export const notificationFileListQuerySchema = z
  .object({
    dossierId: z.string().uuid().optional(),
    status: notificationFileStatusSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
export type NotificationFileListQuery = z.infer<typeof notificationFileListQuerySchema>;

export const notificationStepUpdateSchema = z
  .object({
    label: text(300).optional(),
    dueAt: z.coerce.date().nullable().optional(),
    status: z.enum(["PENDING", "COMPLETED", "CANCELLED"]).optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one notification step field must be updated.",
  });
export type NotificationStepUpdate = z.infer<typeof notificationStepUpdateSchema>;
