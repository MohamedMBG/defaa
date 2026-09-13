-- قاعدة المعرفة القانونية — the Moroccan legal knowledge base.
--
-- Additive and forward-safe. No existing table is altered and nothing is
-- backfilled: the corpus starts empty and is populated by the ingestion
-- pipeline from files under legal-data/, never by a language model.
--
-- REQUIRES pgvector. The extension is created below; the local stack uses the
-- pgvector/pgvector:pg16 image and a managed provider must enable the
-- extension for the database before this migration runs. Creating an extension
-- needs a superuser or an owner with the privilege, which is the same role
-- migrations already run as.

CREATE EXTENSION IF NOT EXISTS vector;

-- Trigram matching backs law-name and article lookups where a lawyer's wording
-- differs slightly from the stored title. It supplements, and never replaces,
-- the exact-reference path.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TYPE "LegalSourceType" AS ENUM (
  'LEGISLATION', 'JURISPRUDENCE', 'REGULATION', 'DOCTRINE', 'PROCEDURE', 'TEMPLATE'
);
CREATE TYPE "LegalAuthorityLevel" AS ENUM (
  'CONSTITUTION', 'ORGANIC_LAW', 'LEGISLATION', 'REGULATION',
  'CASSATION_JURISPRUDENCE', 'LOWER_JURISPRUDENCE', 'ADMINISTRATIVE_GUIDANCE', 'DOCTRINE'
);
CREATE TYPE "LegalKnowledgeDomain" AS ENUM ('LEGAL_GLOBAL', 'CABINET_PRIVATE');
CREATE TYPE "LegalVerification" AS ENUM (
  'OFFICIAL_VERIFIED', 'IMPORTED_UNVERIFIED', 'TEST_FIXTURE'
);
CREATE TYPE "LegalLanguage" AS ENUM ('AR', 'FR');
CREATE TYPE "LegalAliasKind" AS ENUM (
  'FULL_TITLE_AR', 'ABBREVIATION_AR', 'FULL_TITLE_FR', 'ABBREVIATION_FR', 'INTERNAL_CODE'
);
CREATE TYPE "LegalIngestionStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED');

-- ---------------------------------------------------------------------------
-- Canonical law catalog
-- ---------------------------------------------------------------------------

CREATE TABLE "legal_codes" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "name_fr" TEXT,
    "source_type" "LegalSourceType" NOT NULL DEFAULT 'LEGISLATION',
    "authority_level" "LegalAuthorityLevel" NOT NULL DEFAULT 'LEGISLATION',
    "official_source_name" TEXT NOT NULL,
    "official_source_url" TEXT,
    "official_reference" TEXT,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "legal_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "legal_codes_code_key" ON "legal_codes"("code");
CREATE INDEX "legal_codes_is_active_idx" ON "legal_codes"("is_active");

CREATE TABLE "legal_code_aliases" (
    "id" UUID NOT NULL,
    "legal_code_id" UUID NOT NULL,
    "alias" TEXT NOT NULL,
    "alias_normalized" TEXT NOT NULL,
    "kind" "LegalAliasKind" NOT NULL,
    "language" "LegalLanguage" NOT NULL DEFAULT 'AR',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legal_code_aliases_pkey" PRIMARY KEY ("id")
);

-- An alias that could designate two laws is not an alias. Enforcing uniqueness
-- here turns that ambiguity into a failure when the catalog is loaded, rather
-- than a silent mis-citation the next time a lawyer uses the shorter form.
CREATE UNIQUE INDEX "legal_code_aliases_alias_normalized_key"
  ON "legal_code_aliases"("alias_normalized");
CREATE INDEX "legal_code_aliases_legal_code_id_idx"
  ON "legal_code_aliases"("legal_code_id");

ALTER TABLE "legal_code_aliases" ADD CONSTRAINT "legal_code_aliases_legal_code_id_fkey"
  FOREIGN KEY ("legal_code_id") REFERENCES "legal_codes"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Ingestion runs
-- ---------------------------------------------------------------------------

