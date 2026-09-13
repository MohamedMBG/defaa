import { licenseStatusSchema } from "@dossier-calm/contracts";
import { apiClient } from "./client";

export async function getLicense() {
  return licenseStatusSchema.parse(await apiClient.get<unknown>("/license"));
}

export async function activateLicense(token: string) {
  return licenseStatusSchema.parse(await apiClient.post<unknown>("/license/activate", { token }));
}
