/**
 * Limitador de intentos en memoria (ventana deslizante) para endpoints sensibles
 * como login de dueño y verificación de PIN de 4 dígitos.
 */

interface RateLimitBucket {
  timestamps: number[];
}

export interface RateLimitOptions {
  maxAttempts: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const buckets = new Map<string, RateLimitBucket>();
let lastPruneAt = Date.now();
const PRUNE_INTERVAL_MS = 5 * 60 * 1000;

function pruneExpiredBuckets(now: number, maxWindowMs: number): void {
  if (now - lastPruneAt < PRUNE_INTERVAL_MS && buckets.size < 2000) {
    return;
  }
  lastPruneAt = now;
  const cutoff = now - maxWindowMs;
  for (const [key, bucket] of buckets.entries()) {
    const active = bucket.timestamps.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      buckets.delete(key);
    } else {
      bucket.timestamps = active;
    }
  }
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

export function consumeRateLimit(
  key: string,
  options: RateLimitOptions,
): RateLimitResult {
  const now = Date.now();
  pruneExpiredBuckets(now, Math.max(options.windowMs, 15 * 60 * 1000));

  const windowStart = now - options.windowMs;
  const existing = buckets.get(key);
  const recent = (existing?.timestamps ?? []).filter((ts) => ts > windowStart);

  if (recent.length >= options.maxAttempts) {
    const oldestInWindow = recent[0] ?? now;
    const retryAfterMs = Math.max(
      1000,
      oldestInWindow + options.windowMs - now,
    );
    buckets.set(key, { timestamps: recent });
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  recent.push(now);
  buckets.set(key, { timestamps: recent });

  return {
    allowed: true,
    remaining: Math.max(0, options.maxAttempts - recent.length),
    retryAfterSeconds: 0,
  };
}

export function resetRateLimit(key: string): void {
  buckets.delete(key);
}
