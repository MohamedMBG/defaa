import { randomUUID } from "node:crypto";

import type { AuthzSubject, DossierAccessMode, FunctionalPermission } from "@defaa/contracts";
import type { Response } from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";
import { ProblemDetailsException } from "../problem-details.js";
import type { TenantRequest } from "../request-context.js";
import { InvoiceController } from "./invoice.controller.js";
import { InvoiceService } from "./invoice.service.js";
import { PaymentService } from "./payment.service.js";

// الأتعاب per-dossier access: an assistant holding every finance permission is
// allowed into dossier A and explicitly denied dossier B (while also being
// assigned to B and holding an access mode that would otherwise open it). Every
// invoice and payment operation on B must answer exactly as a nonexistent
// record does — same status, same problem body — and every list and count must
// leave B out. Driven through the real controller and the real RLS transaction.
// DB-gated like the sibling integration suites.

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("finance per-dossier access", () => {
  const prisma = new PrismaService();
  const audit = new AuditService(prisma);
  const resolver = new DossierAccessResolver();
  const invoices = new InvoiceService(prisma, audit, resolver);
  const payments = new PaymentService(prisma, audit, resolver);
  const controller = new InvoiceController(invoices, payments);

  const cabinetId = randomUUID();
  const ownerUserId = randomUUID();
  const assistantUserId = randomUUID();
  const users = [ownerUserId, assistantUserId];

  let ownerMembershipId = "";
  let assistantMembershipId = "";
  let dossierA = "";
  let dossierB = "";
  let archivedDeniedDossier = "";
  let invoiceA = "";
  let invoiceB = "";

  const financePermissions: FunctionalPermission[] = [
    "invoice.view",
    "invoice.manage",
    "finance.view",
    "finance.manage",
    "dossier.view",
  ];

  function subject(
    permissions: readonly FunctionalPermission[],
    accessMode: DossierAccessMode,
  ): AuthzSubject {
    return { membershipStatus: "ACTIVE", accessMode, permissions: new Set(permissions) };
  }

  /** The request the auth layer would hand the controller, with a fixed id. */
  function ownerRequest(): TenantRequest {
    return {
      requestId: "req-finance-access",
      cabinetId,
      userId: ownerUserId,
      membershipId: ownerMembershipId,
      authzSubject: subject(financePermissions, "ALL_EXCEPT_DENIED"),
    };
  }

  function assistantRequest(): TenantRequest {
    return {
      requestId: "req-finance-access",
      cabinetId,
      userId: assistantUserId,
      membershipId: assistantMembershipId,
      authzSubject: subject(financePermissions, "ALL_EXCEPT_DENIED"),
    };
  }

  /** The status and problem body a controller call rejected with. */
  async function problemOf(call: Promise<unknown>): Promise<{ status: number; body: unknown }> {
    try {
      await call;
    } catch (error) {
      if (error instanceof ProblemDetailsException) {
        return { status: error.getStatus(), body: error.problem };
      }
      throw error;
    }
    throw new Error("expected the call to be refused");
  }

  const neverUsedResponse = {} as Response;
  const paymentBody = { amount: 10, method: "CASH", paidAt: "2026-09-01T00:00:00.000Z" };
  const listQuery = { page: "1", pageSize: "100" };

  async function newDossier(title: string, archived = false): Promise<string> {
    const dossier = await prisma.dossier.create({
      data: {
        cabinetId,
        internalReference: `F/${randomUUID().slice(0, 8)}`,
        title,
        ...(archived ? { status: "ARCHIVED" as const, archivedAt: new Date() } : {}),
      },
      select: { id: true },
    });
    return dossier.id;
  }

  async function ownerInvoice(dossierId: string, amount: number): Promise<string> {
    const created = await controller.create(ownerRequest(), dossierId, {
      amount,
      vatEnabled: false,
    });
    return created.id;
  }

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.cabinet.create({ data: { id: cabinetId, name: "مكتب الاختبار المالي" } });
    await prisma.user.createMany({
      data: users.map((id) => ({
        id,
        oidcSubject: `s-${id}`,
        email: `${id}@x.test`,
        displayName: "مستخدم تجريبي",
      })),
    });
    const owner = await prisma.membership.create({
      data: {
        cabinetId,
        userId: ownerUserId,
        status: "ACTIVE",
        rolePreset: "OWNER",
        accessMode: "ALL_EXCEPT_DENIED",
      },
      select: { id: true },
    });
    const assistant = await prisma.membership.create({
      data: {
        cabinetId,
        userId: assistantUserId,
        status: "ACTIVE",
        rolePreset: "FINANCE_EMPLOYEE",
        accessMode: "ALL_EXCEPT_DENIED",
      },
      select: { id: true },
    });
    ownerMembershipId = owner.id;
    assistantMembershipId = assistant.id;

    dossierA = await newDossier("ملف مسموح");
    dossierB = await newDossier("ملف محظور");
    archivedDeniedDossier = await newDossier("ملف محظور مؤرشف", true);

    // A is explicitly allowed. B is assigned AND explicitly denied: the deny
    // must win over the assignment and over the ALL_EXCEPT_DENIED mode.
    await prisma.dossierAccessRule.createMany({
      data: [
        { cabinetId, membershipId: assistantMembershipId, dossierId: dossierA, effect: "ALLOW" },
        { cabinetId, membershipId: assistantMembershipId, dossierId: dossierB, effect: "DENY" },
        {
          cabinetId,
          membershipId: assistantMembershipId,
          dossierId: archivedDeniedDossier,
          effect: "DENY",
        },
      ],
    });
    await prisma.dossierAssignment.create({
      data: { cabinetId, membershipId: assistantMembershipId, dossierId: dossierB },
    });

    invoiceA = await ownerInvoice(dossierA, 1000);
    invoiceB = await ownerInvoice(dossierB, 5000);
    await controller.recordPayment(ownerRequest(), invoiceB, paymentBody);
  });

  afterAll(async () => {
    await prisma.payment.deleteMany({ where: { cabinetId } });
    await prisma.invoice.deleteMany({ where: { cabinetId } });
    await prisma.dossierAssignment.deleteMany({ where: { cabinetId } });
    await prisma.dossierAccessRule.deleteMany({ where: { cabinetId } });
    await prisma.dossier.deleteMany({ where: { cabinetId } });
    await prisma.auditEvent.deleteMany({ where: { cabinetId } });
    await prisma.permissionGrant.deleteMany({ where: { cabinetId } });
    await prisma.membership.deleteMany({ where: { cabinetId } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.cabinet.deleteMany({ where: { id: cabinetId } });
    await prisma.$disconnect();
  });

  it("lists and counts only the invoices of dossiers the assistant may open", async () => {
    const page = await controller.list(assistantRequest(), listQuery);
    expect(page.items.map((invoice) => invoice.id)).toEqual([invoiceA]);
    expect(page.total).toBe(1);

    const filtered = await controller.list(assistantRequest(), {
      ...listQuery,
      dossierId: dossierB,
    });
    expect(filtered).toMatchObject({ items: [], total: 0 });
  });

  it("still shows the owner every invoice", async () => {
    const page = await controller.list(ownerRequest(), listQuery);
    expect(page.items.map((invoice) => invoice.id).sort()).toEqual([invoiceA, invoiceB].sort());
    expect(page.total).toBe(2);
    expect((await controller.findOne(ownerRequest(), invoiceB)).id).toBe(invoiceB);
    expect(await controller.getPayments(ownerRequest(), invoiceB)).toHaveLength(1);
  });

  it("answers a denied invoice exactly as a nonexistent one on every by-id route", async () => {
    const missing = randomUUID();
    const request = assistantRequest();

    // Each route is called for the denied invoice and for an id that exists
    // nowhere; the two refusals must be indistinguishable.
    const routes: Array<(id: string) => Promise<unknown>> = [
      (id) => controller.findOne(request, id),
      (id) => controller.downloadPdf(request, id, neverUsedResponse),
      (id) => controller.update(request, id, { notes: "تعديل" }),
      (id) => controller.issue(request, id),
      (id) => controller.cancel(request, id, { reason: "سبب الإلغاء" }),
      (id) => controller.recordPayment(request, id, paymentBody),
      (id) => controller.getPayments(request, id),
    ];

    for (const route of routes) {
      const deniedProblem = await problemOf(route(invoiceB));
      expect(deniedProblem.status).toBe(404);
      expect(deniedProblem).toEqual(await problemOf(route(missing)));
    }
  });

  it("refuses a denied dossier's invoice routes exactly as a nonexistent dossier's", async () => {
    const request = assistantRequest();
    const missing = randomUUID();

    const deniedList = await problemOf(controller.listForDossier(request, dossierB, listQuery));
    expect(deniedList.status).toBe(404);
    expect(deniedList).toEqual(
      await problemOf(controller.listForDossier(request, missing, listQuery)),
    );

    const body = { amount: 100, vatEnabled: false };
    const deniedCreate = await problemOf(controller.create(request, dossierB, body));
    expect(deniedCreate.status).toBe(404);
    expect(deniedCreate).toEqual(await problemOf(controller.create(request, missing, body)));
    // An archived file must not reveal itself through the 409 it would give
    // a caller who may open it.
    expect(await problemOf(controller.create(request, archivedDeniedDossier, body))).toEqual(
      deniedCreate,
    );
  });

  it("changes nothing and audits no export on a denied invoice", async () => {
    const before = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceB },
      select: { status: true, notes: true, version: true, updatedAt: true },
    });
    const paymentsBefore = await prisma.payment.count({ where: { invoiceId: invoiceB } });

    const request = assistantRequest();
    await problemOf(controller.update(request, invoiceB, { notes: "تعديل" }));
    await problemOf(controller.issue(request, invoiceB));
    await problemOf(controller.cancel(request, invoiceB, { reason: "سبب الإلغاء" }));
    await problemOf(controller.recordPayment(request, invoiceB, paymentBody));
    await problemOf(controller.downloadPdf(request, invoiceB, neverUsedResponse));

    expect(
      await prisma.invoice.findUniqueOrThrow({
        where: { id: invoiceB },
        select: { status: true, notes: true, version: true, updatedAt: true },
      }),
    ).toEqual(before);
    expect(await prisma.payment.count({ where: { invoiceId: invoiceB } })).toBe(paymentsBefore);
    expect(
      await prisma.auditEvent.count({
        where: { cabinetId, actorUserId: assistantUserId },
      }),
    ).toBe(0);
    expect(await prisma.invoice.count({ where: { cabinetId, dossierId: dossierB } })).toBe(1);
  });

  it("keeps every operation working on the allowed dossier", async () => {
    const request = assistantRequest();

    expect((await controller.findOne(request, invoiceA)).id).toBe(invoiceA);
    const tab = await controller.listForDossier(request, dossierA, listQuery);
    expect(tab.items.map((invoice) => invoice.id)).toEqual([invoiceA]);

    const updated = await controller.update(request, invoiceA, { notes: "ملاحظة" });
    expect(updated.notes).toBe("ملاحظة");
    await controller.issue(request, invoiceA);

    const paid = await controller.recordPayment(request, invoiceA, paymentBody);
    expect(paid.paidAmount).toBe(10);
    expect(await controller.getPayments(request, invoiceA)).toHaveLength(1);

    const created = await controller.create(request, dossierA, {
      amount: 200,
      vatEnabled: true,
    });
    expect(created.dossierId).toBe(dossierA);

    const headers: Record<string, string> = {};
    let sent: unknown;
    const response = {
      setHeader: (name: string, value: string) => {
        headers[name] = value;
      },
      end: (bytes: unknown) => {
        sent = bytes;
      },
    } as unknown as Response;
    await controller.downloadPdf(request, invoiceA, response);
    expect(headers["Content-Type"]).toBe("application/pdf");
    expect(sent).toBeDefined();
  });
});
