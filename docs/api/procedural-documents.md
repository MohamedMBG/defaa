# Procedural document API

All routes are under `/api/v1/procedural-documents` and require an authenticated
cabinet member. The permission named below is checked by the global guard and by
the service. Dossier-scoped operations also run through the dossier access
resolver; inaccessible records return the same not-found shape as an unknown
record.

| Method and path                                | Permission                     | Purpose                                                                                               |
| ---------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `GET /templates?category=SERVICE\|ENFORCEMENT` | `procedural_document.view`     | List active versioned templates, request types, and resolved legal-basis references.                  |
| `POST /prepare`                                | `procedural_document.view`     | Resolve dossier fields, apply per-document overrides, validate, and return a preview without writing. |
| `GET /?dossierId=...`                          | `procedural_document.view`     | List generated requests globally or for one accessible dossier.                                       |
| `GET /:id`                                     | `procedural_document.view`     | Read one generated request and its frozen fields.                                                     |
| `POST /`                                       | `procedural_document.create`   | Persist a validated DRAFT from the reviewed preparation.                                              |
| `PATCH /:id`                                   | `procedural_document.update`   | Edit a draft body or move it through an allowed status transition.                                    |
| `POST /:id/approve`                            | `procedural_document.finalize` | Freeze and approve a draft.                                                                           |
| `GET /:id/pdf`                                 | `procedural_document.export`   | Render and audit an Arabic A4 PDF.                                                                    |
| `GET /:id/docx`                                | `procedural_document.export`   | Render and audit an editable Arabic RTL DOCX.                                                         |

`POST /prepare` and `POST /` accept the same dossier, template, decision/client
selection, target-party selection, and bounded `overrides` shape. The template
registry maps each template to `notification`, `enforcement`, or
`notification_and_enforcement`; the client uses that value to present the three
request choices without creating a second request model. Generation additionally
accepts `acknowledgeWarnings`; blocking issues always refuse the request. Error
responses use the API problem-details envelope, while Arabic field messages are
returned in the preparation payload for inline display.

Preparation also returns `partyOptions` with the firm's client marked separately
from the other case parties, and recorded dossier decisions as
`decisionOptions`. One decision is selected automatically; multiple decisions
require `decisionId` in the next request. A request form may still supply the
decision type, number, and date as explicit manual overrides when the dossier has
no decision row. Selected decision options include linked source-document
metadata when available.

The unified sidebar's dossier step calls the tenant-scoped dossier list endpoint
with a debounced `search` and bounded `pageSize`; it does not load an unfiltered
dropdown. Dossier search covers internal references, titles, tribunal references,
courts, the firm's client party, and other case-party names.

The API never accepts an arbitrary template body. Template wording is selected
by a server-side registry entry and the generated row stores its code/version,
body snapshot, fields, and legal basis at creation time.
