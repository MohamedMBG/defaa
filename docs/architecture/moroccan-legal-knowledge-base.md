# Moroccan Legal Knowledge Base

Status: implemented. Retrieval-augmented Moroccan legal answering, grounded in a
stored corpus with verifiable citations.

## The rule this is built around

**The database is the source of truth for Moroccan law. Groq is not.**

A language model asked about «الفصل 230» will produce an article number, a law
title, and a confident summary whether or not it remembers the text correctly.
The result is fluent, plausible, and unverifiable — the worst possible output
for a lawyer, who will either act on it or spend longer checking it than writing
it themselves.

So the model is never asked to recall Moroccan law. It receives the passages the
retriever selected, labelled with opaque handles, and it reasons, explains, and
summarises over those. If the corpus cannot support an answer, the system says
so. It never closes the gap by inventing an article.

## End-to-end flow

```
question
  │
  ├─ 1. reference detection      deterministic parser: «الفصل 230 من ق.ل.ع» → {DOC, 230}
  ├─ 2. embedding                question → vector (skipped when no provider)
  │
  ├─ 3. hybrid retrieval         one tenant transaction, three strategies:
  │        exact                   article_key + law_code lookup
  │        lexical                 to_tsquery over the generated tsvector
  │        vector                  pgvector cosine nearest neighbours
  │        (+ trigram law-name match when a law is named but unresolved)
  │
  ├─ 4. reranking                rank fusion + features → one ordered set
  ├─ 5. relevance validation     is this evidence, or just the nearest thing?
  │        └─ insufficient ──────► professional "not covered" answer, no model call
  │
  ├─ 5b. stored provision        question asked for a numbered text by reference:
  │        └─ answer is the stored wording, quoted whole, no model call
  │
  ├─ 6. grounded generation      Groq sees SOURCE_1…SOURCE_n and nothing else
  ├─ 7. citation validation      every handle resolved against the supplied set
  │        └─ none valid ────────► insufficient-sources answer
  │
  └─ 8. structured response      answer + citations resolved from database rows
```

Step 5b is the difference between «أعطني نص الفصل 230 من ق.ل.ع» and «ما هي
القوة الملزمة للعقد؟». The first names a provision, so the answer is that
provision: the stored wording is returned verbatim with its source line, and no
model is asked to reproduce law it half-remembers. The second is research, and
research is what steps 6 and 7 are for.

Steps 5 and 7 are the two places an answer gets withheld. Both return the same
professional Arabic response about corpus coverage — never an internal
diagnostic, because a lawyer can act on "the knowledge base does not cover this"
and cannot act on a failed similarity threshold.

## Where the code lives

| File                                          | Role                                                       |
| --------------------------------------------- | ---------------------------------------------------------- |
| `apps/api/src/legal-knowledge/arabic-text.ts` | Arabic normalization, search-only                          |
| `legal-reference.parser.ts`                   | Deterministic citation detection and alias resolution      |
| `legal-catalog.service.ts`                    | Canonical law catalog, cached alias resolver               |
| `embedding.provider.ts`                       | `EmbeddingProvider` abstraction + openai/cohere/jina/local |
| `legal-chunk.repository.ts`                   | The three retrieval SQL strategies                         |
| `legal-reranker.ts`                           | `LegalReranker` — deterministic rank fusion and features   |
| `legal-relevance.ts`                          | Sufficiency decision and the insufficient-sources answer   |
| `legal-citation.validator.ts`                 | `SOURCE_n` handles in, verified citations out              |
| `legal-answer.service.ts`                     | Groq prompt, structured output, schema validation          |
| `legal-document.parser.ts`                    | Article-boundary splitting                                 |
| `legal-ingestion.service.ts`                  | Idempotent import from `legal-data/`                       |
| `legal-cli.ts`                                | `legal:ingest` / `legal:reindex` / `legal:verify`          |
| `legal-knowledge.controller.ts`               | `POST /legal/ask`, `GET /legal/codes`                      |

Frontend: `apps/web/src/lib/api/legal.ts`,
`apps/web/src/components/legal-citations.tsx`,
`apps/web/src/hooks/use-legal-assistant.ts`.

