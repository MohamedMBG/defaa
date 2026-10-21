import { type MiddlewareConsumer, Module, type NestModule } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";

import { AssistantModule } from "./assistant/assistant.module.js";
import { AuditService } from "./audit/audit.service.js";
import { ActivityController } from "./activity/activity.controller.js";
import { ActivityService } from "./activity/activity.service.js";
import { AuthContextMiddleware } from "./auth/auth-context.middleware.js";
import { AUTH_SESSION_CONFIG, provideAuthSessionConfig } from "./auth/auth-session.config.js";
import { AuthController } from "./auth/auth.controller.js";
import { AuthService } from "./auth/auth.service.js";
import { oidcClientProvider } from "./auth/oidc.providers.js";
import { SessionIdentityService } from "./auth/session-identity.service.js";
import { SessionService } from "./auth/session.service.js";
import { ClientController } from "./clients/client.controller.js";
import { ClientService } from "./clients/client.service.js";
import { DeadlineController } from "./deadlines/deadline.controller.js";
import { DeadlineService } from "./deadlines/deadline.service.js";
import { DocumentModule } from "./documents/document.module.js";
import { ProceduralDocumentModule } from "./procedural-documents/procedural-document.module.js";
import { InvoiceController } from "./invoices/invoice.controller.js";
import { InvoiceService } from "./invoices/invoice.service.js";
import { PaymentService } from "./invoices/payment.service.js";
import { DossierAccessRuleController } from "./dossiers/access-rule.controller.js";
import { DossierAccessRuleService } from "./dossiers/access-rule.service.js";
import { DossierAssignmentService } from "./dossiers/assignment.service.js";
import { DossierController } from "./dossiers/dossier.controller.js";
import { DossierService } from "./dossiers/dossier.service.js";
import { HealthController } from "./health.controller.js";
import { LegalKnowledgeModule } from "./legal-knowledge/legal-knowledge.module.js";
import { HearingController } from "./hearings/hearing.controller.js";
import { HearingService } from "./hearings/hearing.service.js";
import { CasePartyService } from "./parties/case-party.service.js";
import { DossierAccessResolver } from "./parties/dossier-access.resolver.js";
import { PartyController } from "./parties/party.controller.js";
import { PartyService } from "./parties/party.service.js";
import { PermissionsGuard } from "./permissions.guard.js";
import { PrismaService } from "./prisma.service.js";
import { RequestContextMiddleware } from "./request-context.middleware.js";
import { CustomRoleService } from "./team/custom-role.service.js";
import { InvitationService } from "./team/invitation.service.js";
import { TeamController } from "./team/team.controller.js";
import { TeamService } from "./team/team.service.js";
import { TaskController } from "./tasks/task.controller.js";
import { TaskService } from "./tasks/task.service.js";
import { NotificationController } from "./notifications/notification.controller.js";
import { NotificationService } from "./notifications/notification.service.js";
import { NotificationFileController } from "./notification-files/notification-file.controller.js";
import { NotificationFileService } from "./notification-files/notification-file.service.js";
import { EnforcementFileController } from "./enforcement-files/enforcement-file.controller.js";
import { EnforcementFileService } from "./enforcement-files/enforcement-file.service.js";
import { SettingsController } from "./settings/settings.controller.js";
import { SettingsService } from "./settings/settings.service.js";
import { LicenseController } from "./licensing/license.controller.js";
import { LicenseService } from "./licensing/license.service.js";
import { LicenseGuard } from "./licensing/license.guard.js";
import { LICENSE_CONFIG, provideLicenseConfig } from "./licensing/license.config.js";
import { ReportsModule } from "./reports/reports.module.js";

/**
 * Request ceilings. The baseline is generous — an ordinary screen fans out into
 * several reads at once and must never be throttled — and the routes that hand
 * out or consume credentials carry their own far stricter limit through
 * `@Throttle` (see AuthController).
 *
 * The counter is per API instance and in memory. That is honest for a single
 * deployed instance and is the floor for several: an attacker spread across
 * instances gets the limit once per instance, which still turns an unbounded
 * password-guessing loop into a slow one. Redis-backed storage is the upgrade
 * when the API is scaled out.
 */
@Module({
  imports: [
    ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 300 }]),
    AssistantModule,
    LegalKnowledgeModule,
    DocumentModule,
    ProceduralDocumentModule,
    ReportsModule,
  ],
  controllers: [
    HealthController,
    AuthController,
    TeamController,
    PartyController,
    ClientController,
    DossierController,
    DossierAccessRuleController,
    HearingController,
    DeadlineController,
    TaskController,
    InvoiceController,
    ActivityController,
    NotificationController,
    NotificationFileController,
    EnforcementFileController,
    SettingsController,
    LicenseController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: LicenseGuard },
    { provide: LICENSE_CONFIG, useFactory: provideLicenseConfig },
    LicenseService,
    { provide: AUTH_SESSION_CONFIG, useFactory: provideAuthSessionConfig },
    oidcClientProvider,
    PrismaService,
    SessionService,
    SessionIdentityService,
    AuthService,
    AuditService,
    TeamService,
    InvitationService,
    CustomRoleService,
    DossierAccessResolver,
    PartyService,
    CasePartyService,
    ClientService,
    DossierService,
    DossierAssignmentService,
    DossierAccessRuleService,
    HearingService,
    DeadlineService,
    TaskService,
    InvoiceService,
    PaymentService,
    ActivityService,
    NotificationService,
    NotificationFileService,
    EnforcementFileService,
    SettingsService,
  ],
  exports: [PrismaService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware, AuthContextMiddleware).forRoutes("{*path}");
  }
}
