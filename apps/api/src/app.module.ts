import { type MiddlewareConsumer, Module, type NestModule } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

import { HealthController } from "./health.controller.js";
import { PermissionsGuard } from "./permissions.guard.js";
import { RequestContextMiddleware } from "./request-context.middleware.js";

@Module({
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: PermissionsGuard }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes("*");
  }
}