Wire contract: `packages/contracts/src/legal-knowledge.ts`.

## Database

Migration `20260901000000_legal_knowledge_base`.

| Table                  | Holds                                                     |
| ---------------------- | --------------------------------------------------------- |
| `legal_codes`          | Canonical laws: internal code, titles, official publisher |
| `legal_code_aliases`   | Every wording that resolves to a law; unique per alias    |
| `legal_chunks`         | Retrievable passages, normally one article each           |
| `legal_ingestion_runs` | One row per import, for auditing a batch                  |

### pgvector

The local stack uses `pgvector/pgvector:pg16`. A managed provider must have the
extension available before the migration runs; the migration issues
`CREATE EXTENSION IF NOT EXISTS vector`, which needs the same privileges
migrations already hold.

`legal_chunks.embedding` is `vector(1024)` with an HNSW cosine index. The width
is fixed because pgvector cannot index an unsized column — **changing the
embedding model to one with a different width requires a new migration and a
full re-embed**, which is why `EMBEDDING_DIMENSIONS` is validated against the
selected model at startup.

### Lexical search

PostgreSQL ships no Arabic dictionary, and stemming Arabic with a Latin one is
worse than not stemming. `search_vector` is a generated column built with the
`simple` configuration over `content_normalized`, weighted so a law name and an
article number outrank body text.

`content` is the canonical wording and is never normalized. That separation is
the difference between a forgiving search index and a quotation that does not
match what the official source printed.

### Versioning

A row is never overwritten when the law changes. An amendment is imported as the
next `version` for the same (scope, law, article); the superseded row keeps its
text with `is_current = false` and an `effective_until` date.

Retrieval prefers current text. `POST /legal/ask` accepts `includeHistorical`
and `asOfDate` for the case that actually matters: a dispute governed by the law
as it stood when the facts happened.

The legal assistant can send up to six prior chat turns with a follow-up. The
last user turn is included in retrieval so a short question can resolve the
provision under discussion; the current message alone controls whether the
assistant quotes a provision verbatim. Prior assistant text is passed to the
answer model only as conversation context and never as legal evidence. Every
legal claim in the response must cite handles resolved against passages
retrieved for the current request.

### Tenant isolation

Two corpora share one table, separated by `knowledge_domain`:

- `LEGAL_GLOBAL` — shared law. No cabinet. Readable by every tenant.
- `CABINET_PRIVATE` — one firm's own material. Confined to that cabinet.

Enforced by row-level security, not by an application filter. The read policy
admits global rows plus the active cabinet's own; every write policy admits
`CABINET_PRIVATE` rows for the active cabinet only, so **no signed-in user of
any firm can alter the law another firm is answered from**. A check constraint
makes the domain/cabinet pairing impossible to get wrong. Ingestion of the
shared corpus runs out of band as the migration role.

## Configuration

| Variable                       | Default               | Purpose                                                 |
| ------------------------------ | --------------------- | ------------------------------------------------------- |
| `GROQ_API_KEY`                 | —                     | Answer generation. Server-side only.                    |
| `LEGAL_RESEARCH_ENABLED`       | `false`               | Master switch for legal answering                       |
| `LEGAL_RESEARCH_MODEL`         | `openai/gpt-oss-120b` | Model that writes the answer                            |
| `EMBEDDING_PROVIDER`           | `none`                | `none` / `deterministic` / `openai` / `cohere` / `jina` |
| `EMBEDDING_MODEL`              | provider default      | Must have a documented width                            |
| `EMBEDDING_API_KEY`            | —                     | Required for a hosted provider                          |
| `EMBEDDING_BASE_URL`           | —                     | Self-hosted or proxied endpoint                         |
| `EMBEDDING_DIMENSIONS`         | `1024`                | Must match the column width                             |
| `LEGAL_RETRIEVAL_CANDIDATES`   | `24`                  | Candidates per strategy before reranking                |
| `LEGAL_RETRIEVAL_CONTEXT_SIZE` | `8`                   | Passages sent to the model                              |
| `LEGAL_RELEVANCE_MIN_SCORE`    | `0.32`                | Floor for counting as evidence                          |
| `LEGAL_ALLOW_TEST_FIXTURES`    | `false`               | Refused in production                                   |

