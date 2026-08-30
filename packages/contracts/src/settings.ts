import { z } from "zod";

export const cabinetSettingsSchema = z.object({
  name: z.string().trim().min(1).max(200),
  address: z.string().trim().max(300),
  ice: z.string().trim().max(32),
  timezone: z.string().trim().min(1).max(100),
  notifEmail: z.boolean(),
  notifDeadline: z.boolean(),
  notifAssignment: z.boolean(),
});

export const cabinetSettingsUpdateSchema = cabinetSettingsSchema.strict();
export type CabinetSettings = z.infer<typeof cabinetSettingsSchema>;
export type CabinetSettingsUpdate = z.infer<typeof cabinetSettingsUpdateSchema>;
