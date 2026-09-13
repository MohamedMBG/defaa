import {
  hasPermission,
  type AuthzSubject,
  type DocumentListQuery,
  type DocumentRename,
  type DocumentStatus,
  type DocumentStatusUpdate,
  type DocumentSource,
  type DocumentUpload,
} from "@dossier-calm/contracts";
import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";
import { StorageService } from "./storage.service.js";
import { ClamAvScanner, type MalwareScanResult, type MalwareScanner } from "./malware-scanner.js";

export interface DocumentContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

/**
 * Explicit response projection. `storageKey` is deliberately absent: where an
 * object lives is a server concern, and a caller that never learns the key
 * cannot construct a request for one it was not shown.
 */
export interface DocumentSummary {
  id: string;
  dossierId: string;
  name: string;
  source: DocumentSource;
  status: DocumentStatus;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string;
  isInternal: boolean;
  uploadedAt: Date;
  uploadedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DocumentPage {
  items: DocumentSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DocumentContent {
  document: DocumentSummary;
  bytes: Buffer;
}

export type UploadDocumentOutcome =
  | { status: "OK"; document: DocumentSummary }
  | { status: "DOSSIER_NOT_FOUND" }
  | { status: "INTERNAL_NOT_PERMITTED" }
  | { status: "MALWARE_DETECTED" }
  | { status: "SCANNER_UNAVAILABLE" };

export type UpdateDocumentOutcome =
  | { status: "OK"; document: DocumentSummary }
  | { status: "NOT_FOUND" }
  | { status: "INTERNAL_NOT_PERMITTED" };

export type TransitionDocumentOutcome =
  | { status: "OK"; document: DocumentSummary }
  | { status: "NOT_FOUND" }
  | { status: "INVALID_TRANSITION"; current: DocumentStatus };

export type DeleteDocumentOutcome = { status: "OK" } | { status: "NOT_FOUND" };

export type ListDossierDocumentsOutcome =
  | { status: "OK"; page: DocumentPage }
  | { status: "DOSSIER_NOT_FOUND" };

const DOCUMENT_SELECT = {
  id: true,
  dossierId: true,
  name: true,
  source: true,
  status: true,
  contentType: true,
  sizeBytes: true,
  checksumSha256: true,
  isInternal: true,
  uploadedAt: true,
  uploadedBy: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.DocumentSelect;

export interface UploadedFile {
  originalName: string;
  contentType: string;
  bytes: Buffer;
}

@Injectable()
export class DocumentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
    private readonly storage: StorageService,
    @Inject(ClamAvScanner) private readonly malware: MalwareScanner = { scan: async () => "CLEAN" },
  ) {}

  get storageEnabled(): boolean {
    return this.storage.enabled;
  }

  /**
   * Stores the bytes first, then the row. The order matters: a row pointing at
   * an object that was never written would render as a document the reader can
   * never open, while an orphaned object is invisible and harmless. Nothing
   * here trusts the declared filename — it becomes the display name only, and
   * the storage key is assigned by `StorageService`.
   */
  async upload(
    context: DocumentContext,
    dossierId: string,
    input: DocumentUpload,
    file: UploadedFile,
  ): Promise<UploadDocumentOutcome> {
    if (input.isInternal && !hasPermission(context.actorSubject, "document.view_internal")) {
      // Refused rather than downgraded: silently storing internal material as
      // ordinary material would be worse than refusing the upload.
      return { status: "INTERNAL_NOT_PERMITTED" };
    }

    const accessible = await this.prisma.withTenant(context.cabinetId, (tx) =>
      this.canAccessDossier(tx, context, dossierId),
    );
    if (!accessible) return { status: "DOSSIER_NOT_FOUND" };

    const scan: MalwareScanResult = await this.malware.scan(file.bytes);
    if (scan === "INFECTED") return { status: "MALWARE_DETECTED" };
    if (scan === "UNAVAILABLE") return { status: "SCANNER_UNAVAILABLE" };

    const previous = input.previousDocumentId
      ? await this.prisma.withTenant(context.cabinetId, async (tx) => {
          const row = await tx.document.findFirst({
            where: {
              id: input.previousDocumentId,
              dossierId,
              deletedAt: null,
            },
            select: { id: true, version: true, versionGroupId: true },
          });
          return row;
        })
      : null;
    if (input.previousDocumentId && !previous) return { status: "DOSSIER_NOT_FOUND" };

    const stored = await this.storage.put(
      context.cabinetId,
      dossierId,
      file.contentType,
      file.bytes,
    );

    const document = await this.prisma.withTenant(context.cabinetId, (tx) =>
      tx.document.create({
        data: {
          cabinetId: context.cabinetId,
          dossierId,
          name: input.name ?? file.originalName,
          source: input.source,
          status: "DRAFT",
          storageKey: stored.storageKey,
          contentType: file.contentType,
          sizeBytes: stored.sizeBytes,
          checksumSha256: stored.checksumSha256,
          isInternal: input.isInternal,
          uploadedBy: context.actorUserId,
          createdBy: context.actorUserId,
          updatedBy: context.actorUserId,
          version: previous ? previous.version + 1 : 1,
          versionGroupId: previous?.versionGroupId ?? randomUUID(),
          supersedesId: previous?.id,
        },
        select: DOCUMENT_SELECT,
      }),
    );

    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "document.uploaded",
      requestId: context.requestId,
      metadata: {
        documentId: document.id,
        dossierId,
        source: document.source,
        contentType: document.contentType,
        sizeBytes: document.sizeBytes,
        checksumSha256: document.checksumSha256,
        isInternal: document.isInternal,
      },
    });

