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
}
