import { Injectable, type NestMiddleware } from "@nestjs/common";

import { resolveRequestId, type TenantRequest } from "./request-context.js";

/**
 * Stamps every request with a stable `requestId` so downstream guards, logs, and
 * error bodies share one correlation id. Populating `authzSubject` is the OIDC
 * session layer's job (separate slice); this middleware only handles the id.
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(request: TenantRequest, _response: unknown, next: () => void): void {
    request.requestId = resolveRequestId(request);
    next();
  }
}
