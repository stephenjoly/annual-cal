export interface MagicLinkRateLimiterOptions {
  now?: () => number;
  windowMs?: number;
  ipLimit?: number;
  emailLimit?: number;
  maxKeys?: number;
}
/** Per-process sliding window. Expired keys are swept on requests, without a timer. */
export class MagicLinkRateLimiter {
  private buckets = new Map<string, number[]>();
  private lastSweep = -Infinity;
  private readonly now: () => number;
  private readonly windowMs: number;
  private readonly ipLimit: number;
  private readonly emailLimit: number;
  private readonly maxKeys: number;
  constructor(options: MagicLinkRateLimiterOptions = {}) {
    this.now = options.now ?? Date.now;
    this.windowMs = options.windowMs ?? 15 * 60 * 1000;
    this.ipLimit = options.ipLimit ?? 10;
    this.emailLimit = options.emailLimit ?? 3;
    this.maxKeys = options.maxKeys ?? 50_000;
    if (![this.windowMs, this.ipLimit, this.emailLimit, this.maxKeys].every(n => Number.isSafeInteger(n) && n > 0)) throw new Error('Invalid rate limiter options');
  }
  allow(ip: string, email: string): boolean {
    const current = this.now();
    const cutoff = current - this.windowMs;
    if (current - this.lastSweep >= Math.min(60_000, this.windowMs)) {
      for (const [key, times] of this.buckets) {
        const live = times.filter(t => t > cutoff);
        if (live.length) this.buckets.set(key, live); else this.buckets.delete(key);
      }
      this.lastSweep = current;
    }
    const keys = [`ip:${ip}`, `email:${email.trim().toLowerCase()}`];
    const lists = keys.map(key => (this.buckets.get(key) ?? []).filter(t => t > cutoff));
    if (lists[0].length >= this.ipLimit || lists[1].length >= this.emailLimit) return false;
    // Fail closed at capacity rather than evicting active limits an attacker could bypass.
    if (this.buckets.size + keys.filter(key => !this.buckets.has(key)).length > this.maxKeys) return false;
    keys.forEach((key, i) => this.buckets.set(key, [...lists[i], current]));
    return true;
  }
}