CREATE TABLE "legal_ingestion_runs" (
    "id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "status" "LegalIngestionStatus" NOT NULL DEFAULT 'RUNNING',
    "documents_processed" INTEGER NOT NULL DEFAULT 0,
    "articles_created" INTEGER NOT NULL DEFAULT 0,
    "articles_updated" INTEGER NOT NULL DEFAULT 0,
    "duplicates_skipped" INTEGER NOT NULL DEFAULT 0,
    "embeddings_generated" INTEGER NOT NULL DEFAULT 0,
    "error_count" INTEGER NOT NULL DEFAULT 0,
    "details" JSONB,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "legal_ingestion_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "legal_ingestion_runs_started_at_idx" ON "legal_ingestion_runs"("started_at");

-- ---------------------------------------------------------------------------
-- Retrievable legal passages
-- ---------------------------------------------------------------------------

CREATE TABLE "legal_chunks" (
    "id" UUID NOT NULL,
    "knowledge_domain" "LegalKnowledgeDomain" NOT NULL DEFAULT 'LEGAL_GLOBAL',
    "cabinet_id" UUID,
    "scope_id" UUID NOT NULL,
    "legal_code_id" UUID,
    "source_type" "LegalSourceType" NOT NULL DEFAULT 'LEGISLATION',
    "authority_level" "LegalAuthorityLevel" NOT NULL DEFAULT 'LEGISLATION',
    "law_code" TEXT NOT NULL,
    "law_name_ar" TEXT NOT NULL,
    "law_name_fr" TEXT,
    "article_number" TEXT,
    "article_key" TEXT NOT NULL,
    "article_title" TEXT,
    "content" TEXT NOT NULL,
    "content_normalized" TEXT NOT NULL,
    "language" "LegalLanguage" NOT NULL DEFAULT 'AR',
    "source_name" TEXT NOT NULL,
    "source_url" TEXT,
    "official_source" BOOLEAN NOT NULL DEFAULT false,
    "verification" "LegalVerification" NOT NULL DEFAULT 'IMPORTED_UNVERIFIED',
    "publication_date" DATE,
    "effective_from" DATE,
    "effective_until" DATE,
    "version" INTEGER NOT NULL DEFAULT 1,
    "version_label" TEXT,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "chunk_index" INTEGER NOT NULL DEFAULT 0,
    "chunk_count" INTEGER NOT NULL DEFAULT 1,
    "metadata" JSONB,
    "content_hash" TEXT NOT NULL,
    -- Width is fixed so pgvector can index the column. It must equal
    -- EMBEDDING_DIMENSIONS; changing the embedding model to one with a
    -- different width requires a new migration and a full re-embed.
    "embedding" vector(1024),
    "embedding_model" TEXT,
    "embedded_at" TIMESTAMPTZ(6),
    "ingestion_run_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "legal_chunks_pkey" PRIMARY KEY ("id")
);

-- Shared reference law belongs to no cabinet; a firm's own material must name
-- one. Getting this pairing wrong is how private material would leak into the
-- global corpus, so the database refuses it rather than trusting the caller.
ALTER TABLE "legal_chunks" ADD CONSTRAINT "legal_chunks_domain_cabinet_check"
  CHECK (
    ("knowledge_domain" = 'LEGAL_GLOBAL' AND "cabinet_id" IS NULL)
    OR ("knowledge_domain" = 'CABINET_PRIVATE' AND "cabinet_id" IS NOT NULL)
  );

-- `scope_id` exists only to make the natural key work, so it must always agree
-- with the domain it stands for.
ALTER TABLE "legal_chunks" ADD CONSTRAINT "legal_chunks_scope_id_check"
  CHECK (
    "scope_id" = COALESCE("cabinet_id", '00000000-0000-0000-0000-000000000000'::uuid)
  );

-- A version that stopped applying before it started never existed.
ALTER TABLE "legal_chunks" ADD CONSTRAINT "legal_chunks_effective_range_check"
  CHECK (
    "effective_from" IS NULL
    OR "effective_until" IS NULL
    OR "effective_until" >= "effective_from"
  );

ALTER TABLE "legal_chunks" ADD CONSTRAINT "legal_chunks_version_check"
  CHECK ("version" >= 1);
ALTER TABLE "legal_chunks" ADD CONSTRAINT "legal_chunks_chunk_index_check"
  CHECK ("chunk_index" >= 0 AND "chunk_index" < "chunk_count");
ALTER TABLE "legal_chunks" ADD CONSTRAINT "legal_chunks_content_hash_check"
  CHECK ("content_hash" ~ '^[0-9a-f]{64}$');

-- The natural key. Re-running an import updates the row it already wrote
-- instead of adding a second copy of the same article.
CREATE UNIQUE INDEX "legal_chunks_scope_id_law_code_article_key_version_chunk_index_key"
  ON "legal_chunks"("scope_id", "law_code", "article_key", "version", "chunk_index");

CREATE INDEX "legal_chunks_law_code_article_key_is_current_idx"
  ON "legal_chunks"("law_code", "article_key", "is_current");
CREATE INDEX "legal_chunks_knowledge_domain_cabinet_id_idx"
  ON "legal_chunks"("knowledge_domain", "cabinet_id");
CREATE INDEX "legal_chunks_law_code_is_current_verification_idx"
  ON "legal_chunks"("law_code", "is_current", "verification");
CREATE INDEX "legal_chunks_content_hash_idx" ON "legal_chunks"("content_hash");

ALTER TABLE "legal_chunks" ADD CONSTRAINT "legal_chunks_cabinet_id_fkey"
  FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "legal_chunks" ADD CONSTRAINT "legal_chunks_legal_code_id_fkey"
  FOREIGN KEY ("legal_code_id") REFERENCES "legal_codes"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "legal_chunks" ADD CONSTRAINT "legal_chunks_ingestion_run_id_fkey"
  FOREIGN KEY ("ingestion_run_id") REFERENCES "legal_ingestion_runs"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Lexical search
--
-- PostgreSQL ships no Arabic dictionary, and stemming Arabic with a Latin one
-- would be worse than not stemming at all. The `simple` configuration tokenises
-- and lower-cases without stemming, which is the correct behaviour against text
-- the ingestion pipeline has already normalized (diacritics, alef and ya
-- variants, tatweel, Arabic-Indic digits, punctuation). The canonical `content`
-- column is untouched by any of this and stays quotable verbatim.
-- ---------------------------------------------------------------------------

ALTER TABLE "legal_chunks"
  ADD COLUMN "search_vector" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce("law_name_ar", '')), 'A') ||
    setweight(to_tsvector('simple', coalesce("article_number", '')), 'A') ||
    setweight(to_tsvector('simple', coalesce("article_title", '')), 'B') ||
    setweight(to_tsvector('simple', coalesce("content_normalized", '')), 'C')
  ) STORED;

