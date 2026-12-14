const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'product_user',
  password: process.env.DB_PASSWORD || 'product_pass',
  database: process.env.DB_NAME || 'product_db',
  connectionLimit: 10,
  decimalNumbers: true, // return DECIMAL columns as numbers, not strings
});

// Wait until MySQL is ready (essential under Docker Compose)
async function waitForDb(retries = 30) {
  for (let i = 1; i <= retries; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      console.log(`[db] waiting for MySQL (${i}/${retries}): ${err.code || err.message}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error('MySQL not reachable');
}

async function migrate() {
  // TODO (Level 1/2): CREATE TABLE IF NOT EXISTS ... for this service
  // See the table definitions in the lab guide
}

module.exports = { pool, waitForDb, migrate };
