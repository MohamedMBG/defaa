import { Injectable, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Prisma client wired for tenant Row-Level Security. Every tenant-scoped query
 * must run through {@link withTenant}, which opens a transaction, drops the
 * connection to the non-superuser `dossier_app` role, and sets the
 * `app.current_cabinet_id` GUC the RLS policies key on (migration
 * `20260803120000_tenant_rls`). `SET LOCAL` confines both to the transaction so
 * pooled connections never leak tenant context between requests.
 *
 * Dropping to `dossier_app` here means RLS is enforced even when the process
 * connects as a superuser (local/CI), matching how the RLS integration test
 * proves isolation. In production the app connects as `dossier_app` directly and
 * the role change is a harmless no-op.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Runs `work` scoped to one cabinet under RLS. `cabinetId` must be a UUID; it
   * is passed as a bound parameter to `set_config`, never string-interpolated.
   */
  async withTenant<T>(
    cabinetId: string,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (!UUID_PATTERN.test(cabinetId)) {
      throw new Error("withTenant requires a UUID cabinetId");
    }

    return this.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE dossier_app");
      await tx.$executeRaw`SELECT set_config('app.current_cabinet_id', ${cabinetId}, true)`;
      return work(tx);
    });
  }

  /**
   * Runs `work` on the auth bootstrap role (migration
   * `20260916120000_auth_bootstrap_role`), for the queries that necessarily
   * precede a tenant context: resolving a session from its id, finding the
   * membership an email signs in to, consuming an invitation, and creating the
   * cabinet a sign-up will then be scoped to.
   *
   * `dossier_auth` holds permissive policies on exactly those tables — users,
   * cabinets, memberships, permission grants, sessions, invitations — and
   * nothing else. `SET LOCAL` confines the role change to this transaction, so
   * the privilege is never held by a connection outside it, and no query that
   * has a cabinet to be scoped to should use this: that is {@link withTenant}.
   *
   * This replaces an earlier implicit arrangement where the same queries ran on
   * the base connection and worked only because that connection was a
   * superuser. A managed database gives the application the database owner
   * instead, and `FORCE ROW LEVEL SECURITY` binds the owner too.
   */
  async withAuthBootstrap<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE dossier_auth");
      return work(tx);
    });
  }
}
