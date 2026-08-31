import { z } from "zod";

import { functionalPermissionSchema } from "./permissions.js";

/** A reusable, cabinet-owned role. It is never a global role catalogue. */
const customRoleFields = {
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).nullable().optional(),
  permissions: z.array(functionalPermissionSchema).max(64),
};

export const customRoleCreateSchema = z.object(customRoleFields).strict();
export type CustomRoleCreate = z.infer<typeof customRoleCreateSchema>;

export const customRoleUpdateSchema = z
  .object({
    name: customRoleFields.name.optional(),
    description: customRoleFields.description,
    permissions: customRoleFields.permissions.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one custom-role field must be updated.",
  });
export type CustomRoleUpdate = z.infer<typeof customRoleUpdateSchema>;
