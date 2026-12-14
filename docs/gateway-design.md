# API Gateway Design (Step 3.1)

## 1. Route table

| Public path (client)                     | Service | Internal path   | Access  |
|------------------------------------------|---------|-----------------|---------|
| `GET /api/products/**`                   | product | `/products/**`  | public  |
| `POST, PUT, DELETE /api/products/**`     | product | `/products/**`  | admin   |
| `/api/cart/**`                           | cart    | `/cart/**`      | user    |
| `/api/orders/**` (incl. `/:id/cancel`)   | order   | `/orders/**`    | user    |
| `/internal/**`                           | none    | -               | never reachable from outside |
| `POST /auth/login`                       | gateway | -               | public (10 req/min/IP) |
| `GET /auth/me`                           | gateway | -               | user    |
| `GET /health`                            | gateway (fans out to all services) | - | public |
| `GET /healthz`                           | gateway (liveness, for Docker)     | - | public |

The table lives in `gateway/src/config.js` as data. Adding a service = adding one line.

## 2. Responsibilities

| Concern | Gateway | Services | Why |
|---|---|---|---|
| Authentication (JWT signature, expiry) | Yes | No | One place to verify; services never see tokens. |
| Role check (user / admin) | Yes, per route | No | Coarse "who may call this endpoint" is edge policy. |
| Resource ownership ("is this *your* order?") | No | Order Service | Needs business data the gateway does not own. Returns 404, not 403, so existence is not leaked. |
| Rate limiting | Yes (global + stricter on login) | No | Protects every service at the single entry point. |
| Request ID + access log | Generates / logs | Forward `X-Request-Id` | Lets one request be traced across all logs. |
| Input validation, business rules | No | Yes | Only the owner of the data knows the rules. |
| Stock consistency, Saga, idempotency | No | Order / Product | Cross-service data consistency is domain logic. |
| Timeouts to upstream | Yes (5 s, 504 on timeout) | Services -> services: 2 s + retry + circuit breaker | Each caller protects itself. |

## 3. Header policy

- **Forwarded (allow-list):** `content-type`, `accept`, `idempotency-key`, `x-simulate-payment`.
- **Dropped:** everything else, notably `authorization` (services never need the JWT), `cookie`, `host`, and any client-supplied `x-user-id` / `x-user-role`.
- **Set by the gateway itself:** `x-request-id` (client's value or a new UUID), `x-user-id` and `x-user-role` (from the *verified* JWT only).
- **Returned to the client:** `content-type`, `idempotent-replayed`, plus `X-Request-Id` on every response.
- Paths are checked after URL normalisation: if the target leaves the route's `upstreamPrefix` (e.g. `/api/products/../internal/...`) the gateway answers `400 BAD_PATH`.

## 4. Error contract

| Situation | Status | Body |
|---|---|---|
| Missing / invalid / expired token | 401 | `{"error":"UNAUTHORIZED","message":"..."}` |
| Valid token, insufficient role | 403 | `{"error":"FORBIDDEN"}` |
| Unknown path | 404 | `{"error":"ROUTE_NOT_FOUND"}` |
| Path escapes service prefix | 400 | `{"error":"BAD_PATH"}` |
| Rate limit exceeded | 429 | `{"error":"TOO_MANY_REQUESTS"}` |
| Service down / refused connection | 503 | `{"error":"SERVICE_UNAVAILABLE","service":"<name>"}` |
| Service too slow (> 5 s) | 504 | `{"error":"GATEWAY_TIMEOUT","service":"<name>"}` |
| Any service error (4xx/5xx) | passthrough | the service's own JSON body |
| Readiness with a service down | 503 | `{"gateway":"UP","status":"DEGRADED","services":{...}}` |
