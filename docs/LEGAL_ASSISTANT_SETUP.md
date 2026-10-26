# Legal Assistant Setup

The `/legal-assistant` route has two explicit modes so a legal question cannot
be misrouted by a keyword guess. Legal research uses the stored Moroccan-law
corpus; product guidance explains how to use the application.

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
PostgreSQL with pgvector, an ingested corpus, and a Groq API key. Semantic
retrieval additionally needs an embedding provider; exact references and full
text search work without one.

The legal mode analyzes only the facts the lawyer supplies, cites retrieved
provisions, and proposes next steps or facts to verify. Up to six prior turns
are sent to help understand follow-up questions; previous assistant answers are
context only and are never treated as legal evidence. The system does not read
stored dossiers, create tasks, change dates, or submit documents.

**Setup, ingestion, configuration, provenance rules, and how to add or amend a
law are documented in
[`architecture/moroccan-legal-knowledge-base.md`](architecture/moroccan-legal-knowledge-base.md).**
See also [ADR 0016](architecture/decisions/0016-retrieval-grounded-moroccan-legal-answers.md)
for why the database rather than the model is the source of truth, and
[`legal-data/README.md`](../legal-data/README.md) for the source-file format.
See [legal assistant data handling](security/legal-assistant-data.md) for what
the model provider receives and what the application retains.

Minimum to get it running locally:

```sh
pnpm infra:up                 # PostgreSQL with pgvector
pnpm db:migrate
pnpm legal:verify             # validate legal-data/ without writing
pnpm legal:ingest             # import the catalog and any source documents
```

The current source tree contains eleven importable texts: `DOC`, `CPC`, `BAIL_COM`,
`BAIL_HAB`, `CCOM`, `DECREE_2_22_92`, `DR`, `HUISSIER`, `LAW_88_17`, `MOUDAWANA`, and `OJ`. `CCOM`
covers the commercial register only, not the whole Trade Code. Run `pnpm legal:verify` to
check the files and `pnpm legal:ingest` to load them into the local database.
All eleven manifests are `IMPORTED_UNVERIFIED`: they came from official sources,
but their transcription has not been checked article by article. The interface
shows that state beside every citation. A law without stored passages still
returns an explicit coverage gap.

The current configuration uses `EMBEDDING_PROVIDER=none`, so legal questions
use deterministic reference lookup and full-text retrieval. Configure an
embedding provider for semantic search; see the knowledge-base runbook for
supported providers and corpus reindexing.

### Importing the deployed corpus

The API runtime image includes the reviewed `legal-data/` source directory, but
does not import it during normal startup. An operator must review the source
status and run the import out of band with the database migration role. From
the API container's working directory (`/repo/apps/api`), run:

```sh
node dist/legal-knowledge/legal-cli.js verify
node dist/legal-knowledge/legal-cli.js ingest
```

The first command writes nothing. The second is idempotent and records an
ingestion run; it imports only the source text shipped in that exact image.
Do not load test fixtures or unreviewed material into a cabinet deployment.
