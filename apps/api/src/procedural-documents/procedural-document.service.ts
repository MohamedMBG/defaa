import { createHash, randomUUID } from "node:crypto";

import {
  hasPermission,
  JUDICIAL_DECISION_TYPE_LABELS_AR,
  PARTY_ROLE_LABELS_AR,
  type AuthzSubject,
  type CollectedField,
  type LegalBasisReference,
  type JudicialDecisionType,
  type ProceduralDocumentCategory,
  type ProceduralDocumentGenerate,
  type ProceduralDocumentListQuery,
  type ProceduralDocumentPrepare,
  type ProceduralDocumentRequestType,
  type ProceduralDocumentPreparation,
  type ProceduralDocumentUpdate,
  type ProceduralDocumentView,
  type ProceduralTemplateView,
  type ValidationIssue,
} from "@defaa/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { StorageService } from "../documents/storage.service.js";
import { LegalBasisResolver } from "../legal-knowledge/legal-basis.resolver.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";
import {
  collectFields,
  detectConflicts,
  toTemplateValues,
  type PartyFacts,
  type ProceduralContext,
} from "./procedural-context.js";
import { renderProceduralPdf } from "./procedural-pdf.js";
import { renderProceduralDocx } from "./procedural-docx.js";
import {
  APPROVED_BANNER_AR,
  DRAFT_BANNER_AR,
  findActiveTemplate,
  findTemplateVersion,
  listActiveTemplates,
  type ProceduralTemplate,
} from "./procedural-template.registry.js";
import {
  canGenerate as noBlockingIssues,
  validateProceduralDocument,
} from "./procedural-validation.js";

/**
 * التبليغ والتنفيذ — preparing, generating, approving, and filing procedural
 * requests, and opening the procedure each one belongs to.
 *
 * The invariant that shapes every method here: producing a document is not
 * performing the act it asks for. `generate` writes a request and opens a
 * procedure at REQUESTED; it never writes SERVED, never writes an executed
 * state, and never records a result. Those are separate endpoints that take a
 * fact a person entered.
 */

