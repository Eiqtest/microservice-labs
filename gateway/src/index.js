const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const config = require('./config');
const { requestId, accessLog } = require('./middleware');
const { proxyTo } = require('./proxy');

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(cors());
app.use(requestId);
app.use(accessLog);
app.use(express.json({ limit: '100kb' }));

// Liveness: the gateway process is alive (used by Docker HEALTHCHECK in Level 5)
app.get('/healthz', (req, res) => res.json({ status: 'UP' }));

// ---------- Routing (Level 3: no authentication yet) ----------
for (const route of config.routes) {
  app.use(route.prefix, proxyTo(route));
}

app.use((req, res) => res.status(404).json({ error: 'ROUTE_NOT_FOUND' }));
app.use((err, req, res, next) => {
  const status = err.status || 500;
  res.status(status).json({ error: status < 500 ? 'BAD_REQUEST' : 'INTERNAL_ERROR' });
});

app.listen(config.port, () => console.log(`api-gateway listening on :${config.port}`));
