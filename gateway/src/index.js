const express = require('express');

const app = express();
app.use(express.json());
const PORT = Number(process.env.PORT || 8080);

app.get('/healthz', (req, res) => res.json({ status: 'UP' }));

// TODO Level 3: config.js (route table), middleware.js (X-Request-Id + JSON access log),
//               proxy.js (reverse proxy to PRODUCT_SERVICE_URL, CART_SERVICE_URL, ORDER_SERVICE_URL)
// TODO Level 4: POST /auth/login (JWT), authorize middleware, rate limit, aggregated GET /health

app.use((req, res) => res.status(404).json({ error: 'ROUTE_NOT_FOUND' }));

app.listen(PORT, () => console.log(`api-gateway listening on :${PORT}`));
