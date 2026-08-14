import { z } from "zod";

export * from "./permissions.js";
export * from "./session.js";
export * from "./team-policy.js";
export * from "./invitations.js";
export * from "./dossier-access.js";
export * from "./parties.js";
export * from "./clients.js";
// dossierStatusSchema/DossierStatus now live with the rest of the dossier
// vocabulary in ./dossiers.js and are re-exported here unchanged.
export * from "./dossiers.js";

export const hearingStatusSchema = z.enum(["SCHEDULED", "COMPLETED", "POSTPONED", "CANCELLED"]);
export const deadlineStatusSchema = z.enum([
  "DRAFT",
  "PENDING_VERIFICATION",
  "ACTIVE",
  "COMPLETED",
  "RESCHEDULED",
  "CANCELLED",
]);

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

export type HearingStatus = z.infer<typeof hearingStatusSchema>;
export type DeadlineStatus = z.infer<typeof deadlineStatusSchema>;
export type ProblemDetails = z.infer<typeof problemDetailsSchema>;
