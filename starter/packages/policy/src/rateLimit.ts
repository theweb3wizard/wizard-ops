/** In-memory rate limiter (sliding window counters). Prod uses Durable Objects/Redis; same semantics. */

export interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number;
}

export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private maxHits: number = 30,
    private windowMs: number = 60_000
  ) {}

  private key(scope: string[]): string {
    return scope.join('|');
  }

  check(scope: string[], now = Date.now()): RateLimitResult {
    const k = this.key(scope);
    const cutoff = now - this.windowMs;
    const arr = (this.hits.get(k) ?? []).filter((t) => t > cutoff);
    if (arr.length >= this.maxHits) {
      const oldest = arr[0] ?? now;
      return { allowed: false, retryAfterMs: Math.max(0, oldest + this.windowMs - now) };
    }
    arr.push(now);
    this.hits.set(k, arr);
    return { allowed: true, retryAfterMs: 0 };
  }
}
