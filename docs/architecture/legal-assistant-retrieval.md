# Legal Assistant Retrieval and Answer Safety

Status: superseded. Retrieval, relevance, and citation validation now live in
the backend and run against the stored Moroccan legal corpus.

**See [`moroccan-legal-knowledge-base.md`](moroccan-legal-knowledge-base.md) and
[ADR 0016](decisions/0016-retrieval-grounded-moroccan-legal-answers.md).**

## What this document used to describe

A deterministic pipeline in `apps/web/src/lib/legal-assistant.ts`: a small
hard-coded index of Moroccan legal sources, lexical scoring over it, metadata
gates, and a bounded fallback answer when nothing matched. It was explicit that
there was no embedding, no vector store, no full-text database, and no external
reranker — the score was "an explicit lexical baseline rather than a claimed
hybrid search implementation" — and it set out what a future retrieval
integration would have to preserve.

## What replaced it, and why

That index is removed. It was a copy of Moroccan law shipped in a JavaScript
bundle and maintained separately from everything else, which could only ever
disagree with the corpus in the database. Two sources of truth for the law, with
no way for a reader to tell which one answered, is worse than one incomplete
source.

The contracts it defined were kept, and every one of them is now enforced
server-side against stored law:

| Old contract                                                     | Where it lives now                                                                                   |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Arabic normalization for matching only, canonical text preserved | `arabic-text.ts`; `content` vs `content_normalized` columns                                          |
| Query analysis and reference detection                           | `legal-reference.parser.ts`, with a database-backed alias catalog                                    |
| Semantic candidates fused with keyword candidates                | `legal-chunk.repository.ts` — exact, `to_tsquery`, pgvector                                          |
| Reranked with domain and source metadata                         | `legal-reranker.ts` — rank fusion plus authority, currency, and overlap features                     |
| An embedding score alone is never sufficient evidence            | `legal-relevance.ts` — a vector-only match with no shared vocabulary is rejected                     |
| Effective dates compared against the event date                  | `effective_from` / `effective_until` filters, `asOfDate` on the API                                  |
| A missing source is a precise knowledge gap, not a nearby answer | Insufficient-sources response; a cited article the corpus lacks is never answered with its neighbour |
| Official legislation preferred over commentary                   | `authority_level` and `LEGAL_AUTHORITY_WEIGHT`                                                       |
| A source is not a citation merely because it was retrieved       | Citations come only from passages that passed relevance _and_ were cited by handle                   |

Two things the old pipeline could not do are now possible: the answer text is
written by a model rather than assembled from templates, and it is safe to let
it be, because the model can cite only opaque handles for passages it was
actually given.

`apps/web/src/lib/legal-assistant.ts` still exists, reduced to the routing
decision between product help and the legal knowledge base. That is a UI concern
and belongs in the browser.
