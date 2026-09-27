import { Injectable } from "@nestjs/common";

import { PrismaService } from "../prisma.service.js";

export interface CreateSessionInput {
  userId: string;
  membershipId: string;
  cabinetId: string;
  ttlSeconds: number;
  now: Date;
}

/** A valid session with the membership fields the auth middleware needs. */
export interface ResolvedSession {
  id: string;
  userId: string;
  membership: {
    id: string;
    cabinetId: string;
    status: string;
    accessMode: string;
    permissions: { permission: string }[];
  };
}

/**
 * The authoritative session store. Session resolution runs before the tenant
 * context is known, so it reads by primary key under the auth bootstrap role
 * ({@link PrismaService.withAuthBootstrap}) — RLS on `sessions` still confines
 * any in-cabinet session query elsewhere.
 */
@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateSessionInput): Promise<{ id: string; expiresAt: Date }> {
    const expiresAt = new Date(input.now.getTime() + input.ttlSeconds * 1000);
    return this.prisma.withAuthBootstrap((tx) =>
      tx.session.create({
        data: {
          userId: input.userId,
          membershipId: input.membershipId,
          cabinetId: input.cabinetId,
          expiresAt,
        },
        select: { id: true, expiresAt: true },
      }),
    );
  }

  /** Returns the session only when it exists, is not revoked, and is unexpired. */
  async findValid(sessionId: string, now: Date): Promise<ResolvedSession | null> {
    return this.prisma.withAuthBootstrap((tx) =>
      tx.session.findFirst({
        where: { id: sessionId, revokedAt: null, expiresAt: { gt: now } },
        select: {
          id: true,
          userId: true,
          membership: {
            select: {
              id: true,
              cabinetId: true,
              status: true,
              accessMode: true,
              permissions: { select: { permission: true } },
            },
          },
        },
      }),
    );
  }

  async revoke(sessionId: string, now: Date): Promise<void> {
    await this.prisma.withAuthBootstrap((tx) =>
      tx.session.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: { revokedAt: now },
      }),
    );
  }
}
