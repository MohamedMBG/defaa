import type { StorageConfig } from "@dossier-calm/config";
import { type MiddlewareConsumer, Module, type NestModule } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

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
import { DocumentController } from "./documents/document.controller.js";
import { DocumentService } from "./documents/document.service.js";
import { InvoiceController } from "./invoices/invoice.controller.js";
import { InvoiceService } from "./invoices/invoice.service.js";
import { PaymentService } from "./invoices/payment.service.js";
import {
  provideStorageConfig,
  StorageService,
  STORAGE_CONFIG,
} from "./documents/storage.service.js";
import { DossierAccessRuleController } from "./dossiers/access-rule.controller.js";
import { DossierAccessRuleService } from "./dossiers/access-rule.service.js";
import { DossierAssignmentService } from "./dossiers/assignment.service.js";
import { DossierController } from "./dossiers/dossier.controller.js";
import { DossierService } from "./dossiers/dossier.service.js";
import { HealthController } from "./health.controller.js";
import { HearingController } from "./hearings/hearing.controller.js";
import { HearingService } from "./hearings/hearing.service.js";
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
import { TaskController } from "./tasks/task.controller.js";
import { TaskService } from "./tasks/task.service.js";
import { NotificationController } from "./notifications/notification.controller.js";
import { NotificationService } from "./notifications/notification.service.js";
import { SettingsController } from "./settings/settings.controller.js";
import { SettingsService } from "./settings/settings.service.js";

@Module({
  imports: [AssistantModule],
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
    DocumentController,
    InvoiceController,
    ActivityController,
    NotificationController,
    SettingsController,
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
    HearingService,
    DeadlineService,
    TaskService,
    InvoiceService,
    PaymentService,
    { provide: STORAGE_CONFIG, useFactory: provideStorageConfig },
    {
      provide: StorageService,
      inject: [STORAGE_CONFIG],
      useFactory: (config: StorageConfig) => new StorageService(config),
    },
    DocumentService,
    ActivityService,
    NotificationService,
    SettingsService,
  ],
  exports: [PrismaService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware, AuthContextMiddleware).forRoutes("{*path}");
  }
}
