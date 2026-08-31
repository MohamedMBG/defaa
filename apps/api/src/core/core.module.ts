import { Module } from "@nestjs/common";

import { AuditService } from "../audit/audit.service.js";
import { PrismaService } from "../prisma.service.js";

/**
 * Shared infrastructure only. Feature modules import this explicitly instead
 * of reaching into AppModule, which keeps their persistence and audit
 * dependencies visible at the module boundary.
 */
@Module({
  providers: [PrismaService, AuditService],
  exports: [PrismaService, AuditService],
})
export class CoreModule {}
