import {
  buildLegalKnowledgeConfig,
  validateRuntimeEnv,
  type LegalKnowledgeConfig,
} from "@dossier-calm/config";
import { createLogger } from "@dossier-calm/observability";

import { createEmbeddingProvider, type EmbeddingProvider } from "./embedding.provider.js";

export const LEGAL_KNOWLEDGE_CONFIG = Symbol("LEGAL_KNOWLEDGE_CONFIG");
export const LEGAL_EMBEDDING_PROVIDER = Symbol("LEGAL_EMBEDDING_PROVIDER");
export const LEGAL_RERANKER = Symbol("LEGAL_RERANKER");

export type { LegalKnowledgeConfig };

/** Reads the validated runtime configuration once at application startup. */
export function provideLegalKnowledgeConfig(): LegalKnowledgeConfig {
  return buildLegalKnowledgeConfig(validateRuntimeEnv());
}

/**
 * Builds the embedding provider and records which retrieval strategies the
 * deployment actually has. A corpus without embeddings is a supported state,
 * but it is a quieter degradation than an outage — an operator has to be able
 * to see it in the logs rather than infer it from weaker answers.
 */
export function provideEmbeddingProvider(config: LegalKnowledgeConfig): EmbeddingProvider {
  const provider = createEmbeddingProvider(config.embedding);
  const logger = createLogger("api");

  if (!provider.enabled) {
    logger.warn("legal.embedding.disabled", {
      provider: config.embedding.provider,
      // Retrieval still runs on exact-reference and lexical matching, so
      // semantic recall is reduced rather than absent.
      degradedStrategies: ["vector"],
    });
  } else {
    logger.info("legal.embedding.ready", {
      provider: provider.name,
      model: provider.model,
      dimensions: provider.dimensions,
    });
  }

  return provider;
}