export interface ProceduralContextInput {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export type PrepareOutcome =
  | { status: "OK"; preparation: ProceduralDocumentPreparation }
  | { status: "NOT_FOUND" }
  | { status: "UNKNOWN_TEMPLATE" };

export type GenerateOutcome =
  | { status: "OK"; documents: ProceduralDocumentView[]; batchId: string | null }
  | { status: "NOT_FOUND" }
  | { status: "UNKNOWN_TEMPLATE" }
  | { status: "BLOCKED"; preparation: ProceduralDocumentPreparation }
  | { status: "UNACKNOWLEDGED_WARNINGS"; preparation: ProceduralDocumentPreparation };

export type DocumentOutcome =
  | { status: "OK"; document: ProceduralDocumentView }
  | { status: "NOT_FOUND" }
  | { status: "INVALID_STATUS"; current: string };

const DOCUMENT_SELECT = {
  id: true,
  dossierId: true,
  category: true,
  templateCode: true,
  templateVersion: true,
  titleAr: true,
  status: true,
  decisionId: true,
  targetPartyId: true,
  clientId: true,
  bodyText: true,
  sourceSnapshot: true,
  documentId: true,
  notificationFileId: true,
  enforcementFileId: true,
  batchId: true,
  approvedAt: true,
  createdAt: true,
  dossier: { select: { internalReference: true, title: true, court: true } },
  client: { select: { party: { select: { displayName: true } } } },
  decision: { select: { number: true, decisionDate: true } },
  targetParty: { select: { displayName: true } },
  // Memberships are tenant-scoped and can be read under `dossier_app`, but the
  // related identity row lives in the global `users` table.  Selecting the user
  // here makes a normal save fail with `permission denied for table users`.
  // Keep the id in the tenant query and resolve the display name afterwards on
  // the base connection (see `createdByNames`).
  generatedByMembership: { select: { userId: true } },
} satisfies Prisma.ProceduralDocumentSelect;

type DocumentRow = Prisma.ProceduralDocumentGetPayload<{ select: typeof DOCUMENT_SELECT }>;

@Injectable()
export class ProceduralDocumentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
    private readonly legalBasis: LegalBasisResolver,
    private readonly storage: StorageService,
  ) {}

  // --- Templates -----------------------------------------------------------

  /**
   * The templates the wizard offers, each with its legal basis resolved against
   * the corpus. A citation the corpus does not hold is returned unresolved so
   * the interface can say the reference is unavailable for checking.
   */
  async listTemplates(
    context: ProceduralContextInput,
    category?: ProceduralDocumentCategory,
  ): Promise<ProceduralTemplateView[]> {
    const templates = listActiveTemplates(category);
    const citations = templates.flatMap((template) =>
      template.legalBasis.map((basis) => ({ lawCode: basis.lawCode, article: basis.article })),
    );
    const resolved = await this.legalBasis.resolve(context.cabinetId, citations);
    let cursor = 0;
    return templates.map((template) => {
      const basis = resolved.slice(cursor, cursor + template.legalBasis.length);
      cursor += template.legalBasis.length;
      return toTemplateView(template, basis);
    });
  }

  // --- Preparation ---------------------------------------------------------

  /**
   * What the request WOULD contain. Writes nothing.
   *
   * This is the review screen's data source: the collected fields with their
   * provenance, the validation issues, the conflicts between records, and — for
   * the parties with nothing blocking — the body as it would be rendered.
   */
  async prepare(
    context: ProceduralContextInput,
    input: ProceduralDocumentPrepare,
  ): Promise<PrepareOutcome> {
    if (!hasPermission(context.actorSubject, "procedural_document.view")) {
      return { status: "NOT_FOUND" };
    }
    const template = findActiveTemplate(input.templateCode);
    if (!template) return { status: "UNKNOWN_TEMPLATE" };

    // `users` is the global identity table and intentionally has no tenant
    // RLS policy or grant to `dossier_app`. Resolve the authenticated user's
    // display name on the base connection, just as SessionIdentityService
    // does, before entering the tenant-scoped transaction.
    const lawyer = await this.prisma.user.findUnique({
      where: { id: context.actorUserId },
      select: { displayName: true },
    });
    if (!lawyer) return { status: "NOT_FOUND" };

    const loaded = await this.prisma.withTenant(context.cabinetId, (tx) =>
      this.loadPreparation(tx, context, template, input, lawyer.displayName),
    );
    if (!loaded) return { status: "NOT_FOUND" };

    const preparation = await this.buildPreparation(context, template, loaded);
    return { status: "OK", preparation };
  }

  // --- Generation ----------------------------------------------------------

  /**
   * Writes the draft(s) and opens the procedure each one belongs to.
   *
   * One document per targeted party for a per-party template, each built from
   * that party's own collected fields — the batch shares nothing but the run
   * identifier, which is what keeps party A's address out of party B's request.
   */
  async generate(
    context: ProceduralContextInput,
    input: ProceduralDocumentGenerate,
  ): Promise<GenerateOutcome> {
    if (!hasPermission(context.actorSubject, "procedural_document.create")) {
      return { status: "NOT_FOUND" };
    }
    const template = findActiveTemplate(input.templateCode);
    if (!template) return { status: "UNKNOWN_TEMPLATE" };

    // See prepare(): identity lookup must stay outside the tenant transaction
    // because the application role cannot read the global users table.
    const lawyer = await this.prisma.user.findUnique({
      where: { id: context.actorUserId },
      select: { displayName: true },
    });
    if (!lawyer) return { status: "NOT_FOUND" };

    const loaded = await this.prisma.withTenant(context.cabinetId, (tx) =>
      this.loadPreparation(tx, context, template, input, lawyer.displayName),
    );
    if (!loaded) return { status: "NOT_FOUND" };

    const preparation = await this.buildPreparation(context, template, loaded);
    if (!preparation.canGenerate) return { status: "BLOCKED", preparation };
    const hasWarnings = preparation.perParty.some((entry) =>
      entry.issues.some((issue) => issue.severity === "WARNING"),
    );
    if (hasWarnings && !input.acknowledgeWarnings) {
      return { status: "UNACKNOWLEDGED_WARNINGS", preparation };
    }

    const batchId = preparation.perParty.length > 1 ? randomUUID() : null;
    const created = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const rows: DocumentRow[] = [];
      for (let index = 0; index < loaded.perParty.length; index += 1) {
        const entry = loaded.perParty[index]!;
        const rendered = preparation.perParty[index]!;
        const body = template.render(toTemplateValues(entry.fields));

        const procedure = await this.openProcedure(tx, context, template, loaded, entry);
        const row = await tx.proceduralDocument.create({
          data: {
            cabinetId: context.cabinetId,
            dossierId: loaded.dossier.id,
            category: template.category,
            templateCode: template.code,
            templateVersion: template.version,
            titleAr: template.titleAr,
            status: "DRAFT",
            decisionId: loaded.decision?.id ?? null,
            targetPartyId: entry.party?.id ?? null,
            clientId: loaded.clientId,
            bodyText: body,
            // The frozen input: every value, where it came from, whether it was
            // typed over, and the legal basis as it resolved at this moment.
            sourceSnapshot: {
              fields: entry.fields,
              conflicts: rendered.conflicts,
              legalBasis: preparation.legalBasis,
              generatedAt: new Date().toISOString(),
            } as unknown as Prisma.InputJsonValue,
            fieldOverrides:
              input.overrides.length > 0
                ? (input.overrides as unknown as Prisma.InputJsonValue)
                : Prisma.JsonNull,
            notificationFileId: procedure.notificationFileId,
            enforcementFileId: procedure.enforcementFileId,
            batchId,
            generatedByMembershipId: context.actorMembershipId,
            createdBy: context.actorUserId,
            updatedBy: context.actorUserId,
          },
          select: DOCUMENT_SELECT,
        });
        rows.push(row);
      }
      return rows;
    });

    for (const row of created) {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "procedural_document.generated",
        requestId: context.requestId,
        metadata: {
          proceduralDocumentId: row.id,
          dossierId: row.dossierId,
          category: row.category,
          templateCode: row.templateCode,
          templateVersion: row.templateVersion,
          decisionId: row.decisionId,
          targetPartyId: row.targetPartyId,
          batchId,
          // Which fields the lawyer typed over — the audit answers «what did the
          // user change», without copying the values themselves.
          overriddenFields: input.overrides.map((override) => override.key),
        },
      });
    }

    return {
      status: "OK",
      documents: created.map((row) => toView(row, lawyer.displayName)),
      batchId,
    };
  }

  // --- Reading -------------------------------------------------------------

  async list(context: ProceduralContextInput, query: ProceduralDocumentListQuery) {
    if (!hasPermission(context.actorSubject, "procedural_document.view")) {
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize };
    }
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const accessible = await this.dossierAccess.accessibleDossierIdsForCabinet(
        tx,
        context.actorSubject,
        context.actorMembershipId,
      );
      const dossierIds = query.dossierId
        ? accessible.includes(query.dossierId)
          ? [query.dossierId]
          : []
        : [...accessible];
      const where: Prisma.ProceduralDocumentWhereInput = {
        dossierId: { in: dossierIds },
        ...(query.category ? { category: query.category } : {}),
        ...(query.status ? { status: query.status } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.proceduralDocument.findMany({
          where,
          select: DOCUMENT_SELECT,
          orderBy: { createdAt: "desc" },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tx.proceduralDocument.count({ where }),
      ]);
      return { rows, total, page: query.page, pageSize: query.pageSize };
    });
    const names = await this.createdByNames(result.rows);
    return {
      items: result.rows.map((row) =>
        toView(row, names.get(row.generatedByMembership?.userId ?? "") ?? null),
      ),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
    };
  }

  async findById(
    context: ProceduralContextInput,
    id: string,
  ): Promise<ProceduralDocumentView | null> {
    if (!hasPermission(context.actorSubject, "procedural_document.view")) return null;
    const row = await this.prisma.withTenant(context.cabinetId, (tx) =>
      this.loadAccessible(tx, context, id),
    );
    return row ? toView(row, await this.createdByName(row)) : null;
  }

  // --- Editing and approval ------------------------------------------------

  async update(
    context: ProceduralContextInput,
    id: string,
    input: ProceduralDocumentUpdate,
  ): Promise<DocumentOutcome> {
    if (!hasPermission(context.actorSubject, "procedural_document.update")) {
      return { status: "NOT_FOUND" };
    }
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.loadAccessible(tx, context, id);
      if (!existing) return { status: "NOT_FOUND" } as const;
      // The body is the document. Once approved it is what the practice stands
      // behind, so it stops being editable and a change means a new draft.
      if (input.bodyText !== undefined && existing.status !== "DRAFT") {
        return { status: "INVALID_STATUS", current: existing.status } as const;
      }
      if (input.status && !validTransition(existing.status, input.status)) {
        return { status: "INVALID_STATUS", current: existing.status } as const;
      }
      const row = await tx.proceduralDocument.update({
        where: { id },
        data: {
          ...(input.bodyText !== undefined ? { bodyText: input.bodyText } : {}),
          ...(input.status ? { status: input.status } : {}),
          ...(input.status === "CANCELLED" ? { cancelledAt: new Date() } : {}),
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
        select: DOCUMENT_SELECT,
      });
      return { status: "OK", document: row } as const;
    });
    if (result.status !== "OK") return result;
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "procedural_document.updated",
      requestId: context.requestId,
      metadata: {
        proceduralDocumentId: id,
        dossierId: result.document.dossierId,
        fields: Object.keys(input),
        status: result.document.status,
      },
    });
    return {
      status: "OK",
      document: toView(result.document, await this.createdByName(result.document)),
    };
  }

  /**
   * اعتماد الوثيقة — the lawyer stands behind the wording.
   *
   * Approval says nothing about filing, service, or enforcement. It changes the
   * banner the document carries and freezes the body; the procedure's own state
   * is untouched.
   */
  async approve(context: ProceduralContextInput, id: string): Promise<DocumentOutcome> {
    if (!hasPermission(context.actorSubject, "procedural_document.finalize")) {
      return { status: "NOT_FOUND" };
    }
    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.loadAccessible(tx, context, id);
      if (!existing) return { status: "NOT_FOUND" } as const;
      if (existing.status !== "DRAFT") {
        return { status: "INVALID_STATUS", current: existing.status } as const;
      }
      const row = await tx.proceduralDocument.update({
        where: { id },
        data: {
          status: "APPROVED",
          approvedAt: new Date(),
          approvedBy: context.actorUserId,
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
        select: DOCUMENT_SELECT,
      });
      return { status: "OK", document: row } as const;
    });
    if (result.status !== "OK") return result;
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "procedural_document.approved",
      requestId: context.requestId,
      metadata: { proceduralDocumentId: id, dossierId: result.document.dossierId },
    });
    return {
      status: "OK",
      document: toView(result.document, await this.createdByName(result.document)),
    };
  }

  // --- Export --------------------------------------------------------------

  /** The PDF bytes. A draft is rendered with the draft banner, and says so. */
  async renderPdf(
    context: ProceduralContextInput,
    id: string,
  ): Promise<{ bytes: Buffer; row: DocumentRow } | null> {
    if (!hasPermission(context.actorSubject, "procedural_document.export")) return null;
    const row = await this.prisma.withTenant(context.cabinetId, (tx) =>
      this.loadAccessible(tx, context, id),
    );
    if (!row) return null;
    const dossier = await this.prisma.withTenant(context.cabinetId, (tx) =>
      tx.dossier.findFirst({
        where: { id: row.dossierId },
        select: { internalReference: true, cabinet: { select: { name: true } } },
      }),
    );
    const template = findTemplateVersion(row.templateCode, row.templateVersion);
    const bannerAr =
      row.status === "DRAFT"
        ? DRAFT_BANNER_AR
        : template?.pdfLayout === "REGISTRY_COPY_REQUEST"
          ? ""
          : APPROVED_BANNER_AR;
    const bytes = await renderProceduralPdf({
      titleAr: row.titleAr,
      bannerAr,
      bodyText: row.bodyText,
      footerAr:
        `${dossier?.cabinet.name ?? ""} — ملف رقم ${dossier?.internalReference ?? ""}`.trim(),
      layout: template?.pdfLayout,
    });
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "procedural_document.exported_pdf",
      requestId: context.requestId,
      metadata: {
        proceduralDocumentId: id,
        dossierId: row.dossierId,
        status: row.status,
        sizeBytes: bytes.length,
      },
    });
    return { bytes, row };
  }

  /** Editable Word output from the immutable body and the original template version. */
  async renderDocx(
    context: ProceduralContextInput,
    id: string,
  ): Promise<{ bytes: Buffer; row: DocumentRow } | null> {
    if (!hasPermission(context.actorSubject, "procedural_document.export")) return null;
    const row = await this.prisma.withTenant(context.cabinetId, (tx) =>
      this.loadAccessible(tx, context, id),
    );
    if (!row) return null;
    const template = findTemplateVersion(row.templateCode, row.templateVersion);
    const bannerAr =
      row.status === "DRAFT"
        ? DRAFT_BANNER_AR
        : template?.pdfLayout === "REGISTRY_COPY_REQUEST"
          ? ""
          : APPROVED_BANNER_AR;
    const bytes = await renderProceduralDocx({
      titleAr: row.titleAr,
      bodyText: row.bodyText,
      bannerAr,
      template,
    });
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "procedural_document.exported_docx",
      requestId: context.requestId,
      metadata: {
        proceduralDocumentId: id,
        dossierId: row.dossierId,
        status: row.status,
        sizeBytes: bytes.length,
      },
    });
    return { bytes, row };
  }

  /**
   * حفظ داخل ملف القضية — files the PDF into the dossier's documents.
   *
   * The bytes are produced here, so they are not scanned for malware: nothing
   * external contributed to them. The stored row points back at the request, so
   * the filing and the request that produced it stay linked in both directions.
   */
  async saveToDossier(context: ProceduralContextInput, id: string): Promise<DocumentOutcome> {
    if (
      !hasPermission(context.actorSubject, "procedural_document.export") ||
      !hasPermission(context.actorSubject, "document.upload")
    ) {
      return { status: "NOT_FOUND" };
    }
    const rendered = await this.renderPdf(context, id);
    if (!rendered) return { status: "NOT_FOUND" };
    const { bytes, row } = rendered;

    const stored = this.storage.enabled
      ? await this.storage.put(context.cabinetId, row.dossierId, "application/pdf", bytes)
      : {
          // Without object storage configured there is nowhere to put the file.
          // Refusing is the only honest answer: a row pointing at an object that
          // was never written is worse than no row.
          storageKey: "",
          sizeBytes: bytes.length,
          checksumSha256: createHash("sha256").update(bytes).digest("hex"),
        };
    if (stored.storageKey.length === 0) return { status: "NOT_FOUND" };

    const result = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const current = await this.loadAccessible(tx, context, id);
      if (!current) return { status: "NOT_FOUND" } as const;
      const document = await tx.document.create({
        data: {
          cabinetId: context.cabinetId,
          dossierId: current.dossierId,
          name: `${current.titleAr}.pdf`,
          source: "CABINET",
          status: current.status === "DRAFT" ? "DRAFT" : "APPROVED",
          storageKey: stored.storageKey,
          contentType: "application/pdf",
          sizeBytes: stored.sizeBytes,
          checksumSha256: stored.checksumSha256,
          isInternal: false,
          uploadedBy: context.actorUserId,
          createdBy: context.actorUserId,
          updatedBy: context.actorUserId,
          versionGroupId: randomUUID(),
        },
        select: { id: true },
      });
      const updated = await tx.proceduralDocument.update({
        where: { id },
        data: {
          documentId: document.id,
          version: { increment: 1 },
          updatedBy: context.actorUserId,
        },
        select: DOCUMENT_SELECT,
      });
      // The procedure keeps the same filing as an attachment, so the request
      // that opened it is reachable from the procedure screen too.
      if (updated.notificationFileId) {
        await tx.notificationFileAttachment.create({
          data: {
            cabinetId: context.cabinetId,
            notificationFileId: updated.notificationFileId,
            documentId: document.id,
            createdBy: context.actorUserId,
          },
        });
      }
      if (updated.enforcementFileId) {
        await tx.enforcementFileAttachment.create({
          data: {
            cabinetId: context.cabinetId,
            enforcementFileId: updated.enforcementFileId,
            documentId: document.id,
            createdBy: context.actorUserId,
          },
        });
      }
      return { status: "OK", document: updated } as const;
    });

    if (result.status !== "OK") return result;
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "procedural_document.filed_in_dossier",
      requestId: context.requestId,
      metadata: {
        proceduralDocumentId: id,
        dossierId: result.document.dossierId,
        documentId: result.document.documentId,
        checksumSha256: stored.checksumSha256,
      },
    });
    return {
      status: "OK",
      document: toView(result.document, await this.createdByName(result.document)),
    };
  }

  // --- Internals -----------------------------------------------------------

  /**
   * Opens the procedure a request belongs to, or reuses the one it continues.
   *
   * The procedure is created at REQUESTED, which means the practice has asked
   * for the act. It is NOT the act: no result, no service date, and no executed
   * state is written here or anywhere else in the generation path.
   */
  private async openProcedure(
    tx: Prisma.TransactionClient,
    context: ProceduralContextInput,
    template: ProceduralTemplate,
    loaded: LoadedPreparation,
    entry: LoadedParty,
  ): Promise<{ notificationFileId: string | null; enforcementFileId: string | null }> {
    if (template.procedureEffect === "NONE" || !entry.party || !loaded.clientId)
      return { notificationFileId: null, enforcementFileId: null };

    if (template.category === "SERVICE") {
      const values = new Map(entry.fields.map((field) => [field.key, field.value]));
      const previous = loaded.previousAttemptByParty.get(entry.party.id) ?? null;
      const file = await tx.notificationFile.create({
        data: {
          cabinetId: context.cabinetId,
          dossierId: loaded.dossier.id,
          clientId: loaded.clientId,
          partyToNotifyId: entry.party.id,
          address: values.get("targetPartyAddress") ?? "",
          type: "JUDICIAL",
          subject: template.titleAr,
          court: values.get("court") ?? loaded.dossier.court ?? "",
          decisionId: loaded.decision?.id ?? null,
          method: values.get("judicialOfficerName") ? "JUDICIAL_OFFICER" : null,
          judicialOfficerName: values.get("judicialOfficerName") ?? null,
          attemptNumber: previous ? previous.attemptNumber + 1 : 1,
          previousAttemptId: previous?.id ?? null,
          status: "REQUESTED",
          requestedAt: new Date(),
          responsibleMembershipId: context.actorMembershipId,
          createdBy: context.actorUserId,
          updatedBy: context.actorUserId,
        },
        select: { id: true },
      });
      return { notificationFileId: file.id, enforcementFileId: null };
    }

    const values = new Map(entry.fields.map((field) => [field.key, field.value]));
    const existing = loaded.enforcementFileByParty.get(entry.party.id) ?? null;
    if (existing) return { notificationFileId: null, enforcementFileId: existing.id };
    const decision = loaded.decision;
    const file = await tx.enforcementFile.create({
      data: {
        cabinetId: context.cabinetId,
        dossierId: loaded.dossier.id,
        clientId: loaded.clientId,
        debtorPartyId: entry.party.id,
        court: decision?.issuingCourt ?? loaded.dossier.court ?? "",
        judgmentReference: decision?.number ?? "",
        // The enforcement row's own date column is not nullable; the decision's
        // date is BLOCKING on every enforcement template, so a request that
        // reaches here always carries one.
        judgmentDate: decision?.decisionDate ?? new Date(),
        subject: template.titleAr,
        decisionId: decision?.id ?? null,
        executionCourt: values.get("executionCourt") ?? null,
        chosenDomicile: values.get("chosenDomicile") ?? null,
        enforcementNumber: values.get("enforcementFileNumber") ?? null,
        claimedAmountMad: totalClaimed(decision),
        status: "REQUESTED",
        responsibleMembershipId: context.actorMembershipId,
        createdBy: context.actorUserId,
        updatedBy: context.actorUserId,
      },
      select: { id: true },
    });
    return { notificationFileId: null, enforcementFileId: file.id };
  }

  private async loadPreparation(
    tx: Prisma.TransactionClient,
    context: ProceduralContextInput,
    template: ProceduralTemplate,
    input: ProceduralDocumentPrepare,
    lawyerName: string,
  ): Promise<LoadedPreparation | null> {
    if (
      !(await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        input.dossierId,
      ))
    ) {
      return null;
    }

    const dossier = await tx.dossier.findFirst({
      where: { id: input.dossierId },
      select: {
        id: true,
        internalReference: true,
        courtReference: true,
        title: true,
        category: true,
        court: true,
        chamber: true,
        city: true,
        cabinet: {
          select: {
            name: true,
            addressLine: true,
            barAssociation: true,
            phone: true,
            email: true,
            timezone: true,
          },
        },
      },
    });
    if (!dossier) return null;

    const membership = await tx.membership.findFirst({
      where: { id: context.actorMembershipId, userId: context.actorUserId },
      select: {
        professionalTitle: true,
        professionalNumber: true,
        professionalAccount: true,
      },
    });
    if (!membership) return null;

    const caseParties = await tx.caseParty.findMany({
      where: { dossierId: input.dossierId, deletedAt: null },
      select: {
        partyId: true,
        role: true,
        roleLabel: true,
        isFirmClient: true,
        party: {
          select: {
            id: true,
            displayName: true,
            type: true,
            addressLine: true,
            city: true,
            legalRepresentative: true,
            nationalId: true,
            registrationNumber: true,
            clients: { select: { id: true, status: true } },
          },
        },
      },
    });
    const byPartyId = new Map(caseParties.map((link) => [link.partyId, link]));

    // Load every recorded decision for the accessible dossier so the lawyer
    // can choose the exact act this request concerns. A single decision is a
    // safe automatic selection; with several, leaving the choice empty avoids
    // silently preparing a request against the wrong judgment or order.
    const decisions = await tx.judicialDecision.findMany({
      where: { dossierId: input.dossierId, deletedAt: null },
      select: {
        id: true,
        dossierId: true,
        type: true,
        number: true,
        decisionDate: true,
        issuingCourt: true,
        courtCaseNumber: true,
        confirmedOperativeText: true,
        rawOperativeText: true,
        appealStatus: true,
        hasExecutoryCopy: true,
        executoryCopyIssuedAt: true,
        isProvisionallyEnforceable: true,
        principalAmountMad: true,
        compensationAmountMad: true,
        costsAmountMad: true,
        sourceDocument: { select: { id: true, name: true } },
        createdAt: true,
      },
      orderBy: [{ decisionDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    });
    const localDecision = input.decisionId
      ? (decisions.find((candidate) => candidate.id === input.decisionId) ?? null)
      : null;
    // Preserve the validation path for a caller that supplied a decision from
    // another dossier: it becomes a blocking foreign-reference issue, never a
    // silently ignored identifier.
    const foreignDecision =
      input.decisionId && !localDecision
        ? await tx.judicialDecision.findFirst({
            where: { id: input.decisionId, deletedAt: null },
            select: {
              id: true,
              dossierId: true,
              type: true,
              number: true,
              decisionDate: true,
              issuingCourt: true,
              courtCaseNumber: true,
              confirmedOperativeText: true,
              rawOperativeText: true,
              appealStatus: true,
              hasExecutoryCopy: true,
              executoryCopyIssuedAt: true,
              isProvisionallyEnforceable: true,
              principalAmountMad: true,
              compensationAmountMad: true,
              costsAmountMad: true,
              sourceDocument: { select: { id: true, name: true } },
              createdAt: true,
            },
          })
        : null;
    const decision = input.decisionId
      ? (localDecision ?? foreignDecision)
      : decisions.length === 1
        ? (decisions[0] ?? null)
        : null;

    // The firm's client on this dossier. Explicit when the caller named one,
    // otherwise the single party the dossier marks as its own client — and
    // nothing when the dossier marks more than one, because picking is the
    // caller's job.
    const clientLinks = caseParties.filter((link) => link.isFirmClient);
    const namedClient = input.clientId
      ? clientLinks.find((link) =>
          link.party.clients.some((client) => client.id === input.clientId),
        )
      : undefined;
    const clientLink = namedClient ?? (clientLinks.length === 1 ? clientLinks[0] : undefined);
    const clientId =
      clientLink?.party.clients.find((client) => client.status !== "ARCHIVED")?.id ?? null;

    const targetPartyIds = template.perParty
      ? input.targetPartyIds
      : template.requiresTargetParty === false
        ? []
        : input.targetPartyIds.slice(0, 1);

    const previousAttempts = decision
      ? await tx.notificationFile.findMany({
          where: {
            dossierId: input.dossierId,
            decisionId: decision.id,
            partyToNotifyId: { in: targetPartyIds },
            resultCode: { not: null },
          },
          orderBy: [{ attemptNumber: "desc" }],
          select: {
            id: true,
            partyToNotifyId: true,
            attemptNumber: true,
            resultCode: true,
            resultNotes: true,
            serviceDate: true,
            address: true,
          },
        })
      : [];
    const previousAttemptByParty = new Map<string, (typeof previousAttempts)[number]>();
    for (const attempt of previousAttempts) {
      if (!previousAttemptByParty.has(attempt.partyToNotifyId)) {
        previousAttemptByParty.set(attempt.partyToNotifyId, attempt);
      }
    }

    const enforcementFiles = decision
      ? await tx.enforcementFile.findMany({
          where: {
            dossierId: input.dossierId,
            decisionId: decision.id,
            debtorPartyId: { in: targetPartyIds },
            status: { notIn: ["CANCELLED", "COMPLETED"] },
          },
          orderBy: [{ createdAt: "desc" }],
          select: {
            id: true,
            debtorPartyId: true,
            enforcementNumber: true,
            executionCourt: true,
            chosenDomicile: true,
            lastAction: true,
            lastActionAt: true,
            recoveredAmountMad: true,
          },
        })
      : [];
    const enforcementFileByParty = new Map<string, (typeof enforcementFiles)[number]>();
    for (const file of enforcementFiles) {
      if (!enforcementFileByParty.has(file.debtorPartyId)) {
        enforcementFileByParty.set(file.debtorPartyId, file);
      }
    }

    const overrides = new Map(input.overrides.map((override) => [override.key, override.value]));
    const documentDate = new Date();
    const clientFacts = clientLink ? toPartyFacts(clientLink) : null;

    // A request for copies from كتابة الضبط concerns a decision, not an adverse
    // party. Its one neutral preparation entry still follows the normal
    // provenance, validation, approval, export, and audit path.
    const preparationPartyIds = targetPartyIds.length > 0 ? targetPartyIds : [undefined];
    const perParty: LoadedParty[] = preparationPartyIds.map((partyId) => {
      const link = partyId ? byPartyId.get(partyId) : undefined;
      const party = link ? toPartyFacts(link) : null;
      const attempt = partyId ? previousAttemptByParty.get(partyId) : undefined;
      const enforcement = partyId ? enforcementFileByParty.get(partyId) : undefined;
      const partyContext: ProceduralContext = {
        dossier: {
          id: dossier.id,
          internalReference: dossier.internalReference,
          courtReference: dossier.courtReference,
          title: dossier.title,
          category: dossier.category,
          court: dossier.court,
          chamber: dossier.chamber,
          city: dossier.city,
        },
        cabinet: dossier.cabinet,
        lawyer: {
          displayName: lawyerName,
          professionalTitle: membership.professionalTitle,
          professionalNumber: membership.professionalNumber,
          professionalAccount: membership.professionalAccount,
        },
        client: clientFacts,
        targetParty: party,
        decision: decision
          ? {
              ...decision,
              principalAmountMad: numeric(decision.principalAmountMad),
              compensationAmountMad: numeric(decision.compensationAmountMad),
              costsAmountMad: numeric(decision.costsAmountMad),
            }
          : null,
        previousAttempt: attempt
          ? {
              attemptNumber: attempt.attemptNumber,
              resultCode: attempt.resultCode,
              resultNotes: attempt.resultNotes,
              serviceDate: attempt.serviceDate,
              address: attempt.address,
            }
          : null,
        enforcementFile: enforcement
          ? {
              enforcementNumber: enforcement.enforcementNumber,
              executionCourt: enforcement.executionCourt,
              chosenDomicile: enforcement.chosenDomicile,
              lastAction: enforcement.lastAction,
              lastActionAt: enforcement.lastActionAt,
              recoveredAmountMad: numeric(enforcement.recoveredAmountMad),
            }
          : null,
        targetPartyCount: targetPartyIds.length,
        documentDate,
        overrides,
      };
      return {
        party,
        context: partyContext,
        fields: collectFields(template, partyContext),
      };
    });

    return {
      dossier: { id: dossier.id, court: dossier.court },
      decision,
      decisionOptions: decisions.map((candidate) => ({
        id: candidate.id,
        type: candidate.type,
        number: candidate.number,
        decisionDate: candidate.decisionDate,
        sourceDocumentId: candidate.sourceDocument?.id ?? null,
        sourceDocumentName: candidate.sourceDocument?.name ?? null,
      })),
      clientId,
      partyOptions: caseParties.map((link) => ({
        id: link.party.id,
        displayName: link.party.displayName,
        roleAr:
          link.role === "OTHER" && link.roleLabel
            ? link.roleLabel
            : (PARTY_ROLE_LABELS_AR[link.role as keyof typeof PARTY_ROLE_LABELS_AR] ?? link.role),
        isFirmClient: link.isFirmClient,
      })),
      perParty,
      previousAttemptByParty,
      enforcementFileByParty,
      dossierPartyIds: new Set(caseParties.map((link) => link.partyId)),
      firmClientPartyIds: new Set(clientLinks.map((link) => link.partyId)),
    };
  }

  private async buildPreparation(
    context: ProceduralContextInput,
    template: ProceduralTemplate,
    loaded: LoadedPreparation,
  ): Promise<ProceduralDocumentPreparation> {
    const basis = await this.legalBasis.resolve(
      context.cabinetId,
      template.legalBasis.map((entry) => ({ lawCode: entry.lawCode, article: entry.article })),
    );
    const basisByKey = new Map(basis.map((entry) => [`${entry.lawCode}::${entry.article}`, entry]));

    const perParty = loaded.perParty.map((entry) => {
      const issues = resolveIssues(
        validateProceduralDocument({
          template,
          context: entry.context,
          fields: entry.fields,
          dossierPartyIds: loaded.dossierPartyIds,
          firmClientPartyIds: loaded.firmClientPartyIds,
        }),
        basisByKey,
      );
      const clean = noBlockingIssues(issues);
      return {
        partyId: entry.party?.id ?? "",
        partyName: entry.party?.displayName ?? "",
        partyRoleAr: entry.party?.roleAr ?? "",
        fields: entry.fields,
        issues,
        conflicts: detectConflicts(entry.context),
        previewBody: clean ? template.render(toTemplateValues(entry.fields)) : null,
      };
    });

    return {
      templateCode: template.code,
      templateVersion: template.version,
      category: template.category,
      requestType: requestTypeForTemplate(template),
      titleAr: template.titleAr,
      partyOptions: loaded.partyOptions,
      decisionOptions: loaded.decisionOptions.map((candidate) => ({
        id: candidate.id,
        type: candidate.type,
        typeAr: JUDICIAL_DECISION_TYPE_LABELS_AR[candidate.type],
        number: candidate.number,
        decisionDate: candidate.decisionDate?.toISOString() ?? null,
        sourceDocumentId: candidate.sourceDocumentId,
        sourceDocumentName: candidate.sourceDocumentName,
      })),
      selectedDecisionId: loaded.decision?.id ?? null,
      perParty,
      legalBasis: basis,
      canGenerate: perParty.length > 0 && perParty.every((entry) => entry.previewBody !== null),
    };
  }

  private async loadAccessible(
    tx: Prisma.TransactionClient,
    context: ProceduralContextInput,
    id: string,
  ): Promise<DocumentRow | null> {
    const row = await tx.proceduralDocument.findFirst({ where: { id }, select: DOCUMENT_SELECT });
    if (!row) return null;
    return (await this.dossierAccess.canAccess(
      tx,
      context.actorSubject,
      context.actorMembershipId,
      row.dossierId,
    ))
      ? row
      : null;
  }

  /**
   * Resolve identity labels only after leaving the tenant transaction.  The
   * application role intentionally cannot select from `users`; keeping this
   * lookup here preserves both RLS isolation and the useful history label.
   */
  private async createdByName(row: DocumentRow): Promise<string | null> {
    const userId = row.generatedByMembership?.userId;
    if (!userId) return null;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { displayName: true },
    });
    return user?.displayName ?? null;
  }

  private async createdByNames(rows: readonly DocumentRow[]): Promise<Map<string, string>> {
    const userIds = [
      ...new Set(
        rows
          .map((row) => row.generatedByMembership?.userId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (userIds.length === 0) return new Map();
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, displayName: true },
    });
    return new Map(users.map((user) => [user.id, user.displayName]));
  }
}

