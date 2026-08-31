import { validateRuntimeEnv } from "@dossier-calm/config";

export const ASSISTANT_CONFIG = Symbol("ASSISTANT_CONFIG");

export interface AssistantConfig {
  apiKey?: string;
  model: string;
}

/** Reads the validated runtime configuration once at application startup. */
export function provideAssistantConfig(): AssistantConfig {
  const env = validateRuntimeEnv();
  return { apiKey: env.GROQ_API_KEY, model: env.GROQ_MODEL };
}
