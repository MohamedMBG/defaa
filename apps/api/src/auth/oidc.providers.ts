import type { AuthSessionConfig } from "@dossier-calm/config";

import { AUTH_SESSION_CONFIG } from "./auth-session.config.js";
import { OidcClient } from "./oidc-client.js";

/** DI token for the OIDC client; null when sessions are disabled. */
export const OIDC_CLIENT = "OIDC_CLIENT";

export const oidcClientProvider = {
  provide: OIDC_CLIENT,
  inject: [AUTH_SESSION_CONFIG],
  useFactory: (config: AuthSessionConfig): OidcClient | null =>
    config.enabled ? new OidcClient(config) : null,
};
