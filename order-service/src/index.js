const express = require('express');
const { pool, waitForDb, migrate } = require('./db');

const app = express();
app.use(express.json());
const PORT = Number(process.env.PORT || 3003);

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ service: 'order-service', status: 'UP', db: 'UP' });
  } catch {
    res.status(503).json({ service: 'order-service', status: 'DOWN', db: 'DOWN' });
  }
});

// TODO Level 2: POST /orders, GET /orders, GET /orders/:id
// TODO Level 5: Saga + compensation, Idempotency-Key, POST /orders/:id/cancel

app.use((req, res) => res.status(404).json({ error: 'NOT_FOUND' }));
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.code || (status < 500 ? 'BAD_REQUEST' : 'INTERNAL_ERROR') });
});

(async () => {
  await waitForDb();
  await migrate();
  app.listen(PORT, () => console.log('order-service listening on :' + PORT));
})();
