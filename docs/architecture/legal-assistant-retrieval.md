# Legal Assistant Retrieval and Answer Safety

Status: implemented local deterministic pipeline; semantic/vector retrieval and
LLM generation remain future integrations.

## Current end-to-end flow

The `/legal-assistant` route calls `generateLegalAnswer()` in
`apps/web/src/lib/legal-assistant.ts`:

1. The original Arabic question is preserved for display. `normalizeArabic()`
   creates a matching-only form: NFKC, lower case, Alef variants (`أ`, `إ`,
   `آ`, `ٱ`, `ا`), Ya/Alef Maqsura (`ي`, `ى`), Taa Marbuta/Haa (`ة`, `ه`),
   diacritics, tatweel, Arabic-Indic and Persian numerals, punctuation, and
   whitespace are normalized.
2. `analyzeLegalQuery()` classifies intent and one or more legal domains. It
   recognizes contract validity, debt recovery, appeal deadlines, auction
   increases, source lookup, and a general legal question. Domain signals are
   ranking features, not an exclusive filter.
3. Query rewriting is deterministic concept expansion. For example, an
   acknowledgment of debt expands to debt proof, maturity, notice, order for
   payment, payment action, and enforcement terms. Contract validity and appeal
   deadline questions have their own expansions.
4. `retrieveLegalSources()` scores the current verified source index using title,
   keyword, summary/answer, phrase, law-number, and domain evidence. There is
   currently no embedding generation, vector store, full-text database, or
   external reranker in this repository. The score is therefore an explicit
   lexical baseline rather than a claimed hybrid search implementation.
5. Metadata gates require Moroccan jurisdiction and exclude a source whose
   effective date is after an event date extracted from the question. A domain
   mismatch is rejected even when a few words overlap. Relevant results need
   positive evidence and a score of at least `5`; confidence is `high` at `12`,
   `medium` at `7`, and `low` otherwise.
6. Only `relevantHits` become citation cards or answer context. Rejected hits
   remain available in the internal retrieval result for deterministic tests and
   diagnostics, never for answer generation.
7. `generateLegalAnswer()` uses a source's verified answer only when its source
   passed relevance and metadata gates. Otherwise it returns a bounded,
   intent-specific fallback: debt questions receive the material facts to
   verify; deadline questions do not receive an invented date; missing contract
   provisions produce a precise knowledge gap rather than unrelated procedure.
8. The final validator rejects empty answers, non-Moroccan or future-effective
   citations, omitted retrieved citations, auction material in contract answers,
   and an asserted deadline when the question lacks the required facts. A failed
   validation returns a no-source safety response.

## Source and citation contract

Every indexed source carries its title, law number, source type, Moroccan
jurisdiction, publication information, official URL, legal domains, and optional
effective dates/article numbers. The display card preserves this metadata. A
source is not a citation merely because it was retrieved: it must pass the
relevance gate and appear in the generated answer's source set.

Official legislation is preferred. Jurisprudence, administrative guidance, and
commentary are separate source types and must not be presented as legislation.
The current starter index is intentionally incomplete; it does not contain a
verified Code of Obligations and Contracts contract-validity passage, a debt
recovery passage, or a sufficiently detailed appeal-deadline passage.

## Future retrieval integration

When a vector/full-text service is introduced, it must implement the same
`QueryAnalysis`, `RetrievalHit`, metadata gates, and final validation contracts.
Semantic candidates must be fused with keyword candidates, reranked with domain
and source metadata, and then passed through the same relevance threshold. An
embedding score alone is never sufficient evidence. Effective dates must be
compared with the event/rule date, and a missing source must remain a precise
knowledge gap.

## Tests

`apps/web/src/lib/legal-assistant.test.ts` covers normalization, classification,
concept-aware retrieval, domain mismatch rejection, future-effective exclusion,
the three reported questions, safe fallbacks, and unrelated-query gaps. These
tests assert pipeline objects and safety properties rather than snapshots of
LLM prose.
