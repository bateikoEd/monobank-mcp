import { afterEach, describe, expect, it, vi } from 'vitest';
import { RateLimitedError, toToolError } from '../../src/errors.js';
import { RateLimiter } from '../../src/monobank/rate-limiter.js';

const BUCKET = 'client-info';
const WINDOW_MS = 60_000;

function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (err) {
    return err;
  }
  return undefined;
}

function expectBlocked(fn: () => unknown, seconds: number): void {
  const caught = catchError(fn);
  expect(caught).toBeInstanceOf(RateLimitedError);
  const error = caught as RateLimitedError;
  expect(error.retryAfterSeconds).toBe(seconds);
  expect(error.origin).toBe('local');
}

describe('RateLimiter', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('blocks at 59.999 s with a rounded-up second and allows at exactly 60 s', () => {
    let t = 0;
    const limiter = new RateLimiter(() => t);
    limiter.acquire(BUCKET, WINDOW_MS);
    t = 59_999;
    expectBlocked(() => {
      limiter.acquire(BUCKET, WINDOW_MS);
    }, 1);
    t = 60_000;
    expect(() => {
      limiter.acquire(BUCKET, WINDOW_MS);
    }).not.toThrow();
  });

  it('stamps the attempt, so a failing upstream cannot be hammered', () => {
    let t = 0;
    const limiter = new RateLimiter(() => t);
    limiter.acquire(BUCKET, WINDOW_MS);
    t = 1_000;
    expectBlocked(() => {
      limiter.acquire(BUCKET, WINDOW_MS);
    }, 59);
  });

  it('keeps buckets independent', () => {
    const limiter = new RateLimiter(() => 0);
    limiter.acquire(BUCKET, WINDOW_MS);
    expect(() => {
      limiter.acquire('statement', WINDOW_MS);
    }).not.toThrow();
  });

  it('extends the window with cooldown after an upstream 429', () => {
    let t = 0;
    const limiter = new RateLimiter(() => t);
    limiter.acquire(BUCKET, WINDOW_MS);
    t = 1_000;
    limiter.cooldown(BUCKET, 600_000);
    t = 61_000;
    expectBlocked(() => {
      limiter.acquire(BUCKET, WINDOW_MS);
    }, 540);
    t = 601_000;
    expect(() => {
      limiter.acquire(BUCKET, WINDOW_MS);
    }).not.toThrow();
  });

  it('never shortens a window with cooldown', () => {
    let t = 0;
    const limiter = new RateLimiter(() => t);
    limiter.acquire(BUCKET, WINDOW_MS);
    limiter.cooldown(BUCKET, 10_000);
    t = 30_000;
    expectBlocked(() => {
      limiter.acquire(BUCKET, WINDOW_MS);
    }, 30);
  });

  it('blocks a bucket that was never acquired once a cooldown is set', () => {
    let t = 0;
    const limiter = new RateLimiter(() => t);
    limiter.cooldown('x', 5_000);
    t = 4_000;
    expectBlocked(() => {
      limiter.acquire('x', WINDOW_MS);
    }, 1);
  });

  it('frees the bucket when the clock moved backwards', () => {
    let t = 36_000_000;
    const limiter = new RateLimiter(() => t);
    limiter.acquire(BUCKET, WINDOW_MS);
    t = 0;
    expect(() => {
      limiter.acquire(BUCKET, WINDOW_MS);
    }).not.toThrow();
  });

  it('is synchronous and schedules no timer', () => {
    vi.useFakeTimers();
    const limiter = new RateLimiter(() => Date.now());
    // The point of the test is that the return value is not a promise.
    // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression
    const result: unknown = limiter.acquire(BUCKET, WINDOW_MS);
    expect(result).toBeUndefined();
    limiter.cooldown(BUCKET, 5_000);
    catchError(() => {
      limiter.acquire(BUCKET, WINDOW_MS);
    });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('local rate limit text (F-5)', () => {
  it('tells the model nothing was sent and quotes the documented limit', () => {
    const text = toToolError(new RateLimitedError(59, 'local'));
    expect(text).toContain('nothing was sent');
    expect(text).toContain('1 request per 60 seconds');
    expect(text).toContain('retryAfterSeconds: 59');
    expect(text).toContain('never in a loop');
    expect(text).not.toContain('HTTP 429');
  });

  it('leaves the upstream 429 text unchanged and defaults the origin to upstream', () => {
    const error = new RateLimitedError(42);
    const text = toToolError(error);
    expect(text).toContain('HTTP 429');
    expect(text).toContain('retryAfterSeconds: 42');
    expect(error.origin).toBe('upstream');
  });
});