// --- Local types and helpers ------------------------------------------------

interface LoadedParty {
  party: PartyFacts | null;
  context: ProceduralContext;
  fields: CollectedField[];
}

interface LoadedPreparation {
  dossier: { id: string; court: string | null };
  decision: {
    id: string;
    dossierId: string;
    number: string | null;
    decisionDate: Date | null;
    issuingCourt: string | null;
    principalAmountMad: Prisma.Decimal | null;
    compensationAmountMad: Prisma.Decimal | null;
    costsAmountMad: Prisma.Decimal | null;
  } | null;
  decisionOptions: Array<{
    id: string;
    type: JudicialDecisionType;
    number: string | null;
    decisionDate: Date | null;
    sourceDocumentId: string | null;
    sourceDocumentName: string | null;
  }>;
  clientId: string | null;
  partyOptions: Array<{
    id: string;
    displayName: string;
    roleAr: string;
    isFirmClient: boolean;
  }>;
  perParty: LoadedParty[];
  previousAttemptByParty: Map<string, { id: string; attemptNumber: number }>;
  enforcementFileByParty: Map<string, { id: string }>;
  dossierPartyIds: Set<string>;
  firmClientPartyIds: Set<string>;
}

function numeric(value: Prisma.Decimal | null): number | null {
  return value === null ? null : Number(value);
}