### Choosing an embedding provider

Groq offers no embeddings API, so this is a separate provider behind the
`EmbeddingProvider` interface.

- **`none`** is a supported production state. Retrieval falls back to
  exact-reference and lexical matching: an explicit citation still resolves
  perfectly, and a paraphrased question has lower recall. Nothing returns a
  wrong answer.
- **`cohere` / `jina`** emit 1024 dimensions natively — a drop-in match for the
  column, and both are genuinely multilingual, which matters for Arabic.
- **`openai`** emits 1536 but `text-embedding-3-*` accept a `dimensions`
  parameter, so the provider requests 1024 rather than truncating locally.
- **`deterministic`** is a local hashing stub for tests. It captures token
  overlap and nothing semantic; production configuration refuses it.

Startup logs `legal.embedding.ready` or `legal.embedding.disabled` so which
strategies a deployment actually has is visible rather than inferred.

## Ingestion

Source files live in `legal-data/` — see `legal-data/README.md` for the manifest
format, provenance rules, and how to add or amend a law.

```sh
pnpm legal:verify              # parse and validate, write nothing
pnpm legal:ingest              # import or update everything
pnpm legal:ingest -- --law DOC # restrict to one code
pnpm legal:reindex             # re-embed after an embedding-model change
```

Each run reports documents processed, articles created, articles updated,
duplicates skipped, embeddings generated, and errors.

**Idempotent.** Keyed on (scope, law, article, version, part) with a content
hash, so a second run updates what changed and skips the rest. Re-running is a
routine operation, not a risk.

The pipeline: load → normalize encoding → normalize Arabic (search form only) →
identify the law from the catalog → split on article headings → subdivide long
articles at paragraph boundaries → hash → upsert → retire earlier versions →
embed → record the run.

Chunking is article-based because a Moroccan code is already divided into the
units lawyers cite. A fixed-size window cuts across those boundaries and
produces passages that are neither quotable nor citable.

PDF is not an accepted source format. Layout extraction drops diacritics,
reorders bidirectional runs, and merges columns — producing text that reads
correctly while quoting the law incorrectly.

### Official-source acquisition and review

`legal-data/sources.json` records exact official Adala files separately from
the canonical corpus. `pnpm legal:fetch -- --law CODE` downloads a registered
file, checks article-number coverage and known Unicode extraction defects, and
writes only to ignored `legal-data/.staging/`. It never writes to
`legal-data/legislation/`; promotion remains a human comparison against the
official PDF followed by `pnpm legal:verify`.

Current source-tree status (22 October 2026):

- the catalog has 19 law entries and eleven texts are present under
  `legal-data/legislation/`: DOC, CPC, BAIL_COM, BAIL_HAB, CCOM,
  DECREE_2_22_92, DR, HUISSIER, LAW_88_17, MOUDAWANA, and OJ. CCOM holds only the commercial-register
  chapter (articles 27–78, including 1-42), not the complete Trade Code;
  LAW_88_17 holds articles 1–12 on electronic company creation and subsequent
  register entries. Decree 2.22.92 holds articles 1–23; article 21 makes
  electronic registration gradual by court. The court-specific rollout decisions
  and other implementing rules are not in the corpus;
- `pnpm legal:verify` parses all eleven documents with no reported errors;
- all eleven manifests remain `IMPORTED_UNVERIFIED`. The source publisher is
  official, but format validation and ingestion do not verify transcription
  fidelity, completeness, or current legal effect;
- the legal assistant can retrieve from these texts and marks their citations
  unverified. Codes with no imported text return a coverage gap. Jurisprudence
  remains empty.

The earlier PDF acquisition audit found Arabic character-order corruption in
some extracted candidates. A structurally valid file is not proof of accurate
legal wording; do not set `OFFICIAL_VERIFIED` until a person has compared the
stored transcription with the official publication.

