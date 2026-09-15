import { z } from "zod";

export * from "./permissions.js";
export * from "./session.js";
export * from "./team-policy.js";
export * from "./invitations.js";
// Reusable cabinet-owned roles and the policy that guards them.
export * from "./custom-roles.js";
export * from "./dossier-access.js";
export * from "./parties.js";
export * from "./clients.js";
// dossierStatusSchema/DossierStatus now live with the rest of the dossier
// vocabulary in ./dossiers.js and are re-exported here unchanged.
export * from "./dossiers.js";
// الجلسة and الأجل. Both modules own their own vocabulary, so
// hearingStatusSchema/HearingStatus and deadlineStatusSchema/DeadlineStatus now
// come from here rather than from a placeholder enum in this barrel. The
// placeholders they replace were never read by any caller, and both differ
// deliberately: a hearing is HELD rather than COMPLETED, and a deadline has no
// DRAFT, PENDING_VERIFICATION, or RESCHEDULED state — see the doc comments in
// deadlines.ts for why dismissal and rescheduling must not be statuses.
export * from "./hearings.js";
export * from "./deadlines.js";
export * from "./payments.js";
export * from "./tasks.js";
export * from "./documents.js";
export * from "./settings.js";
export * from "./notifications.js";
export * from "./notification-files.js";
export * from "./enforcement-files.js";
// المقرر القضائي and the التبليغ/التنفيذ requests built from it. Kept in two
// modules because a decision outlives every request made from it.
export * from "./judicial-decisions.js";
export * from "./procedural-documents.js";
// قاعدة المعرفة القانونية — the retrieval, citation, and answer contract for
// the Moroccan legal knowledge base. Vocabulary here mirrors the Prisma enums.
export * from "./legal-knowledge.js";

export const problemDetailsSchema = z.object({
  type: z.string().url(),
  title: z.string(),
  status: z.number().int(),
  code: z.string(),
  detail: z.string(),
  requestId: z.string(),
  errors: z
    .array(
      z.object({
        field: z.string(),
        code: z.string(),
        messageKey: z.string(),
      }),
    )
    .optional(),
});

export type ProblemDetails = z.infer<typeof problemDetailsSchema>;
export * from "./licensing.js";
