# Microservices LAB - Node.js + MySQL

Online shop built as microservices: **API Gateway** (:8080, the only public port) in front of
**Product** (:3001), **Cart** (:3002) and **Order** (:3003) services. One MySQL instance, three
databases (Database-per-Service, one DB user each).

```
Client -> Gateway :8080 (routing, JWT, roles, rate limit, X-Request-Id, aggregated health)
            |-> /api/products -> product-service -> product_db
            |-> /api/cart     -> cart-service    -> cart_db     (asks Product for name/price)
            '-> /api/orders   -> order-service   -> order_db    (Saga: Cart -> Product reserve/release)
```

## Run everything (Level 5)

```bash
cp .env.example .env
docker compose up -d --build
docker compose ps                 # wait until all 5 containers are "healthy"
node tests/e2e.mjs                # 26 passed, 0 failed
```

## Run locally without Docker for the services

```bash
docker compose up -d mysql        # MySQL on localhost:3307 (init script creates 3 DBs + users)
export DB_PORT=3307
(cd product-service && npm i && npm run dev) &
(cd cart-service    && npm i && npm run dev) &
(cd order-service   && npm i && npm run dev) &
(cd gateway         && npm i && npm run dev) &
node tests/e2e.mjs
```

## Demo users (lab only)

| username | password   | role  |
|----------|------------|-------|
| alice    | alice123   | user  |
| bob      | bob123     | user  |
| admin    | admin123   | admin |

```bash
TOKEN=$(curl -s -X POST localhost:8080/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"alice","password":"alice123"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).accessToken')
curl -s localhost:8080/api/products
curl -s -X POST localhost:8080/api/cart/items -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"productId":2,"qty":2}'
curl -s -X POST localhost:8080/api/orders -H "Authorization: Bearer $TOKEN" -H 'Idempotency-Key: demo-1'
```

## Build history = lab levels

Each level is one git commit and tag (`git checkout level-3` to see the project at that stage).

| Tag | Level | What exists |
|-----|-------|-------------|
| `level-0` | Setup | Starter kit |
| `level-1` | Product Service | CRUD, validation, error format |
| `level-2` | Cart + Order | Service-to-service HTTP, atomic stock reserve/release |
| `level-3` | Gateway | Route table, reverse proxy, request ID, access log |
| `level-4` | Gateway security | JWT login, roles, rate limit, aggregated health |
| `level-5` | Resilience | Retry + circuit breaker, Saga, idempotency, cancel |

Design document (Step 3.1): [`docs/gateway-design.md`](docs/gateway-design.md)
