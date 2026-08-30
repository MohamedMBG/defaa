import { z } from "zod";

import { apiClient } from "./client";

const settingsSchema = z.object({
  name: z.string(),
  address: z.string(),
  ice: z.string(),
  timezone: z.string(),
  notifEmail: z.boolean(),
  notifDeadline: z.boolean(),
  notifAssignment: z.boolean(),
});

export type Settings = z.infer<typeof settingsSchema>;

export async function getSettings(): Promise<Settings> {
  return settingsSchema.parse(await apiClient.get<unknown>("/settings"));
}

export async function updateSettings(input: Settings): Promise<Settings> {
  return settingsSchema.parse(await apiClient.patch<unknown>("/settings", input));
}
