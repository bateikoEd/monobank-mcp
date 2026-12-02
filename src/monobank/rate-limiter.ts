// D-18, D-20: a local, fail-fast rate limiter keyed by a bucket name. No I/O, no SDK import, no
// process.env: the clock is injected so tests drive time on a manual clock.
import { RateLimitedError } from '../errors.js';

interface Window {
  readonly stampedAt: number;
  readonly until: number;
}

/**
 * Synchronous and timer-free: it never waits, never queues and never schedules anything, so it can
 * never hang a stdio session. The minimum interval is data passed in by the caller.
 *
 * The caller decides when to stamp. `acquire` must run inside a cache loader so a fresh cache hit
 * never consults the limiter (a cached answer sends nothing and must not burn the window).
 */
export class RateLimiter {
  readonly #windows = new Map<string, Window>();
  readonly #now: () => number;

  constructor(now: () => number) {
    this.#now = now;
  }

  /**
   * Reserve the slot and stamp the ATTEMPT time (before any request, so a failing upstream cannot
   * be hammered). Throws RateLimitedError(seconds, 'local') while the window is open, with the
   * seconds rounded up. A clock that moved backwards frees the bucket instead of blocking for the
   * size of the jump.
   */
  acquire(bucket: string, minIntervalMs: number): void {
    const now = this.#now();
    const window = this.#windows.get(bucket);
    if (window !== undefined && now >= window.stampedAt && now < window.until) {
      throw new RateLimitedError(Math.ceil((window.until - now) / 1000), 'local');
    }
    this.#windows.set(bucket, { stampedAt: now, until: now + minIntervalMs });
  }

  /** An upstream 429: extend the window to at least now + ms. Never shortens an existing window. */
  cooldown(bucket: string, ms: number): void {
    const now = this.#now();
    const window = this.#windows.get(bucket);
    this.#windows.set(bucket, {
      stampedAt: window?.stampedAt ?? now,
      until: Math.max(window?.until ?? 0, now + ms),
    });
  }
}