The 2026 Civil Procedure Code (law 58.25) is registered with its 23 February
2026 Official Gazette publication date and 23 August 2026 effective date. The
superseded consolidated 1974 code has not been imported as a historical version:
a 2022 consolidated snapshot is not a truthful representation of every earlier
amendment period.

Law 53.95 establishing commercial courts is retained as inactive historical
catalog metadata because article 644 of law 58.25 repealed it when the new Civil
Procedure Code entered into force. Its aliases therefore do not resolve as a
current legal code.

## Anti-hallucination

Five independent mechanisms, each closing a different route:

1. **Opaque handles.** The model sees `SOURCE_1`, `SOURCE_2`, … and never a
   database id or a URL. A handle carries no information, so the only way to
   produce a valid citation is to use a passage it was actually given.
2. **Handle resolution.** Every cited handle is looked up in the supplied set.
   `SOURCE_999` resolves to nothing, is dropped, and is stripped from the answer
   text — an unresolvable reference left in a legal answer reads as a citation
   the interface failed to render, which is worse than none.
3. **Zero valid citations means no answer.** An uncited legal explanation is
   exactly the unverifiable output this exists to prevent, so it is replaced by
   the insufficient-sources response.
4. **Metadata from the database.** Law name, article number, publisher, source
   URL, version, and effective dates are read from the stored row after the
   model has finished. A URL the model wrote in its prose cannot become a link.
5. **Schema validation.** Model JSON is parsed against
   `groqLegalAnswerSchema`. A response outside the contract is a provider
   failure, not a partially usable answer.

Plus, before the model is involved at all: a cited article the corpus does not
hold returns insufficient sources rather than the neighbouring article, and a
result set that matched on embedding similarity alone with no shared vocabulary
is treated as a topic neighbourhood rather than evidence.

And a question that names a provision never reaches the model. The stored row is
quoted whole — one version, one source, every chunk of it present and in order —
or nothing is quoted at all. A number the corpus does not hold says so, and says
which of the two things went wrong: the law was not recognised (check the name),
or the law was recognised and the provision is not stored. Neither answer
invents a wording, and neither asks the user to restate what they already wrote.

## API

### `POST /api/v1/legal/ask` — `dossier.view`

```json
{
  "question": "ما الذي ينبغي التحقق منه؟",
  "includeHistorical": false,
  "asOfDate": "2019-06-01",
  "conversation": [
    { "role": "user", "content": "ما أثر الفصل 230؟" },
    { "role": "assistant", "content": "الجواب السابق [1]" }
  ]
}
```

`conversation` is optional and bounded to six prior turns of up to 600
characters each. It is not stored or included in audit records. Questions and
prior turns are sent to the configured answer provider; the interface tells the
lawyer to remove personal and confidential details before asking. The assistant
analyzes only the supplied facts, proposes source-supported work steps, and
does not change dossier records, dates, or tasks.

```json
{
  "answer": "طبقاً لقاعدة القوة الملزمة للعقد … [1]",
  "citations": [
    {
      "id": "…",
      "marker": 1,
      "sourceType": "LEGISLATION",
      "authorityLevel": "LEGISLATION",
      "lawCode": "DOC",
      "lawName": "قانون الالتزامات والعقود",
      "articleNumber": "230",
      "excerpt": "…",
      "sourceName": "الأمانة العامة للحكومة",
      "sourceUrl": "https://…",
      "officialSource": true,
      "verification": "OFFICIAL_VERIFIED",
      "isCurrent": true,
      "version": 1,
      "language": "AR",
      "score": 0.91
    }
  ],
  "grounded": true,
  "insufficientSources": false,
  "confidence": "high",
  "detectedReferences": [{ "referenceType": "article", "articleNumber": "230", "lawCode": "DOC" }]
}
```

Citations are structured data, never markup inside `answer` — metadata parsed
back out of generated prose is metadata the model could have written.
Embeddings and internal scoring features are not exposed.

### `GET /api/v1/legal/codes` — `dossier.view`

The catalog with per-law counts of stored and verified passages, so coverage is
visible rather than inferred from a run of insufficient-source answers.

