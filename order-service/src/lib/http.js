// Level 2: a minimal HTTP client for calling other services (timeout only).
// Level 5 replaces this file with a version that adds retry + circuit breaker;
// the code that uses it does not change, because the interface stays the same.
function createClient({ baseURL, name, timeoutMs = 2000 }) {
  async function request(method, path, { body, headers = {} } = {}) {
    try {
      const res = await fetch(baseURL + path, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data = await res.json().catch(() => null);
      if (res.status >= 500) throw new Error(`${name} responded ${res.status}`);
      return { status: res.status, data }; // 2xx and 4xx are returned for the caller to handle
    } catch (err) {
      throw Object.assign(new Error(`${name} unavailable: ${err.message}`), {
        status: 503, code: 'UPSTREAM_UNAVAILABLE', upstream: name,
      });
    }
  }
  return {
    get: (path, opts) => request('GET', path, opts),
    post: (path, body, opts) => request('POST', path, { ...opts, body }),
    delete: (path, opts) => request('DELETE', path, opts),
  };
}

module.exports = { createClient };
