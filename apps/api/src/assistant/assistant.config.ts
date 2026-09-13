import { validateRuntimeEnv } from "@dossier-calm/config";

export const ASSISTANT_CONFIG = Symbol("ASSISTANT_CONFIG");

/**
 * Product-use guidance only. Answering questions about Moroccan law is a
 * different capability with a different risk profile, and it lives in
 * `LegalKnowledgeModule` with its own configuration: this assistant explains
 * how to use the application and must never be given legal-answering settings
 * it could drift into using.
 */
export interface AssistantConfig {
  apiKey?: string;
  model: string;
}

/** Reads the validated runtime configuration once at application startup. */
export function provideAssistantConfig(): AssistantConfig {
  const env = validateRuntimeEnv();
  return {
    apiKey: env.GROQ_API_KEY,
    model: env.GROQ_MODEL,
  };
}