    return { status: "OK", document };
  }

  async list(context: DocumentContext, query: DocumentListQuery): Promise<DocumentPage> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const now = new Date();
      const dossierIds = query.dossierId
        ? (await this.canAccessDossier(tx, context, query.dossierId, now))
          ? [query.dossierId]
          : []
        : await this.dossierAccess.accessibleDossierIdsForCabinet(
            tx,
            context.actorSubject,
            context.actorMembershipId,
            now,
          );
      return this.queryPage(tx, context, query, dossierIds);
    });
  }

  async listForDossier(
    context: DocumentContext,
    dossierId: string,
    query: DocumentListQuery,
  ): Promise<ListDossierDocumentsOutcome> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      if (!(await this.canAccessDossier(tx, context, dossierId))) {
        return { status: "DOSSIER_NOT_FOUND" } as const;
      }
      return {
        status: "OK",
        page: await this.queryPage(tx, context, query, [dossierId]),
      } as const;
    });
  }

  async findById(context: DocumentContext, documentId: string): Promise<DocumentSummary | null> {
    return this.prisma.withTenant(context.cabinetId, (tx) => this.load(tx, context, documentId));
  }

  /**
   * Reads a document's bytes back. Access is re-evaluated here rather than
   * inherited from whatever listing surfaced the id: a dossier can be
   * restricted, or an access rule revoked, between the list and the download.
   */
  async download(context: DocumentContext, documentId: string): Promise<DocumentContent | null> {
    const row = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const document = await this.load(tx, context, documentId);
      if (!document) return null;
      const stored = await tx.document.findUniqueOrThrow({
        where: { id: documentId },
        select: { storageKey: true },
      });
      return { document, storageKey: stored.storageKey };
    });
    if (!row) return null;

    const bytes = await this.storage.get(row.storageKey);

    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "document.downloaded",
      requestId: context.requestId,
      metadata: {
        documentId,
        dossierId: row.document.dossierId,
        isInternal: row.document.isInternal,
      },
    });

    return { document: row.document, bytes };
  }

  /** Renames a document or reclassifies its source. The stored object is never touched. */
  async update(
    context: DocumentContext,
    documentId: string,
    update: DocumentRename,
  ): Promise<UpdateDocumentOutcome> {
    if (
      update.isInternal === true &&
      !hasPermission(context.actorSubject, "document.view_internal")
    ) {
      return { status: "INTERNAL_NOT_PERMITTED" };
    }

    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.load(tx, context, documentId);
      if (!existing) return { status: "NOT_FOUND" } as const;

      const data: Prisma.DocumentUncheckedUpdateManyInput = {
        updatedBy: context.actorUserId,
      };
      if (update.name !== undefined) data.name = update.name;
      if (update.source !== undefined) data.source = update.source;
      if (update.isInternal !== undefined) data.isInternal = update.isInternal;

      await tx.document.updateMany({ where: { id: documentId, deletedAt: null }, data });
      const document = await tx.document.findUniqueOrThrow({
        where: { id: documentId },
        select: DOCUMENT_SELECT,
      });
      return { status: "OK", document } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "document.updated",
        requestId: context.requestId,
        metadata: {
          documentId,
          dossierId: outcome.document.dossierId,
          fields: Object.keys(update),
        },
      });
    }
    return outcome;
  }

  /** Advances one immutable filing through its review workflow. */
  async transition(
    context: DocumentContext,
    documentId: string,
    next: Exclude<DocumentStatus, "DRAFT">,
    permission: "document.review" | "document.approve" | "document.submit",
    _input: DocumentStatusUpdate,
  ): Promise<TransitionDocumentOutcome> {
    if (!hasPermission(context.actorSubject, permission)) {
      return { status: "NOT_FOUND" };
    }

    const expected: Record<Exclude<DocumentStatus, "DRAFT">, DocumentStatus> = {
      REVIEWED: "DRAFT",
      APPROVED: "REVIEWED",
      SUBMITTED: "APPROVED",
    };
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.load(tx, context, documentId);
      if (!existing) return { status: "NOT_FOUND" } as const;
      if (existing.status !== expected[next]) {
        return { status: "INVALID_TRANSITION", current: existing.status } as const;
      }
      const document = await tx.document.update({
        where: { id: documentId },
        data: { status: next, updatedBy: context.actorUserId },
        select: DOCUMENT_SELECT,
      });
      return { status: "OK", document } as const;
    });

    if (outcome.status === "OK") {
      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: `document.${next.toLowerCase()}`,
        requestId: context.requestId,
        metadata: { documentId, dossierId: outcome.document.dossierId, status: next },
      });
    }
    return outcome;
  }

  /**
   * Soft-removes a document. A firm does not destroy a filing it may have to
   * produce, so the row is hidden and the stored object is left in place — the
   * same reasoning as archiving a dossier rather than deleting it.
   */
  async remove(context: DocumentContext, documentId: string): Promise<DeleteDocumentOutcome> {
    const outcome = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const existing = await this.load(tx, context, documentId);
      if (!existing) return { status: "NOT_FOUND", dossierId: null } as const;
      await tx.document.updateMany({
        where: { id: documentId, deletedAt: null },
        data: {
          deletedAt: new Date(),
          deletedBy: context.actorUserId,
          updatedBy: context.actorUserId,
        },
      });
      return { status: "OK", dossierId: existing.dossierId } as const;
    });

    if (outcome.status !== "OK") return { status: "NOT_FOUND" };

    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "document.removed",
      severity: "WARNING",
      requestId: context.requestId,
      metadata: { documentId, dossierId: outcome.dossierId },
    });
    return { status: "OK" };
  }

  private async queryPage(
    tx: Prisma.TransactionClient,
    context: DocumentContext,
    query: DocumentListQuery,
    dossierIds: string[],
  ): Promise<DocumentPage> {
    if (dossierIds.length === 0) {
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize };
    }

    const where: Prisma.DocumentWhereInput = {
      deletedAt: null,
      dossierId: { in: dossierIds },
      ...(query.source ? { source: query.source } : {}),
      // Internal working material is invisible without `document.view_internal`
      // — filtered in the query, so it never reaches a projection that might
      // leak its name or its existence through a total count.
      ...(hasPermission(context.actorSubject, "document.view_internal")
        ? {}
        : { isInternal: false }),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: "insensitive" } },
              {
                dossier: {
                  internalReference: { contains: query.search, mode: "insensitive" },
                },
              },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      tx.document.findMany({
        where,
        select: DOCUMENT_SELECT,
        orderBy: [{ uploadedAt: "desc" }, { id: "desc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      tx.document.count({ where }),
    ]);

    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  private async load(
    tx: Prisma.TransactionClient,
    context: DocumentContext,
    documentId: string,
  ): Promise<DocumentSummary | null> {
    const document = await tx.document.findFirst({
      where: { id: documentId, deletedAt: null },
      select: DOCUMENT_SELECT,
    });
    if (!document) return null;
    if (document.isInternal && !hasPermission(context.actorSubject, "document.view_internal")) {
      // Indistinguishable from absent, like a restricted dossier (AGENTS.md §2).
      return null;
    }
    if (!(await this.canAccessDossier(tx, context, document.dossierId))) return null;
    return document;
  }

  private async canAccessDossier(
    tx: Prisma.TransactionClient,
    context: DocumentContext,
    dossierId: string,
    now?: Date,
  ): Promise<boolean> {
    return this.dossierAccess.canAccess(
      tx,
      context.actorSubject,
      context.actorMembershipId,
      dossierId,
      now,
    );
  }
}
