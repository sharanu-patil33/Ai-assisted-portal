// server/src/middleware/rateLimiter.js
// Layer 2: Fixed-window in-memory HTTP rate limiter (SEC-06, ADR-015)

const { formatErrorEnvelope } = require("./errorHandler");

function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  maxRequests = 60,
  keyPrefix = "rl",
} = {}) {
  const buckets = new Map();

  return (req, res, next) => {
    const now = Date.now();
    const clientIp = req.ip || (req.socket && req.socket.remoteAddress) || "unknown";
    const key = `${keyPrefix}:${clientIp}`;

    let entry = buckets.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      if (buckets.size > 5000) {
        for (const [k, v] of buckets.entries()) {
          if (now >= v.resetAt) buckets.delete(k);
        }
      }
      buckets.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, maxRequests - entry.count);
    res.setHeader("X-RateLimit-Limit", String(maxRequests));
    res.setHeader("X-RateLimit-Remaining", String(remaining));

    if (entry.count > maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSeconds));
      return res.status(429).json(
        formatErrorEnvelope({
          reasonCode: "RATE_LIMIT_EXCEEDED",
          message: "Too many requests. Please wait a moment and try again.",
          details: { retryAfterSeconds },
          requestId: req.requestId || null,
        })
      );
    }

    next();
  };
}

module.exports = { createRateLimiter };