/** The amount claimed, as the sum of the parts the decision actually records. */
function totalClaimed(decision: LoadedPreparation["decision"]): Prisma.Decimal | null {
  if (!decision) return null;
  const parts = [
    decision.principalAmountMad,
    decision.compensationAmountMad,
    decision.costsAmountMad,
  ].filter((part): part is Prisma.Decimal => part !== null);
  if (parts.length === 0) return null;
  return parts.reduce((sum, part) => sum.add(part), new Prisma.Decimal(0));
}

function toPartyFacts(link: {
  role: string;
  roleLabel: string | null;
  party: {
    id: string;
    displayName: string;
    type: string;
    addressLine: string | null;
    city: string | null;
    legalRepresentative: string | null;
    nationalId: string | null;
    registrationNumber: string | null;
  };
}): PartyFacts {
  return {
    id: link.party.id,
    displayName: link.party.displayName,
    type: link.party.type as PartyFacts["type"],
    addressLine: link.party.addressLine,
    city: link.party.city,
    legalRepresentative: link.party.legalRepresentative,
    nationalId: link.party.nationalId,
    registrationNumber: link.party.registrationNumber,
    roleAr:
      link.role === "OTHER" && link.roleLabel
        ? link.roleLabel
        : (PARTY_ROLE_LABELS_AR[link.role as keyof typeof PARTY_ROLE_LABELS_AR] ?? link.role),
  };
}

