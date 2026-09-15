import { z } from "zod";

export const licenseClaimsSchema = z
  .object({
    version: z.literal(1),
    // New licences identify DEFAA. The legacy value remains parseable only so
    // a valid, signed cabinet licence issued before the rebrand keeps working.
    product: z.enum(["defaa", "dossier-calm"]),
    licenseId: z.string().uuid(),
    cabinetId: z.string().uuid(),
    issuedAt: z.string().datetime(),
    expiresAt: z.string().datetime().nullable(),
  })
  .strict()
  .refine(
    (value) => value.expiresAt === null || Date.parse(value.expiresAt) > Date.parse(value.issuedAt),
    {
      message: "Expiry must follow issuance",
    },
  );

export type LicenseClaims = z.infer<typeof licenseClaimsSchema>;

export const licenseActivationSchema = z
  .object({ token: z.string().trim().min(1).max(4096) })
  .strict();

export const licenseStatusSchema = z.object({
  cabinetId: z.string().uuid(),
  status: z.enum(["DISABLED", "MISSING", "INVALID", "ACTIVE", "EXPIRING", "EXPIRED"]),
  licenseId: z.string().uuid().nullable(),
  expiresAt: z.string().datetime().nullable(),
  canWrite: z.boolean(),
});

export type LicenseStatus = z.infer<typeof licenseStatusSchema>;
