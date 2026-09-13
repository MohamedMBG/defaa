# Legal Assistant Setup

The `/legal-assistant` route answers two different kinds of question with two
different back-ends, and they are set up separately.

## 1. Product-use guidance — `POST /api/v1/assistant/chat`

Explains how to use the application. Nothing legal is at stake, so it is a
direct Groq call with no retrieval.

```sh
# .env
GROQ_API_KEY=…              # https://console.groq.com
GROQ_MODEL=openai/gpt-oss-20b
```

The key stays server-side. Requests are rate-limited per membership, carry no
dossier, client, or document context, and are audited without prompt or reply
text.

## 2. Moroccan legal answers — `POST /api/v1/legal/ask`

Answered from the stored legal corpus, not from the model's memory. This needs
PostgreSQL with pgvector, an ingested corpus, and — optionally — an embedding
provider.

**Setup, ingestion, configuration, provenance rules, and how to add or amend a
law are documented in
[`architecture/moroccan-legal-knowledge-base.md`](architecture/moroccan-legal-knowledge-base.md).**
See also [ADR 0016](architecture/decisions/0016-retrieval-grounded-moroccan-legal-answers.md)
for why the database rather than the model is the source of truth, and
[`legal-data/README.md`](../legal-data/README.md) for the source-file format.

Minimum to get it running locally:

```sh
pnpm infra:up                 # PostgreSQL with pgvector
pnpm db:migrate
pnpm legal:verify             # validate legal-data/ without writing
pnpm legal:ingest             # import the catalog and any source documents
```

`legal-data/legislation/` ships empty. Until official texts are placed there and
imported, every legal question correctly answers that the knowledge base does
not contain sufficient verified references — which is the intended behaviour of
an empty corpus, not a misconfiguration.
