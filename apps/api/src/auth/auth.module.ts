import { Module } from "@nestjs/common";

import { CoreModule } from "../core/core.module.js";
import { SecurityModule } from "../security/security.module.js";
import { TeamModule } from "../team/team.module.js";
import { AuthContextMiddleware } from "./auth-context.middleware.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { SessionIdentityService } from "./session-identity.service.js";
import { SessionService } from "./session.service.js";

@Module({
  imports: [CoreModule, SecurityModule, TeamModule],
  controllers: [AuthController],
  providers: [AuthContextMiddleware, AuthService, SessionIdentityService, SessionService],
  // AppModule configures AuthContextMiddleware at the application boundary;
  // Nest resolves its dependencies from AuthModule's public contract.
  exports: [AuthContextMiddleware, SessionService],
})
export class AuthModule {}
