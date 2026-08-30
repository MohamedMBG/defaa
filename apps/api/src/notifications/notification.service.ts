import type { AuthzSubject, NotificationListQuery } from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";

import { PrismaService } from "../prisma.service.js";

export interface NotificationContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

@Injectable()
export class NotificationService {
  constructor(private readonly prisma: PrismaService) {}

  async list(context: NotificationContext, query: NotificationListQuery) {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const where = {
        membershipId: context.actorMembershipId,
        ...(query.unreadOnly ? { readAt: null } : {}),
      };
      const [items, total] = await Promise.all([
        tx.notification.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tx.notification.count({ where }),
      ]);
      return { items, total, page: query.page, pageSize: query.pageSize };
    });
  }

  async markRead(context: NotificationContext, id: string, read: boolean): Promise<void> {
    await this.prisma.withTenant(context.cabinetId, async (tx) => {
      await tx.notification.updateMany({
        where: { id, membershipId: context.actorMembershipId },
        data: { readAt: read ? new Date() : null },
      });
    });
  }
}
