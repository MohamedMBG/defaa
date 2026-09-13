# Test fixture corpus — NOT production legal data

A miniature `legal-data/` tree used by the automated tests, so the retrieval and
ingestion pipelines can be exercised without a network, an API key, or the real
corpus.

Every manifest here declares `"verification": "TEST_FIXTURE"`. Retrieval
excludes that value unless `LEGAL_ALLOW_TEST_FIXTURES=true`, and the runtime
environment schema refuses that flag in production — so nothing in this
directory can ever reach a lawyer as if it were law.

**This is not the Moroccan legal database.** It contains two articles. Two
articles are enough to prove that an exact citation outranks a semantic match,
that a re-run of ingestion creates no duplicates, and that a question the corpus
does not cover returns the insufficient-sources answer. They are not enough to
answer anything a lawyer would actually ask.

## About the text

`legislation/DOC/obligations.md` reproduces الفصلان 230 و 231 من قانون
الالتزامات والعقود — two of the most widely reproduced provisions in Moroccan
law, chosen because realistic Arabic legal wording is what makes the
normalization and retrieval assertions meaningful.

They are marked `TEST_FIXTURE` rather than `OFFICIAL_VERIFIED` because nobody
has compared this transcription against the official publication. Before either
article is used in production it must be re-imported under
`legal-data/legislation/DOC/` from الأمانة العامة للحكومة and verified by a
person. See `legal-data/README.md`.
