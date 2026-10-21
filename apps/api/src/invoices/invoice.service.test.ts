import { randomUUID } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import type { InvoiceContext } from "./invoice.service.js";
import { InvoiceService } from "./invoice.service.js";

const cabinetId = randomUUID();
const actorUserId = randomUUID();
const invoiceId = randomUUID();

function context(): InvoiceContext {
  return {
    cabinetId,
    actorUserId,
    actorMembershipId: randomUUID(),
    actorSubject: {
      membershipStatus: "ACTIVE",
      accessMode: "ALL_NON_RESTRICTED",
      permissions: new Set(["invoice.view"]),
    },
    requestId: "req-invoice-download",
  };
}

describe("InvoiceService.download", () => {
  it("reads the global actor identity outside the tenant transaction", async () => {
    const invoice = {
      id: invoiceId,
      dossierId: randomUUID(),
      invoiceNumber: "INV-2026-0001",
      amount: { toString: () => "1000" },
      vatEnabled: true,
      status: "ISSUED",
      issuedAt: new Date("2026-08-30T00:00:00.000Z"),
      notes: null,
      payments: [{ amount: { toString: () => "200" } }],
      cabinet: { name: "مكتب الاختبار" },
      dossier: {
        caseParties: [{ party: { displayName: "الموكل التجريبي" } }],
      },
    };
    const findActor = vi.fn().mockResolvedValue({ displayName: "الأستاذ التجريبي" });
    const recordAudit = vi.fn().mockResolvedValue(undefined);
    const withTenant = vi.fn(async (_cabinetId: string, work: (tx: unknown) => Promise<unknown>) =>
      work({
        invoice: { findFirst: vi.fn().mockResolvedValue(invoice) },
        // The tenant database role must never query global identities.
        user: { findUnique: vi.fn(() => Promise.reject(new Error("tenant user lookup"))) },
      }),
    );
    const prisma = { withTenant, user: { findUnique: findActor } };
    const dossierAccess = { canAccess: vi.fn().mockResolvedValue(true) };
    const service = new InvoiceService(
      prisma as never,
      { record: recordAudit } as never,
      dossierAccess as never,
    );

    await expect(service.download(context(), invoiceId)).resolves.toMatchObject({
      businessName: "مكتب الاختبار",
      lawyerName: "الأستاذ التجريبي",
      clientName: "الموكل التجريبي",
      totalAmount: 1200,
      remainingBalance: 1000,
    });
    expect(findActor).toHaveBeenCalledWith({
      where: { id: actorUserId },
      select: { displayName: true },
    });
    expect(recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "invoice.download", metadata: { invoiceId } }),
    );
  });

  it("answers null and audits nothing for an invoice on a dossier the caller may not open", async () => {
    const dossierId = randomUUID();
    const findFirst = vi.fn().mockResolvedValue({
      id: invoiceId,
      dossierId,
      invoiceNumber: "INV-2026-0002",
      amount: { toString: () => "500" },
      vatEnabled: false,
      status: "ISSUED",
      issuedAt: null,
      notes: null,
      payments: [],
      cabinet: { name: "مكتب الاختبار" },
      dossier: { caseParties: [] },
    });
    const withTenant = vi.fn(async (_cabinetId: string, work: (tx: unknown) => Promise<unknown>) =>
      work({ invoice: { findFirst } }),
    );
    const recordAudit = vi.fn();
    const canAccess = vi.fn().mockResolvedValue(false);
    const service = new InvoiceService(
      { withTenant, user: { findUnique: vi.fn() } } as never,
      { record: recordAudit } as never,
      { canAccess } as never,
    );

    await expect(service.download(context(), invoiceId)).resolves.toBeNull();
    expect(canAccess).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.any(String),
      dossierId,
    );
    expect(recordAudit).not.toHaveBeenCalled();
  });
});
