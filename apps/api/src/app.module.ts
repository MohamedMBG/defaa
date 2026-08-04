import { type MiddlewareConsumer, Module, type NestModule } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

import { AuthContextMiddleware } from "./auth/auth-context.middleware.js";
import { AUTH_SESSION_CONFIG, provideAuthSessionConfig } from "./auth/auth-session.config.js";
import { SessionService } from "./auth/session.service.js";
import { HealthController } from "./health.controller.js";
import { PermissionsGuard } from "./permissions.guard.js";
import { PrismaService } from "./prisma.service.js";
import { RequestContextMiddleware } from "./request-context.middleware.js";

@Module({
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: AUTH_SESSION_CONFIG, useFactory: provideAuthSessionConfig },
    PrismaService,
    SessionService,
  ],
  exports: [PrismaService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware, AuthContextMiddleware).forRoutes("*");
  }
}