/**
 * Attaches what the corpus holds to the citations the validator identified. A
 * citation the corpus does not hold keeps `resolved: false`, so the message can
 * say the reference is unavailable instead of implying it was checked.
 */
function resolveIssues(
  issues: readonly ValidationIssue[],
  basisByKey: ReadonlyMap<string, LegalBasisReference>,
): ValidationIssue[] {
  return issues.map((issue) => {
    if (!issue.legalBasis) return issue;
    const resolved = basisByKey.get(`${issue.legalBasis.lawCode}::${issue.legalBasis.article}`);
    return resolved ? { ...issue, legalBasis: resolved } : issue;
  });
}

function toTemplateView(
  template: ProceduralTemplate,
  legalBasis: LegalBasisReference[],
): ProceduralTemplateView {
  return {
    code: template.code,
    version: template.version,
    category: template.category,
    requestType: requestTypeForTemplate(template),
    titleAr: template.titleAr,
    descriptionAr: template.descriptionAr,
    applicableCourtTypes: [...template.applicableCourtTypes],
    fields: [...template.fields],
    legalBasis,
    effectiveFrom: template.effectiveFrom,
    effectiveUntil: template.effectiveUntil,
    active: template.active,
    perParty: template.perParty,
    requiresDecision: template.requiresDecision,
    requiresTargetParty: template.requiresTargetParty !== false,
  };
}

