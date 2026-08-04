import { type MiddlewareConsumer, Module, type NestModule } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

import { AuthContextMiddleware } from "./auth/auth-context.middleware.js";
import { AUTH_SESSION_CONFIG, provideAuthSessionConfig } from "./auth/auth-session.config.js";
import { AuthController } from "./auth/auth.controller.js";
import { AuthService } from "./auth/auth.service.js";
import { oidcClientProvider } from "./auth/oidc.providers.js";
import { SessionService } from "./auth/session.service.js";
import { HealthController } from "./health.controller.js";
import { PermissionsGuard } from "./permissions.guard.js";
import { PrismaService } from "./prisma.service.js";
import { RequestContextMiddleware } from "./request-context.middleware.js";

@Module({
  controllers: [HealthController, AuthController],
  providers: [
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: AUTH_SESSION_CONFIG, useFactory: provideAuthSessionConfig },
    oidcClientProvider,
    PrismaService,
    SessionService,
    AuthService,
  ],
  exports: [PrismaService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware, AuthContextMiddleware).forRoutes("*");
  }
}
