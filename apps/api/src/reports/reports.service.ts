import {
  CABINET_DEFAULT_TIME_ZONE,
  hasPermission,
  type AuthzSubject,
  type DossierCategory,
  type PartyType,
} from "@defaa/contracts";
import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";

// shortcut: top 20 stored city labels plus missing, when firms need normalized full-city reporting add a city catalogue and paged drill-down.
export const REPORT_CITY_LIMIT = 20;

export interface ReportsContext {
  cabinetId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
}

export interface ReportPeriod {
  from?: string;
  to?: string;
}

const zoneFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: CABINET_DEFAULT_TIME_ZONE,
  timeZoneName: "shortOffset",
});

/** Midnight in the cabinet timezone, even when Morocco changes UTC offset. */
export function reportDayStart(day: string): Date {
  const utc = new Date(`${day}T00:00:00.000Z`);
  const zone = zoneFormatter.formatToParts(utc).find((part) => part.type === "timeZoneName")?.value;
  const match = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(zone ?? "");
  if (!match) throw new Error("Unsupported cabinet time-zone offset");
  const minutes = (Number(match[2]) * 60 + Number(match[3] ?? 0)) * (match[1] === "+" ? 1 : -1);
  return new Date(utc.getTime() - minutes * 60_000);
}

function periodWindow(period: ReportPeriod): Prisma.DateTimeNullableFilter | undefined {
  if (!period.from && !period.to) return undefined;
  const nextDay = period.to ? new Date(`${period.to}T00:00:00.000Z`) : null;
  nextDay?.setUTCDate(nextDay.getUTCDate() + 1);
  return {
    ...(period.from ? { gte: reportDayStart(period.from) } : {}),
    ...(nextDay ? { lt: reportDayStart(nextDay.toISOString().slice(0, 10)) } : {}),
  };
}

export interface ReportsOverview {
  dossiers: {
    total: number;
    byCategory: { category: DossierCategory; count: number }[];
    byCity: { city: string | null; count: number }[];
    cityLimit: number;
  } | null;
  clients: {
    total: number;
    byType: { type: PartyType; count: number }[];
  } | null;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  async overview(context: ReportsContext, period: ReportPeriod = {}): Promise<ReportsOverview> {
    const canViewDossiers = hasPermission(context.actorSubject, "dossier.view");
    const canViewClients = hasPermission(context.actorSubject, "client.view");

    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const [dossiers, clients] = await Promise.all([
        canViewDossiers ? this.dossierBreakdown(tx, context, period) : null,
        canViewClients ? this.clientBreakdown(tx, period) : null,
      ]);
      return { dossiers, clients };
    });
  }

  private async dossierBreakdown(
    tx: Prisma.TransactionClient,
    context: ReportsContext,
    period: ReportPeriod,
  ): Promise<NonNullable<ReportsOverview["dossiers"]>> {
    const ids = await this.dossierAccess.accessibleDossierIdsForCabinet(
      tx,
      context.actorSubject,
      context.actorMembershipId,
    );
    const window = periodWindow(period);
    const where: Prisma.DossierWhereInput = {
      id: { in: ids },
      archivedAt: null,
      ...(window ? { openedAt: window } : {}),
    };

    // City is free text, so each stored spelling remains a separate group.
    const [total, categoryRows, cityRows, missingCityCount] = await Promise.all([
      tx.dossier.count({ where }),
      tx.dossier.groupBy({ by: ["category"], where, _count: { _all: true } }),
      tx.dossier.groupBy({
        by: ["city"],
        where: { ...where, city: { not: null } },
        _count: { _all: true },
        orderBy: { _count: { city: "desc" } },
        take: REPORT_CITY_LIMIT,
      }),
      tx.dossier.count({ where: { ...where, city: null } }),
    ]);

    const byCity = cityRows.map(({ city, _count }) => ({ city, count: _count._all }));
    if (missingCityCount > 0) byCity.push({ city: null, count: missingCityCount });

    return {
      total,
      byCategory: categoryRows
        .map(({ category, _count }) => ({ category, count: _count._all }))
        .sort((a, b) => b.count - a.count),
      byCity,
      cityLimit: REPORT_CITY_LIMIT,
    };
  }

  private async clientBreakdown(
    tx: Prisma.TransactionClient,
    period: ReportPeriod,
  ): Promise<NonNullable<ReportsOverview["clients"]>> {
    const window = periodWindow(period);
    const where: Prisma.ClientWhereInput = {
      archivedAt: null,
      ...(window ? { clientSince: window } : {}),
    };
    const [total, rows] = await Promise.all([
      tx.client.count({ where }),
      tx.party.groupBy({
        by: ["type"],
        where: { clients: { some: where } },
        _count: { _all: true },
        orderBy: { type: "asc" },
      }),
    ]);

    return {
      total,
      byType: rows.map(({ type, _count }) => ({ type, count: _count._all })),
    };
  }
}