Both routes read the cabinet and caller from the session only. No request body
may name a cabinet, dossier, or client.

## Provenance

`officialSource` and `verification` are two different claims, deliberately kept
apart:

- `officialSource` — the **publisher** is official (SGG, Adala, the Official
  Bulletin, the Cour de cassation).
- `verification` — the **transcription** has been checked:
  `OFFICIAL_VERIFIED` (checked by a person), `IMPORTED_UNVERIFIED` (the
  default), `TEST_FIXTURE` (excluded from retrieval).

An import is not a verification, so the default is the weaker claim. The
interface shows an unverified badge, and the reranker ranks verified official
text higher.

## Observability

Structured logs via `@defaa/observability`, ids and counts only — never a
question, a passage, or a credential:

- `legal.retrieval.completed` — latency, candidate counts, exact-reference
  count, accepted count, sufficiency, reason, top score, vector availability
- `legal.answer.invalid_citations` — a model cited handles it was not given
- `legal.answer.schema_rejected` / `invalid_json` / `provider_failed`
- `legal.embedding.failed` / `disabled` / `ready`
- `legal.ingestion.completed` / `embedding_failed`

Audit: `assistant.legal_knowledge.answered` with membership id, grounded flag,
citation count, and — when withheld — the internal reason. A legal question can
identify a matter as surely as a dossier number, so neither it nor the answer is
recorded.

## Caching

In-process and bounded, by deliberate choice over shared infrastructure: the
alias catalog for 5 minutes (invalidated by ingestion), and embeddings keyed on
text. Both hold derived values with natural keys, so a cold start costs one
recomputation and nothing more.

## Testing

```sh
pnpm --filter @defaa/api test                      # unit
DATABASE_URL=… pnpm --filter @defaa/api test       # + integration
```

Unit tests cover Arabic normalization, reference parsing and alias ambiguity,
article-boundary chunking, rank fusion, relevance decisions, citation
validation, embedding providers, and grounded generation against a mocked Groq —
including a simulated `SOURCE_999`.

The DB-gated integration suite runs against live PostgreSQL with pgvector and
covers exact-reference priority, semantic retrieval, an article the corpus does
not hold, version preference and historical retrieval, cross-tenant isolation
(including a raw RLS probe and a refused write to the shared corpus), duplicate
ingestion, and fixture exclusion.

Test fixtures live in `apps/api/src/legal-knowledge/__fixtures__/legal-data/`,
outside `legal-data/`, so an ordinary ingest cannot load sample material into a
production corpus.

### Corpus smoke test

`legal-corpus-smoke.ts` is the opt-in end-to-end check for a corpus that has
actually been imported. It boots the real application on an ephemeral port and
drives the real endpoint: it registers a cabinet, logs in, keeps the session
cookie, and asks the same question in every written form a lawyer uses — full
title, short alias, Arabic-Indic digits, catalogue code — plus a provision that
does not exist, a law that does not exist, and two semantic questions. It then
removes `dossier.view` and checks the very next request is refused.

```sh
pnpm --filter @defaa/api build
LEGAL_SMOKE_REPORT=legal-data/.staging/DOC/endpoint-report.json   node --env-file=.env apps/api/dist/legal-knowledge/legal-corpus-smoke.js
```

It refuses to run outside `NODE_ENV=development`, and it writes every question,
strategy count and answer to `LEGAL_SMOKE_REPORT` so the result can be read
rather than trusted. It is not part of `pnpm test`: it needs a populated corpus
and a Groq key, and the provision counts it asserts are the counts of the DOC
import.

## Adding a law

See `legal-data/README.md`. In short: obtain the text from an official source,
optionally prepare a review candidate with `pnpm legal:fetch -- --law CODE`,
compare it against the official source, save the reviewed Markdown or text under
`legal-data/legislation/<CODE>/`, write a manifest with its provenance, add the
code and its aliases to `catalog.json` if new, then run `pnpm legal:verify` and
`pnpm legal:ingest`.

To amend a law, add a new directory with `version: N+1` and the new
`effectiveFrom`. Never edit a version in place: the earlier wording is what
answers a question about earlier facts.
