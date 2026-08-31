import { validateRuntimeEnv } from "@dossier-calm/config";

/** DI token for the Groq configuration. The API key never leaves the API process. */
export const ASSISTANT_CONFIG = "ASSISTANT_CONFIG";

export interface AssistantConfig {
  apiKey?: string;
  model: string;
}

export function provideAssistantConfig(): AssistantConfig {
  const env = validateRuntimeEnv();
  return { apiKey: env.GROQ_API_KEY, model: env.GROQ_MODEL };
}
