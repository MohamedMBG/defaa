import { z } from "zod";

import { apiClient } from "./client";

const activitySchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(["DOSSIER", "HEARING", "DEADLINE", "TASK", "DOCUMENT", "NOTE"]),
  text: z.string(),
  occurredAt: z.coerce.date(),
});

export type ActivityEvent = z.infer<typeof activitySchema>;

export async function listDossierActivity(dossierId: string): Promise<ActivityEvent[]> {
  return z
    .array(activitySchema)
    .parse(await apiClient.get<unknown>(`/dossiers/${dossierId}/activity`));
}

export async function addDossierNote(dossierId: string, text: string): Promise<ActivityEvent> {
  return activitySchema.parse(
    await apiClient.post<unknown>(`/dossiers/${dossierId}/activity/notes`, { text }),
  );
}
