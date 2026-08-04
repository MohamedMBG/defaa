import {
  type AuthSessionConfig,
  buildAuthSessionConfig,
  validateRuntimeEnv,
} from "@dossier-calm/config";

/** DI token for the resolved auth/session configuration. */
export const AUTH_SESSION_CONFIG = "AUTH_SESSION_CONFIG";

export function provideAuthSessionConfig(): AuthSessionConfig {
  return buildAuthSessionConfig(validateRuntimeEnv());
}
