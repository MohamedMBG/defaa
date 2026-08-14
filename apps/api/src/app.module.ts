import { type MiddlewareConsumer, Module, type NestModule } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

import { AuditService } from "./audit/audit.service.js";
import { AuthContextMiddleware } from "./auth/auth-context.middleware.js";
import { AUTH_SESSION_CONFIG, provideAuthSessionConfig } from "./auth/auth-session.config.js";
import { AuthController } from "./auth/auth.controller.js";
import { AuthService } from "./auth/auth.service.js";
import { oidcClientProvider } from "./auth/oidc.providers.js";
import { SessionIdentityService } from "./auth/session-identity.service.js";
import { SessionService } from "./auth/session.service.js";
import { ClientController } from "./clients/client.controller.js";
import { ClientService } from "./clients/client.service.js";
import { DossierAccessRuleController } from "./dossiers/access-rule.controller.js";
import { DossierAccessRuleService } from "./dossiers/access-rule.service.js";
import { DossierAssignmentService } from "./dossiers/assignment.service.js";
import { DossierController } from "./dossiers/dossier.controller.js";
import { DossierService } from "./dossiers/dossier.service.js";
import { HealthController } from "./health.controller.js";
import { CasePartyService } from "./parties/case-party.service.js";
import { DossierAccessResolver } from "./parties/dossier-access.resolver.js";
import { PartyController } from "./parties/party.controller.js";
import { PartyService } from "./parties/party.service.js";
import { PermissionsGuard } from "./permissions.guard.js";
import { PrismaService } from "./prisma.service.js";
import { RequestContextMiddleware } from "./request-context.middleware.js";
import { InvitationService } from "./team/invitation.service.js";
import { TeamController } from "./team/team.controller.js";
import { TeamService } from "./team/team.service.js";

@Module({
  controllers: [
    HealthController,
    AuthController,
    TeamController,
    PartyController,
    ClientController,
    DossierController,
    DossierAccessRuleController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: AUTH_SESSION_CONFIG, useFactory: provideAuthSessionConfig },
    oidcClientProvider,
    PrismaService,
    SessionService,
    SessionIdentityService,
    AuthService,
    AuditService,
    TeamService,
    InvitationService,
    DossierAccessResolver,
    PartyService,
    CasePartyService,
    ClientService,
    DossierService,
    DossierAssignmentService,
    DossierAccessRuleService,
  ],
  exports: [PrismaService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware, AuthContextMiddleware).forRoutes("*");
  }
}
