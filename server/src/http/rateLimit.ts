import { AppError } from "@/shared/errors";

type Window = { max: number; ms: number };

/**
 * Fixed-window counters in memory, several windows per key (sign-in: 10 a
 * minute and 100 an hour). One server process, so memory is enough; a
 * restart resets it, the per-account lock lives in the database.
 */
export class RateLimiter {
  private readonly hits = new Map<string, { start: number; n: number }[]>();
  constructor(
    private readonly windows: Window[],
    private readonly clock: () => Date,
  ) {}

  /** Counts one attempt; throws rate_limited (with retryAfterS) beyond a window. */
  hit(key: string): void {
    const now = this.clock().getTime();
    const slots = this.hits.get(key) ?? this.windows.map(() => ({ start: now, n: 0 }));
    let retry = 0;
    this.windows.forEach((w, i) => {
      const s = slots[i];
      if (!s) return;
      if (now - s.start >= w.ms) {
        s.start = now;
        s.n = 0;
      }
      s.n += 1;
      if (s.n > w.max) retry = Math.max(retry, Math.ceil((s.start + w.ms - now) / 1000));
    });
    this.hits.set(key, slots);
    if (this.hits.size > 10_000) this.sweep(now);
    if (retry > 0)
      throw new AppError("rate_limited", "محاولات كثيرة؛ انتظر قليلاً ثم حاول من جديد", {
        retryAfterS: retry,
      });
  }

  private sweep(now: number): void {
    const longest = Math.max(...this.windows.map((w) => w.ms));
    for (const [k, v] of this.hits)
      if (v.every((s) => now - s.start >= longest)) this.hits.delete(k);
  }
}