CREATE INDEX "legal_chunks_search_vector_idx" ON "legal_chunks" USING GIN ("search_vector");

-- Fuzzy law-name matching for wording that differs from the stored title.
CREATE INDEX "legal_chunks_law_name_ar_trgm_idx"
  ON "legal_chunks" USING GIN ("law_name_ar" gin_trgm_ops);
CREATE INDEX "legal_code_aliases_alias_normalized_trgm_idx"
  ON "legal_code_aliases" USING GIN ("alias_normalized" gin_trgm_ops);

-- ---------------------------------------------------------------------------
-- Vector search
--
-- Cosine distance, matching how every supported embedding provider normalizes
-- its output. HNSW rather than IVFFlat: the corpus is written rarely and read
-- constantly, and HNSW needs no training pass after a bulk import.
-- ---------------------------------------------------------------------------

CREATE INDEX "legal_chunks_embedding_hnsw_idx"
  ON "legal_chunks" USING hnsw ("embedding" vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- Access control
--
-- Legislation is shared reference data: every cabinet reads the same corpus.
-- A cabinet's own material is not, and the same policy that makes global law
-- readable must make private material invisible across tenants. Reads are
-- granted to `dossier_app`; writes to the global corpus are not, because
-- ingestion runs out of band as the migration role.
-- ---------------------------------------------------------------------------

GRANT SELECT ON "legal_codes", "legal_code_aliases" TO dossier_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "legal_chunks" TO dossier_app;

ALTER TABLE "legal_codes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "legal_codes" FORCE ROW LEVEL SECURITY;
-- Readable by every tenant, writable by none of them. There is no WITH CHECK
-- policy, so an application-role INSERT or UPDATE is refused outright.
CREATE POLICY legal_catalog_read ON "legal_codes" FOR SELECT USING (true);

ALTER TABLE "legal_code_aliases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "legal_code_aliases" FORCE ROW LEVEL SECURITY;
CREATE POLICY legal_catalog_read ON "legal_code_aliases" FOR SELECT USING (true);

ALTER TABLE "legal_chunks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "legal_chunks" FORCE ROW LEVEL SECURITY;

-- Read: shared law, plus this cabinet's own material and nothing else.
CREATE POLICY legal_chunk_read ON "legal_chunks" FOR SELECT
  USING (
    "knowledge_domain" = 'LEGAL_GLOBAL'
    OR "cabinet_id" = app_current_cabinet_id()
  );

-- Write: private material for the active cabinet only. A tenant connection can
-- never insert into, amend, or delete from the shared corpus, so one firm
-- cannot alter the law every other firm is answered from.
CREATE POLICY legal_chunk_write ON "legal_chunks" FOR INSERT
  WITH CHECK (
    "knowledge_domain" = 'CABINET_PRIVATE'
    AND "cabinet_id" = app_current_cabinet_id()
  );

CREATE POLICY legal_chunk_update ON "legal_chunks" FOR UPDATE
  USING (
    "knowledge_domain" = 'CABINET_PRIVATE'
    AND "cabinet_id" = app_current_cabinet_id()
  )
  WITH CHECK (
    "knowledge_domain" = 'CABINET_PRIVATE'
    AND "cabinet_id" = app_current_cabinet_id()
  );

CREATE POLICY legal_chunk_delete ON "legal_chunks" FOR DELETE
  USING (
    "knowledge_domain" = 'CABINET_PRIVATE'
    AND "cabinet_id" = app_current_cabinet_id()
  );
