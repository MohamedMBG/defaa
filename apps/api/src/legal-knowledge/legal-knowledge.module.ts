import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { LegalAnswerService } from "./legal-answer.service.js";
import { LegalBasisResolver } from "./legal-basis.resolver.js";
import { LegalCatalogService } from "./legal-catalog.service.js";
import { LegalChunkRepository } from "./legal-chunk.repository.js";
import { LegalIngestionService } from "./legal-ingestion.service.js";
import { LegalKnowledgeController } from "./legal-knowledge.controller.js";
import {
  LEGAL_EMBEDDING_PROVIDER,
  LEGAL_KNOWLEDGE_CONFIG,
  LEGAL_RERANKER,
  provideEmbeddingProvider,
  provideLegalKnowledgeConfig,
} from "./legal-knowledge.config.js";
import { DeterministicLegalReranker } from "./legal-reranker.js";
import { LegalRetrievalService } from "./legal-retrieval.service.js";

/**
 * قاعدة المعرفة القانونية — the Moroccan legal corpus, its retrieval pipeline,
 * and grounded answering over it.
 *
 * Depends on `CoreModule` for tenant transactions and audit writes and on
 * nothing else. It reads no dossier, client, or document: shared law is
 * reference data, and a firm's private legal material stays inside this
 * module's own corpus rather than being pulled from the case record.
 *
 * The embedding provider and the reranker are bound to tokens rather than
 * classes so either can be replaced — a different embedding model, an external
 * cross-encoder — without any other file in the pipeline changing.
 */
@Module({
  imports: [CoreModule],
  controllers: [LegalKnowledgeController],
  providers: [
    { provide: LEGAL_KNOWLEDGE_CONFIG, useFactory: provideLegalKnowledgeConfig },
    {
      provide: LEGAL_EMBEDDING_PROVIDER,
      inject: [LEGAL_KNOWLEDGE_CONFIG],
      useFactory: provideEmbeddingProvider,
    },
    { provide: LEGAL_RERANKER, useClass: DeterministicLegalReranker },
    LegalChunkRepository,
    LegalBasisResolver,
    LegalCatalogService,
    LegalRetrievalService,
    LegalAnswerService,
    LegalIngestionService,
  ],
  exports: [
    LegalAnswerService,
    LegalBasisResolver,
    LegalCatalogService,
    LegalIngestionService,
    LegalRetrievalService,
  ],
})
export class LegalKnowledgeModule {}
