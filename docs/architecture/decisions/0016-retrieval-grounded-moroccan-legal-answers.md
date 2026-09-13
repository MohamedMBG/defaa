# ADR 0016: Ground Moroccan legal answers in a stored corpus, not in model memory

- Status: Accepted
- Date: 2026-09-01
- Supersedes: ADR 0015 (external legal research restricted to official sources)

## Context

ADR 0015 let the assistant answer Moroccan legal questions by asking a Groq
model and constraining where it searched. Two problems became clear in use.

The first is that a model asked about «الفصل 230» produces an article number, a
law title, and a summary whether or not it remembers the text. The output is
fluent and plausible, and a lawyer cannot tell a recalled article from an
invented one without looking it up — which is the work the assistant was
supposed to save.

The second is that the citations were reconstructed from the model's own prose.
The implementation regex-matched patterns like «الفصل 479» out of the answer and
attached a portal home page to each match. A source card built that way asserts
provenance the system never had: the URL was a constant, and the article number
came from the same text whose accuracy was in question.

Meanwhile the browser carried a second, hard-coded index of Moroccan sources
with its own retrieval and answer generation — a copy of the law shipped in a
JavaScript bundle, maintained separately from anything else.

## Decision

Moroccan law is stored in the database, and that store is the source of truth.
The model explains what it is given and cites nothing else.

1. **A corpus with provenance.** `legal_chunks` holds passages — normally one
   article each — with the publisher, the source URL, whether the publisher is
   official, whether a person has verified the transcription, the version, and
   the dates between which the text applied. `legal_codes` and
   `legal_code_aliases` hold the canonical laws and every wording that resolves
   to one.

2. **Versioning, never overwriting.** An amendment is a new version; the
   superseded row keeps its text and is marked no longer current. A dispute is
   governed by the law as it stood when the facts happened, and destroying that
   wording would make the argument unanswerable.

3. **Deterministic citation resolution before search.** «الفصل 230 من ق.ل.ع» is
   parsed to a law and an article number by a parser, not an embedding. The most
   similar passage to الفصل 230 is very often الفصل 231.

4. **Hybrid retrieval, then reranking.** Exact reference, PostgreSQL full-text,
   and pgvector similarity run independently and are fused by rank rather than
   by score. Semantic similarity is the weakest voice, not the loudest.

5. **Relevance validation before generation.** Several signals decide whether
   the corpus actually answers the question. A cited article the corpus does not
   hold, or a set that matched on embedding similarity alone with no shared
   vocabulary, yields a professional statement that the knowledge base does not
   cover the question — never the nearest available article.

6. **Opaque citation handles.** Each passage is labelled `SOURCE_n`. The model
   may cite only those. A handle carries no information, so there is no way to
   fabricate a valid-looking citation, and every field on a citation card is
   read from the database row after the model has finished. An answer whose
   citations all fail to resolve is withheld.

7. **Ingestion from reviewed files.** `legal-data/` holds the source documents
   and their manifests; `pnpm legal:ingest` imports them idempotently. Nothing
   enters the corpus that a person did not put there. A missing article stays
   missing.

8. **Separate embedding provider.** Groq has no embeddings API, and the corpus
   is embedded once and queried forever, so the embedding model sits behind an
   `EmbeddingProvider` interface with its own configuration. `none` is
   supported: retrieval degrades to exact-reference and lexical matching rather
   than failing.

9. **Two corpora, isolated.** Shared law carries no cabinet and is readable by
   every tenant. A firm's private material is confined to that firm by
   row-level security, and no tenant connection can write the shared corpus.

The browser-side index is removed. Its routing helper remains, because deciding
which back-end answers a question is a UI concern.

`POST /api/v1/assistant/legal-research` is replaced by
`POST /api/v1/legal/ask`. The old route existed only in unreleased work.

## Alternatives considered

- **Keep ADR 0015 and tighten the prompt.** Prompting reduces the rate of
  invented citations; it cannot make them impossible, and a legal assistant that
  is usually right about article numbers is not usable.
- **Vector search alone.** Simpler, and wrong for the most common precise
  question. «الفصل 230» must resolve to article 230, not to what reads like it.
- **Let the model return source metadata in its JSON.** Convenient, and it
  reintroduces exactly the failure being removed: the model would again be the
  origin of the law name and the URL.
- **Keep the browser index as a fallback.** Two independently maintained copies
  of Moroccan law that can disagree, with no way for a reader to tell which one
  answered.
- **Ingest PDFs directly.** Layout extraction drops diacritics, reorders
  bidirectional runs, and merges columns — producing text that reads correctly
  while quoting the law incorrectly.

## Consequences

- The assistant answers only what has been ingested. Coverage is now an
  operational responsibility with a visible cost: `GET /api/v1/legal/codes`
  reports it, and an empty corpus honestly answers nothing.
- PostgreSQL needs pgvector. The local stack moves to `pgvector/pgvector:pg16`;
  a managed deployment must enable the extension.
- Obtaining and verifying official texts is manual work that has to happen
  before the feature is useful in production.
- Answer quality now depends on retrieval, which is inspectable and testable,
  rather than on a model's recall, which is neither.
