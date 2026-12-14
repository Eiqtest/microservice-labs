const express = require('express');
const { pool, waitForDb, migrate } = require('./db');

const app = express();
app.use(express.json());
const PORT = Number(process.env.PORT || 3001);

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ service: 'product-service', status: 'UP', db: 'UP' });
  } catch {
    res.status(503).json({ service: 'product-service', status: 'DOWN', db: 'DOWN' });
  }
});

// TODO Level 1: GET /products, GET /products/:id, POST /products, PUT /products/:id, DELETE /products/:id
// TODO Level 2: POST /internal/stock/reserve, POST /internal/stock/release

app.use((req, res) => res.status(404).json({ error: 'NOT_FOUND' }));
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.code || (status < 500 ? 'BAD_REQUEST' : 'INTERNAL_ERROR') });
});

(async () => {
  await waitForDb();
  await migrate();
  app.listen(PORT, () => console.log('product-service listening on :' + PORT));
})();
