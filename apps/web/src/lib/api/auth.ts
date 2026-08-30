import { apiClient } from "./client";

export async function registerAccount(input: {
  email: string;
  password: string;
  displayName: string;
  cabinetName: string;
}): Promise<void> {
  await apiClient.post("/auth/register", input);
}
