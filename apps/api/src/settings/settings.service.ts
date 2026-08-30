import type { AuthzSubject, CabinetSettings, CabinetSettingsUpdate } from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";

import { AuditService } from "../audit/audit.service.js";
import { PrismaService } from "../prisma.service.js";

export interface SettingsContext {
  cabinetId: string;
  actorUserId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(context: SettingsContext): Promise<CabinetSettings> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const cabinet = await tx.cabinet.findUnique({
        where: { id: context.cabinetId },
        select: { name: true, addressLine: true, iceNumber: true, timezone: true },
      });

      if (!cabinet) throw new Error("Active cabinet disappeared");
      const preferences = await tx.membership.findFirst({
        where: { userId: context.actorUserId },
        select: { notifEmail: true, notifDeadline: true, notifAssignment: true },
      });

      return {
        name: cabinet.name,
        address: cabinet.addressLine ?? "",
        ice: cabinet.iceNumber ?? "",
        timezone: cabinet.timezone,
        notifEmail: preferences?.notifEmail ?? true,
        notifDeadline: preferences?.notifDeadline ?? true,
        notifAssignment: preferences?.notifAssignment ?? false,
      };
    });
  }

  async update(context: SettingsContext, input: CabinetSettingsUpdate): Promise<CabinetSettings> {
    const settings = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      await tx.cabinet.update({
        where: { id: context.cabinetId },
        data: {
          name: input.name,
          addressLine: input.address,
          iceNumber: input.ice,
          timezone: input.timezone,
        },
      });
      await tx.membership.updateMany({
        where: { userId: context.actorUserId },
        data: {
          notifEmail: input.notifEmail,
          notifDeadline: input.notifDeadline,
          notifAssignment: input.notifAssignment,
        },
      });
      const cabinet = await tx.cabinet.findUnique({
        where: { id: context.cabinetId },
        select: { name: true, addressLine: true, iceNumber: true, timezone: true },
      });
      const preferences = await tx.membership.findFirst({
        where: { userId: context.actorUserId },
        select: { notifEmail: true, notifDeadline: true, notifAssignment: true },
      });
      if (!cabinet) throw new Error("Active cabinet disappeared");
      return {
        name: cabinet.name,
        address: cabinet.addressLine ?? "",
        ice: cabinet.iceNumber ?? "",
        timezone: cabinet.timezone,
        notifEmail: preferences?.notifEmail ?? true,
        notifDeadline: preferences?.notifDeadline ?? true,
        notifAssignment: preferences?.notifAssignment ?? false,
      };
    });

    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "cabinet.settings_updated",
      requestId: context.requestId,
      metadata: {
        fields: [
          "name",
          "address",
          "ice",
          "timezone",
          "notifEmail",
          "notifDeadline",
          "notifAssignment",
        ],
      },
    });
    return settings;
  }
}
