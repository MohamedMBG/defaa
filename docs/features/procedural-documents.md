# Unified notification and enforcement requests

**طلبات التبليغ والتنفيذ** are internal cabinet requests. A lawyer can start the
same workflow from either `/procedural-documents` or a dossier's Documents tab.
The workflow begins with one of three request types:

- `notification` — طلب تبليغ
- `enforcement` — طلب تنفيذ
- `notification_and_enforcement` — طلب تبليغ وتنفيذ

The first templates are:

- `SERVICE_ORDINARY_COPY_REQUEST` — طلب سحب نسخة تبليغية
- `ENFORCEMENT_EXECUTORY_COPY_REQUEST` — طلب سحب نسخة تنفيذية
- `SERVICE_AND_EXECUTORY_COPY_REQUEST` — طلب سحب نسخة تبليغية وتنفيذية

These are deterministic legal requests. Wording is owned by the versioned
template registry in `apps/api/src/procedural-documents/procedural-template.registry.ts`;
the assistant is not called to compose the official text. A generated request
stores the rendered body, template code/version, resolved fields, provenance,
overrides, and legal-basis snapshot, so later template changes do not rewrite
history.

## Workflow

From a dossier, a member with `procedural_document.view` and
`procedural_document.create` opens **الوثائق → إنشاء طلب**, chooses the request
type, reviews the dossier-backed values, fills only the gaps, and saves a draft.
From the sidebar, the member opens **التبليغ والتنفيذ → طلب جديد**, chooses the
type, searches the server-side dossier selector by internal reference, client or
party name, title, court, or tribunal reference, and then enters the same form.
After the dossier is known, both paths use the same preparation endpoint,
`ProceduralDocumentWorkspace`, validation, persistence, and PDF/DOCX generation.

The server validates the dossier, court, decision, references, selected parties,
and Moroccan-facing dates before creating the row. A draft can be edited by a
member with `procedural_document.update`, approved with
`procedural_document.finalize`, and exported or printed with
`procedural_document.export`.

Preparation returns the firm's client separately from the other case parties.
Existing court, client, party, address, dossier-reference, decision, and linked
document metadata are shown for review; only required values missing from the
dossier are requested. A selected judgment, decision, or order document supplies
its available type, number, date, and source metadata.

When the dossier has one recorded judicial decision it is selected automatically.
When it has several, the form requires the lawyer to choose one; if no decision
has been recorded, the three decision fields remain editable so the lawyer can
complete the request manually without inventing a database record.

For request templates, the applicant name, address, province, and national ID start
from the dossier's firm client when those facts exist. They are ordinary editable
document overrides, so correcting the request does not rewrite the client or
dossier record. While an override is being typed, the previous preparation stays
visible until the server's debounced validation completes; the form does not
replace itself with a loading screen for each keystroke.

The preview is an A4 RTL paper representation. PDF output uses the embedded
Amiri font and a dedicated registry-copy layout; Word output is an editable
DOCX with RTL paragraphs, Arabic page fields, A4 sizing, margins, and the same
version-frozen body text. Export endpoints audit the action and apply the same
dossier-access resolver as every other read.

## API and data

The module is `apps/api/src/procedural-documents/procedural-document.module.ts`.
The controller exposes guarded routes for listing templates, preparing a draft,
listing and reading dossier requests, generating a draft, editing/approving it,
and downloading PDF/DOCX. The service owns data collection, validation,
rendering, persistence, audit events, and tenant scoping.

Creator names in history are resolved after the tenant-scoped document query.
The tenant database role can read the membership id attached to a request but
cannot read the global `users` table; this keeps the save/list path compatible
with row-level security while retaining the creator label.

The existing additive Prisma migration
`20260913000000_procedural_documents` supplies the `ProceduralDocument` history
record and the decision/procedure fields used by the registry. No additional
migration is required for the copy-request workflow. Apply that pending
migration through the normal deployment runbook before enabling the routes in a
database that does not yet contain these tables.

## Security and privacy

Every service method checks the signed-in member's permission and cabinet scope,
then resolves dossier access. A denied dossier is treated as not found and is
absent from counts and lists. Field overrides are scoped to one generated
document and never update a party or dossier record. Export actions are audited;
PDF/DOCX metadata contains only a generic document title.

## Compatibility

The older `/notification-files` and `/enforcement-files` screens and APIs remain
available for existing internal records and workflows. They are not separate
sidebar entries anymore: the unified page lists those legacy records alongside
`ProceduralDocument` requests. Their existing permissions, audit events, and
Arabic PDF/Word exports are unchanged.

## Adding a template

Add a new versioned registry entry with a stable code, Arabic title, controlled
field list, legal-basis citations, and a renderer that accepts `TemplateValues`.
Keep the previous entry inactive with its effective dates. Do not put executable
HTML or user-provided code in the database. Add wording, validation, PDF/DOCX,
and permission tests before exposing the template in the UI.

## Verification boundary

Unit and renderer tests verify Arabic wording, adaptive حكم/قرار/أمر labels,
date validation, single-page A4 PDF output, bidi-safe references, and valid DOCX
packages. The development runtime used for this change does not include
LibreOffice, so a rendered Word screenshot still needs to be checked in a
LibreOffice or Microsoft Word environment during deployment acceptance.