/**
 * Where a document may go next. Approval has its own endpoint and its own
 * permission, so it is not reachable from here; CANCELLED is reachable from any
 * live state, and no state is reachable out of a finished one.
 */
function validTransition(current: string, next: string): boolean {
  if (current === "COMPLETED" || current === "CANCELLED") return false;
  if (next === "CANCELLED") return true;
  const allowed: Record<string, readonly string[]> = {
    DRAFT: [],
    APPROVED: ["READY_TO_FILE"],
    READY_TO_FILE: ["FILED"],
    FILED: ["AWAITING_RESULT", "COMPLETED"],
    AWAITING_RESULT: ["COMPLETED"],
  };
  return (allowed[current] ?? []).includes(next);
}

function toView(row: DocumentRow, createdByName: string | null = null): ProceduralDocumentView {
  const snapshot = (row.sourceSnapshot ?? {}) as {
    fields?: CollectedField[];
    legalBasis?: LegalBasisReference[];
  };
  return {
    id: row.id,
    dossierId: row.dossierId,
    category: row.category,
    requestType: requestTypeForTemplate({
      category: row.category,
      code: row.templateCode,
    }),
    templateCode: row.templateCode,
    templateVersion: row.templateVersion,
    titleAr: row.titleAr,
    status: row.status,
    decisionId: row.decisionId,
    targetPartyId: row.targetPartyId,
    targetPartyName: row.targetParty?.displayName ?? null,
    clientId: row.clientId,
    bodyText: row.bodyText,
    documentId: row.documentId,
    notificationFileId: row.notificationFileId,
    enforcementFileId: row.enforcementFileId,
    batchId: row.batchId,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    createdByName,
    dossier: row.dossier,
    clientName: row.client?.party.displayName ?? null,
    decisionNumber: row.decision?.number ?? null,
    decisionDate: row.decision?.decisionDate?.toISOString() ?? null,
    fields: snapshot.fields ?? [],
    legalBasis: snapshot.legalBasis ?? [],
  };
}

/**
 * Keep the user-facing three-way type stable while templates remain extensible.
 * The combined copy template is the one intentional exception to the
 * category-to-type mapping and predates the global wizard.
 */
function requestTypeForTemplate(
  template: Pick<ProceduralTemplate, "category" | "code">,
): ProceduralDocumentRequestType {
  if (template.code === "SERVICE_AND_EXECUTORY_COPY_REQUEST") {
    return "notification_and_enforcement";
  }
  return template.category === "SERVICE" ? "notification" : "enforcement";
}

/** Re-exported so the controller can name the version a stored row was built from. */
export { findTemplateVersion };
