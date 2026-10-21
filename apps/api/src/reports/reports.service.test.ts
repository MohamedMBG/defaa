import "reflect-metadata";
import type { AuthzSubject, FunctionalPermission } from "@defaa/contracts";
import type { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

import { REQUIRE_PERMISSION } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import type { TenantRequest } from "../request-context.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";
import { ReportsController } from "./reports.controller.js";
import {
  REPORT_CITY_LIMIT,
  ReportsService,
  reportDayStart,
  type ReportsContext,
} from "./reports.service.js";

function subject(permissions: FunctionalPermission[]): AuthzSubject {
  return {
    membershipStatus: "ACTIVE",
    accessMode: "ALL_EXCEPT_DENIED",
    permissions: new Set(permissions),
  };
}

function context(permissions: FunctionalPermission[]): ReportsContext {
  return {
    cabinetId: "11111111-1111-1111-1111-111111111111",
    actorMembershipId: "22222222-2222-2222-2222-222222222222",
    actorSubject: subject(permissions),
  };
}

describe("ReportsService", () => {
  it("aggregates only accessible non-archived files and non-archived clients", async () => {
    const dossierCount = vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
      where.city === null ? 1 : 3,
    );
    const dossierGroupBy = vi.fn(async ({ by }: { by: string[] }) =>
      by[0] === "category"
        ? [{ category: "CIVIL", _count: { _all: 2 } }]
        : [{ city: "الرباط", _count: { _all: 2 } }],
    );
    const clientCount = vi.fn(async () => 2);
    const partyGroupBy = vi.fn(async () => [
      { type: "PERSON", _count: { _all: 1 } },
      { type: "COMPANY", _count: { _all: 1 } },
    ]);
    const tx = {
      dossier: { count: dossierCount, groupBy: dossierGroupBy },
      client: { count: clientCount },
      party: { groupBy: partyGroupBy },
    } as unknown as Prisma.TransactionClient;
    const withTenant = vi.fn(
      async (
        _cabinetId: string,
        work: (transaction: Prisma.TransactionClient) => Promise<unknown>,
      ) => work(tx),
    );
    const accessibleDossierIdsForCabinet = vi.fn().mockResolvedValue(["visible-dossier"]);
    const reports = new ReportsService(
      { withTenant } as unknown as PrismaService,
      { accessibleDossierIdsForCabinet } as unknown as DossierAccessResolver,
    );

    const result = await reports.overview(context(["report.view", "dossier.view", "client.view"]));

    expect(result.dossiers).toEqual({
      total: 3,
      byCategory: [{ category: "CIVIL", count: 2 }],
      byCity: [
        { city: "الرباط", count: 2 },
        { city: null, count: 1 },
      ],
      cityLimit: REPORT_CITY_LIMIT,
    });
    expect(result.clients).toEqual({
      total: 2,
      byType: [
        { type: "PERSON", count: 1 },
        { type: "COMPANY", count: 1 },
      ],
    });
    expect(accessibleDossierIdsForCabinet).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ permissions: expect.any(Set) }),
      "22222222-2222-2222-2222-222222222222",
    );
    expect(dossierCount).toHaveBeenCalledWith({
      where: { id: { in: ["visible-dossier"] }, archivedAt: null },
    });
    expect(dossierGroupBy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        by: ["city"],
        take: REPORT_CITY_LIMIT,
        where: {
          id: { in: ["visible-dossier"] },
          archivedAt: null,
          city: { not: null },
        },
      }),
    );
    expect(partyGroupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { clients: { some: { archivedAt: null } } } }),
    );
  });

  it("omits each section unless the member also has its data permission", async () => {
    const dossierGroupBy = vi.fn();
    const partyGroupBy = vi.fn();
    const tx = {
      dossier: { count: vi.fn(), groupBy: dossierGroupBy },
      client: { count: vi.fn() },
      party: { groupBy: partyGroupBy },
    } as unknown as Prisma.TransactionClient;
    const withTenant = vi.fn(
      async (
        _cabinetId: string,
        work: (transaction: Prisma.TransactionClient) => Promise<unknown>,
      ) => work(tx),
    );
    const accessibleDossierIdsForCabinet = vi.fn();
    const reports = new ReportsService(
      { withTenant } as unknown as PrismaService,
      { accessibleDossierIdsForCabinet } as unknown as DossierAccessResolver,
    );

    await expect(reports.overview(context(["report.view"]))).resolves.toEqual({
      dossiers: null,
      clients: null,
    });
    expect(accessibleDossierIdsForCabinet).not.toHaveBeenCalled();
    expect(dossierGroupBy).not.toHaveBeenCalled();
    expect(partyGroupBy).not.toHaveBeenCalled();
  });

  it("filters dossier opening and client relationship dates using inclusive Casablanca days", async () => {
    const dossierCount = vi.fn().mockResolvedValue(0);
    const dossierGroupBy = vi.fn().mockResolvedValue([]);
    const clientCount = vi.fn().mockResolvedValue(0);
    const partyGroupBy = vi.fn().mockResolvedValue([]);
    const tx = {
      dossier: { count: dossierCount, groupBy: dossierGroupBy },
      client: { count: clientCount },
      party: { groupBy: partyGroupBy },
    } as unknown as Prisma.TransactionClient;
    const reports = new ReportsService(
      {
        withTenant: async (
          _cabinetId: string,
          work: (transaction: Prisma.TransactionClient) => Promise<unknown>,
        ) => work(tx),
      } as unknown as PrismaService,
      {
        accessibleDossierIdsForCabinet: async () => ["visible-dossier"],
      } as unknown as DossierAccessResolver,
    );

    await reports.overview(context(["report.view", "dossier.view", "client.view"]), {
      from: "2026-03-01",
      to: "2026-04-01",
    });

    const window = {
      gte: new Date("2026-03-01T00:00:00.000Z"),
      lt: new Date("2026-04-01T23:00:00.000Z"),
    };
    expect(dossierCount).toHaveBeenCalledWith({
      where: expect.objectContaining({ openedAt: window }),
    });
    expect(dossierGroupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ openedAt: window }) }),
    );
    expect(clientCount).toHaveBeenCalledWith({ where: { archivedAt: null, clientSince: window } });
    expect(partyGroupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { clients: { some: { archivedAt: null, clientSince: window } } },
      }),
    );
    expect(reportDayStart("2026-04-01")).toEqual(new Date("2026-03-31T23:00:00.000Z"));
  });
});

it("requires report.view at the API route", () => {
  expect(Reflect.getMetadata(REQUIRE_PERMISSION, ReportsController.prototype.overview)).toBe(
    "report.view",
  );
});

it("rejects invalid and reversed report periods before querying", () => {
  const overview = vi.fn();
  const controller = new ReportsController({ overview } as unknown as ReportsService);
  const request = {
    cabinetId: "cabinet",
    membershipId: "member",
    authzSubject: subject(["report.view"]),
  } as TenantRequest;
  for (const period of [
    { from: "2026-02-30" },
    { from: "2026-04-02", to: "2026-04-01" },
    { from: "2026-01-01", extra: "ignored" },
  ]) {
    expect(() => controller.overview(request, period)).toThrow(ProblemDetailsException);
  }
  expect(overview).not.toHaveBeenCalled();
});
