# Microservices Lab Report (Node.js + MySQL)

**Repository:** [https://github.com/Eiqtest/microservice-labs](https://github.com/Eiqtest/microservice-labs)  
**Date:** December 14, 2026

---

## 1. Submission Checklist

| Item | Status | Location / Evidence |
|---|---|---|
| GitHub repository link (all 4 services, `docker-compose.yml`, `README.md`) | Done | [`README.md`](../README.md), [`docker-compose.yml`](../docker-compose.yml), `gateway/`, `product-service/`, `cart-service/`, `order-service/` |
| API Gateway design document (Step 3.1, max 2 pages) | Done | [`docs/gateway-design.md`](./gateway-design.md) |
| Postman collection covering every endpoint (`.json`) | Done | [`microservice.postman_collection.json`](../microservice.postman_collection.json) (collection name: `microservice`) |
| Screenshot of `node tests/e2e.mjs` output | Pending screenshot | Verified passing (`26 passed, 0 failed` — see Section 2; capture terminal screenshot before submission) |
| Lab report (5 experiments from Step 5.6 + all 5 report questions) | Done | This document (`docs/report.md`) |

---

## 2. End-to-End Verification (`node tests/e2e.mjs`)

All 5 containers (`mysql`, `product-service`, `cart-service`, `order-service`, `gateway`) were started with Docker Compose and confirmed `healthy` via `docker compose ps`. Running `node tests/e2e.mjs` against `http://localhost:8080` produced:

```text
E2E against http://localhost:8080

Level 3 · Gateway routing
  PASS  GET /health -> 200, all services UP
  PASS  GET /api/products (public) -> 200
  PASS  response has X-Request-Id
  PASS  unknown route -> 404
  PASS  /internal is not reachable through the gateway

Level 4 · Auth & access control
  PASS  GET /api/cart without token -> 401
  PASS  wrong login -> 401
  PASS  alice logs in and gets a token
  PASS  user creates product -> 403
  PASS  admin creates product -> 201
  PASS  validation: negative price -> 400
  PASS  X-User-Id cannot be forged (gateway uses the JWT)

Level 2 · Cart
  PASS  add item to cart -> 201
  PASS  add more than stock -> 409
  PASS  non-existent product -> 404
  PASS  cart has name/price from Product Service, total = 200

Level 5 · Saga & idempotency
  PASS  payment fails -> 402, order FAILED
  PASS  compensation restores stock (stock = 3)
  PASS  order succeeds -> 201 CONFIRMED
  PASS  stock drops to 1
  PASS  cart is cleared after ordering
  PASS  repeated Idempotency-Key -> same order (200)
  PASS  bob cannot see the order of alice -> 404
  PASS  stock runs out meanwhile -> 409 INSUFFICIENT_STOCK
  PASS  cancel order -> CANCELLED
  PASS  cancel releases stock (1 + 2 = 3)

Result: 26 passed, 0 failed
```

---

## 3. Step 5.6 Experiments — Failure, Resilience, Saga & Idempotency

**Pre-condition:** User `alice` (`u1`) logged in via `POST /auth/login` and added 2 units of Product `2` (`Wireless Mouse`, price `690`, initial stock `50`) to her cart (`POST /api/cart/items` -> `201`).

### Experiment 1: Stop `product-service` and probe `/health`, `/api/cart`, `/api/orders`

Command executed:
```powershell
docker compose stop product-service
```

| Request | HTTP Status | Latency | Response Body |
|---|---:|---:|---|
| `GET /health` | `503` | 1507 ms | `{"gateway":"UP","status":"DEGRADED","services":{"product":{"status":"DOWN","latencyMs":1502},"cart":{"status":"UP","latencyMs":2},"order":{"status":"UP","latencyMs":2}}}` |
| `GET /api/cart` | `504` | 5006 ms | `{"error":"GATEWAY_TIMEOUT","service":"cart"}` |
| `POST /api/orders` | `504` | 5007 ms | `{"error":"GATEWAY_TIMEOUT","service":"order"}` |

**Observation:**
- `GET /health` accurately reported `status: "DEGRADED"` (`503`) with `product` timing out at the gateway's 1500 ms health probe while `cart` and `order` remained `UP`.
- Because `productClient` in `cart-service` and `order-service` uses a 2000 ms timeout with 2 retries (3 attempts + 100 ms + 200 ms backoff ≈ 6.3 s), while the gateway's `upstreamTimeoutMs` is 5000 ms, the initial `GET /api/cart` and `POST /api/orders` requests exceeded 5 s at the gateway and returned `504 GATEWAY_TIMEOUT`.

### Experiment 2: Trigger and verify the Circuit Breaker in `cart-service`

Repeated `GET /api/cart` calls after stopping `product-service`:

| Call | HTTP Status | Latency | Response Body |
|---|---:|---:|---|
| `GET /api/cart` (#1) | `504` | 5008 ms | `{"error":"GATEWAY_TIMEOUT","service":"cart"}` |
| `GET /api/cart` (#2) | `200` | 12 ms | `{"userId":"u1","items":[{"productId":2,"qty":2,"available":null}],"total":0,"degraded":true}` |
| `GET /api/cart` (#3) | `200` | 4 ms | `{"userId":"u1","items":[{"productId":2,"qty":2,"available":null}],"total":0,"degraded":true}` |
| `GET /api/cart` (#4) | `200` | 4 ms | `{"userId":"u1","items":[{"productId":2,"qty":2,"available":null}],"total":0,"degraded":true}` |

Circuit state check (`docker compose exec cart-service wget -qO- http://localhost:3002/health`):
```json
{"service":"cart-service","status":"UP","db":"UP","productCircuit":"OPEN"}
```

**Observation:**
- Once `CartService`'s `productClient` reached `failureThreshold = 3`, the circuit transitioned from `CLOSED` to `OPEN`.
- Subsequent `GET /api/cart` requests failed fast inside `cart-service` (`CIRCUIT_OPEN`) instead of waiting for timeouts and retries, allowing graceful degradation (`200`, `degraded: true`, `available: null`) in **4 ms** instead of 5000+ ms.

### Experiment 3: Restart `product-service` and verify Circuit Breaker recovery

Commands executed:
```powershell
docker compose start product-service
Start-Sleep -Seconds 12   # > resetTimeoutMs (10000 ms)
```

| Check | HTTP Status | Latency | Output |
|---|---:|---:|---|
| `GET /api/cart` | `200` | 11 ms | `{"userId":"u1","items":[{"productId":2,"qty":2,"name":"Wireless Mouse","price":690,"subtotal":1380,"available":true}],"total":1380,"degraded":false}` |
| `cart-service /health` | `200` | — | `{"service":"cart-service","status":"UP","db":"UP","productCircuit":"CLOSED"}` |

**Observation:** After the 10-second `resetTimeoutMs` elapsed, `canRequest()` transitioned the breaker to `HALF_OPEN` for the trial request, which succeeded against the restarted `product-service`, resetting `failures` to `0` and returning `productCircuit` to `CLOSED`.

### Experiment 4: Saga Compensation on Simulated Payment Failure

With 2 units of Product `2` in `alice`'s cart (`stock` = `50`), sent `POST /api/orders` with header `X-Simulate-Payment: fail`:

- **Stock before order:** `50`
- **Response (`402`):**
  ```json
  {
    "id": 4,
    "user_id": "u1",
    "status": "FAILED",
    "total": 1380,
    "idempotency_key": null,
    "failure_reason": "PAYMENT_DECLINED",
    "created_at": "2026-12-14T02:52:07.000Z",
    "updated_at": "2026-12-14T02:52:07.000Z",
    "items": [{"productId": 2, "name": "Wireless Mouse", "unitPrice": 690, "qty": 2}],
    "error": "PAYMENT_DECLINED"
  }
  ```
- **Stock after order:** `50`

**Observation:** Step 3 reserved 2 units in `product_db`, Step 4 failed payment, and `order-service` ran the Saga compensation (`POST /internal/stock/release` for `order-4`), restoring stock to `50` and marking the order `FAILED` (`PAYMENT_DECLINED`).

### Experiment 5: Idempotency Key Replay

With the same 2 items still in `alice`'s cart, sent `POST /api/orders` twice with `Idempotency-Key: exp5-idem-1797216727267`:

- **First `POST /api/orders`:**
  - Status: `201 Created` (`Idempotent-Replayed`: not set)
  - Body: `{"id":5,"user_id":"u1","status":"CONFIRMED","total":1380,"idempotency_key":"exp5-idem-1797216727267","failure_reason":null,...,"items":[{"productId":2,"name":"Wireless Mouse","unitPrice":690,"qty":2}]}`
  - Stock after first call: `48` (deducted once)
- **Second `POST /api/orders` (same key):**
  - Status: `200 OK`, header `Idempotent-Replayed: true`
  - Body: `{"id":5,"user_id":"u1","status":"CONFIRMED","total":1380,"idempotency_key":"exp5-idem-1797216727267","failure_reason":null,...}` (identical `id: 5`)
  - Stock remained `48` (no duplicate order or double stock deduction).
- *(Cleanup: cancelled order `5` via `POST /api/orders/5/cancel` -> `200 CANCELLED`, stock restored to `50`.)*

---

## 4. Answers to "Question for your report"

### Level 1 — Connection Pooling & Shared MySQL Limits
> **Question:** *Why use a connection pool instead of one `createConnection()`? What happens when several services share one MySQL instance and each sets a large `connectionLimit`?*

- **Why a connection pool instead of one `createConnection()`:**
  1. **Concurrency:** A single connection executes queries sequentially over one TCP socket; under concurrent HTTP requests, queries queue behind one another and stall. A pool (`mysql.createPool`) allows up to `connectionLimit` queries to run in parallel.
  2. **Performance:** Opening and closing a new connection per request incurs TCP handshake, TLS/auth negotiation, and MySQL thread allocation overhead. A pool reuses warm, persistent connections.
  3. **Resilience:** A single `createConnection()` dies permanently if MySQL restarts or drops an idle socket, whereas a pool automatically replaces broken connections and queues callers cleanly when busy.
- **What happens with a large `connectionLimit` across shared services:**
  MySQL enforces a server-wide `max_connections` cap (default `151` in MySQL 8.x). If multiple services (and multiple container replicas of those services) each configure a large `connectionLimit` (e.g., 100 each across 3 services = 300+ connections), the sum can exceed `max_connections`. MySQL will reject new connections with `ER_CON_COUNT_ERROR` ("Too many connections"), one busy service can starve the others, and excessive idle connections waste MySQL server memory and thread-scheduling overhead.

### Level 2 — Client-Supplied `X-User-Id` Risk & Level 4 Fix
> **Question:** *In this level any client can send `X-User-Id` and act as anyone. Explain why that is dangerous and how Level 4 fixes it.*

- **Why it is dangerous:**
  Trusting an unverified client header allows trivial **identity spoofing and broken access control (IDOR)**: any attacker can pass `X-User-Id: u2` (or `admin`) to view another user's cart, empty it, place orders using another account, or view their private order history (`GET /orders/:id`). There is no cryptographic proof of identity.
- **How Level 4 fixes it:**
  1. Clients must authenticate at `POST /auth/login` to receive a signed JWT (`sub`, `username`, `role`) from the gateway.
  2. In `gateway/src/middleware.js`, `authorize()` verifies the `Authorization: Bearer <token>` signature and expiration (`jwt.verify`) and rejects missing/invalid tokens with `401` and unauthorized roles with `403`.
  3. In `gateway/src/proxy.js`, `x-user-id` is removed from the `PASS_THROUGH` allow-list so any client-forged `X-User-Id` header is dropped.
  4. The gateway overwrites `headers['x-user-id'] = req.user.sub` and `headers['x-user-role'] = req.user.role` strictly from the verified JWT payload, and backend services are isolated on Docker's internal `backend` network with no published ports.

### Level 3 — Header Allow-List vs. Forwarding All Headers
> **Question:** *If the proxy forwarded all headers (`...req.headers`) instead of an allow-list, what security problems could appear? Give two examples.*

1. **Identity / Privilege Header Spoofing:**
   If the proxy forwards all incoming headers, a malicious client can inject internal trust headers such as `x-user-id`, `x-user-role`, or `x-internal-token`. Even if the proxy sets `x-user-id` afterward, subtle issues—like mixed-case variations, unauthenticated routes where `req.user` is unset, or headers appended by downstream proxies—can let attackers impersonate other users or bypass checks.
2. **Credential Leakage & Hop-by-Hop / Request Smuggling Risks:**
   - **Credential leakage:** Forwarding `authorization` or `cookie` headers exposes bearer JWTs and session cookies to downstream services that do not need them, increasing the blast radius if any microservice logs request headers or is compromised.
   - **Protocol / routing attacks:** Forwarding hop-by-hop or framing headers (`host`, `connection`, `content-length`, `transfer-encoding`) can break upstream virtual-host routing, cause `fetch` body-length mismatches, or expose the system to HTTP request smuggling vulnerabilities.

### Level 4 — Securing Internal Service-to-Service Communication
> **Question:** *Someone who gets inside the internal network can send a forged `X-User-Id` straight to Cart Service. Propose two ways to prevent this.*

1. **Shared Internal Secret (`X-Internal-Token`):**
   Configure a shared secret via environment variable on the gateway and internal services. The gateway (and authorized internal callers like `order-service` and `cart-service`) attaches `X-Internal-Token: <secret>` on upstream requests. Each microservice verifies this header in an early middleware (using constant-time comparison) and rejects unauthorized direct calls with `401`/`403`.
2. **Mutual TLS (mTLS) or Downstream JWT Verification:**
   - **mTLS:** Require every service on the internal network to present a valid client TLS certificate (managed by a service mesh or internal CA) so an unauthorized container/attacker on the network cannot even complete a TLS handshake with Cart Service.
   - **Downstream JWT verification:** Instead of stripping the JWT and trusting a plain `X-User-Id`, forward the signed JWT (or mint a short-lived gateway-signed internal assertion JWT) and have Cart/Order services verify its signature and claims before accepting `sub`.

### Level 5 — Idempotent Compensation (`release`) vs. Unsafe `POST /orders` Retries
> **Question:** *Why is it safe for Order Service to call `release` "just in case" when the `reserve` call timed out, but not safe to simply retry `POST /orders` without an `Idempotency-Key`?*

- **Why calling `release` "just in case" is safe:**
  In `product-service/src/index.js`, `POST /internal/stock/release` is **idempotent and keyed by `orderRef`** (`order-${orderId}`) via the `stock_reservations` table inside a `FOR UPDATE` database transaction:
  - If the timed-out `reserve` request never reached/committed in `product_db`, no row exists in `stock_reservations`; `release` returns `404 RESERVATION_NOT_FOUND` and modifies **zero** stock.
  - If `reserve` actually committed before the timeout occurred, `stock_reservations` has `status = 'RESERVED'`; `release` adds the exact reserved quantities back and sets `status = 'RELEASED'`.
  - If `release` itself is retried and runs twice, the second call sees `status = 'RELEASED'`, returns `200 { replayed: true }`, and does **not** add stock again.
- **Why retrying `POST /orders` without an `Idempotency-Key` is unsafe:**
  `POST /orders` is a **non-idempotent creation operation** with cross-service side effects. Without an `Idempotency-Key` (enforced by `UNIQUE KEY uq_user_idem (user_id, idempotency_key)` in `order_db`), retrying after a timeout or client double-click creates a second order row with a new `id` (and a new `orderRef`), reserves stock a second time, triggers another payment, and results in duplicate orders/charges.
