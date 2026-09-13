# ADR 0015: Restrict external legal research to official Moroccan sources

- Status: Superseded by [ADR 0016](0016-retrieval-grounded-moroccan-legal-answers.md)
- Date: 2026-09-01

> Superseded before release. This approach still let the model be the origin of
> an article number and a law title, and rebuilt citations by pattern-matching
> the model's own prose. ADR 0016 makes the stored corpus the source of truth
> and restricts the model to opaque handles for passages it was actually given.

## Context

The internal assistant initially used a small, verified local Moroccan-law
index. It correctly refused questions that could not be supported by that
index, but that made it unable to return even an official reference for many
ordinary legal research questions. The firm needs wider research without
treating generated text as legal advice, leaking dossier information, or
allowing unverified web material into the workspace.

## Decision

Add a server-side `POST /api/v1/assistant/legal-research` capability for
signed-in members with `dossier.view`.

1. The browser calls the route only after the local verified index has no
   source. It never receives a provider key or direct browser-search access.
2. The server uses the separately configured Groq Compound research model with
   a domain allowlist limited to `adala.justice.gov.ma`, `sgg.gov.ma`, and
   `www.sgg.gov.ma`.
3. The service extracts sources only from the provider's executed search tools,
   rechecks that every returned URL is HTTPS and belongs to that allowlist, and
   refuses a response with no verified official source.
4. Requests are bounded, rate-limited per membership, authorized server-side,
   and audited with ids and source count only. Prompts, responses, URLs, and
   result excerpts are not written to the audit log.
5. The service rejects apparent case references, identity numbers, and labelled
   client/contact data before the question leaves the application. It does not
   read any cabinet record, conversation history, or dossier context.
6. The model is instructed to provide general, source-grounded research with
   uncertainty, not a personalised legal opinion, factual inference, deadline
   calculation, procedural recommendation, or a change to a legal record.

The capability is controlled by `LEGAL_RESEARCH_ENABLED` and
`LEGAL_RESEARCH_MODEL`. Disabling the flag immediately stops external research;
the local verified index remains available.

## Alternatives considered

- **Keep only the local index.** Strongest isolation but inadequate coverage
  for a working Moroccan-law research assistant.
- **Allow unrestricted web search.** Broader coverage, but unsuitable for
  legal work because source authority cannot be constrained or verified.
- **Search the official portals directly from the browser.** Would expose the
  user's query outside the server safeguards and lose authorization, audit, and
  rate-limit controls.
- **Ingest all legal material into a local search index first.** A future
  option for stronger privacy and repeatability, but it requires a governed
  acquisition, versioning, and update pipeline that does not yet exist.

## Consequences

- An enabled external research query is sent to the configured provider and may
  incur provider/search costs; users must ask general questions without
  confidential facts.
- Returned source cards are clickable official links, while the generated text
  remains assistance and must be checked by a lawyer against the source.
- The official-only allowlist can omit sources not published on the two portals.
  In that case the system safely reports no verified reference instead of
  widening the search silently.
- Rollback is configuration-only (`LEGAL_RESEARCH_ENABLED=false`) or removal of
  the endpoint/client fallback; no data migration is involved.
