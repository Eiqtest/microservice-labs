const express = require('express');
const { pool, waitForDb, migrate } = require('./db');

const app = express();
app.use(express.json());
const PORT = Number(process.env.PORT || 3002);

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ service: 'cart-service', status: 'UP', db: 'UP' });
  } catch {
    res.status(503).json({ service: 'cart-service', status: 'DOWN', db: 'DOWN' });
  }
});

// TODO Level 2: create src/lib/http.js, then GET /cart, POST /cart/items,
//               PATCH /cart/items/:productId, DELETE /cart/items/:productId, DELETE /cart
// The user comes from header X-User-Id; Product Service is at process.env.PRODUCT_SERVICE_URL

app.use((req, res) => res.status(404).json({ error: 'NOT_FOUND' }));
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.code || (status < 500 ? 'BAD_REQUEST' : 'INTERNAL_ERROR') });
});

(async () => {
  await waitForDb();
  await migrate();
  app.listen(PORT, () => console.log('cart-service listening on :' + PORT));
})();
