import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

import { AUTH_SESSION_CONFIG, provideAuthSessionConfig } from "../auth/auth-session.config.js";
import { OIDC_CLIENT, oidcClientProvider } from "../auth/oidc.providers.js";
import { PermissionsGuard } from "../permissions.guard.js";

/** Application-wide authorization policy and session configuration. */
@Module({
  providers: [
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: AUTH_SESSION_CONFIG, useFactory: provideAuthSessionConfig },
    oidcClientProvider,
    PermissionsGuard,
  ],
  exports: [AUTH_SESSION_CONFIG, OIDC_CLIENT],
})
export class SecurityModule {}
