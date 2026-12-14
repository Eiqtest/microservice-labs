const crypto = require('node:crypto');

// 1) Request ID: follow one request across every service (simple distributed tracing)
function requestId(req, res, next) {
  req.id = req.header('x-request-id') || crypto.randomUUID();
  res.set('X-Request-Id', req.id);
  next();
}

// 2) Access log: one JSON line per request
function accessLog(req, res, next) {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(JSON.stringify({
      time: new Date().toISOString(), reqId: req.id, method: req.method, path: req.originalUrl,
      status: res.statusCode, ms: Math.round(ms), user: req.user?.sub || null, upstream: req.upstream || null,
    }));
  });
  next();
}

module.exports = { requestId, accessLog };
