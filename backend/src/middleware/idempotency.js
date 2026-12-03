const DEFAULT_TTL_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 1000;

function createIdempotencyMiddleware(ttlMs = DEFAULT_TTL_MS) {
  const store = new Map();

  return function idempotencyMiddleware(req, res, next) {
    const rawKey = req.headers['idempotency-key'];
    if (typeof rawKey !== 'string' || !rawKey.trim()) {
      return next();
    }

    const key = rawKey.trim().slice(0, 100);
    const cacheKey = `${req.user?.id || 'anon'}:${req.method}:${req.baseUrl}${req.path}:${key}`;
    const existing = store.get(cacheKey);

    if (existing && existing.expiresAt > Date.now()) {
      res.setHeader('Idempotency-Replayed', 'true');
      return res.status(existing.status).json(existing.body);
    }

    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        if (store.size >= MAX_ENTRIES) {
          const oldestKey = store.keys().next().value;
          if (oldestKey) store.delete(oldestKey);
        }
        store.set(cacheKey, {
          status: res.statusCode,
          body,
          expiresAt: Date.now() + ttlMs,
        });
      }
      return originalJson(body);
    };

    return next();
  };
}

module.exports = { createIdempotencyMiddleware };
