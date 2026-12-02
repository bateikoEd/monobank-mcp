import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { TtlCache } from '../../src/monobank/cache.js';

describe('TtlCache', () => {
  let t = 0;
  const now = (): number => t;
  let unhandled: Mock<(reason: unknown) => void>;

  beforeEach(() => {
    t = 0;
    unhandled = vi.fn<(reason: unknown) => void>();
    process.on('unhandledRejection', unhandled);
  });

  afterEach(() => {
    process.off('unhandledRejection', unhandled);
  });

  it('serves a hit at 299_999 ms and loads again at 300_000 ms', async () => {
    const cache = new TtlCache<string>(now);
    const load = vi.fn(() => Promise.resolve('v'));
    await cache.getOrLoad('k', 300_000, load);
    t = 299_999;
    const hit = await cache.getOrLoad('k', 300_000, load);
    expect(hit).toEqual({ value: 'v', ageMs: 299_999 });
    expect(load).toHaveBeenCalledTimes(1);
    t = 300_000;
    await cache.getOrLoad('k', 300_000, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('returns a freshly loaded value with ageMs 0', async () => {
    const cache = new TtlCache<string>(now);
    expect(await cache.getOrLoad('k', 1000, () => Promise.resolve('v'))).toEqual({
      value: 'v',
      ageMs: 0,
    });
  });

  it('de-duplicates concurrent loads for one key', async () => {
    const cache = new TtlCache<string>(now);
    let release: (value: string) => void = () => undefined;
    const load = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        }),
    );
    const first = cache.getOrLoad('k', 1000, load);
    const second = cache.getOrLoad('k', 1000, load);
    await Promise.resolve();
    await Promise.resolve();
    release('shared');
    const results = await Promise.all([first, second]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.value)).toEqual(['shared', 'shared']);
  });

  it('keeps different keys independent', async () => {
    const cache = new TtlCache<string>(now);
    const load = vi.fn((): Promise<string> => Promise.resolve('v'));
    await Promise.all([cache.getOrLoad('a', 1000, load), cache.getOrLoad('b', 1000, load)]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('rejects every joiner, stores nothing and loads again next time', async () => {
    const cache = new TtlCache<string>(now);
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce('ok');
    const first = cache.getOrLoad('k', 1000, load);
    const second = cache.getOrLoad('k', 1000, load);
    await expect(first).rejects.toThrow('boom');
    await expect(second).rejects.toThrow('boom');
    expect(cache.peek('k', 1000)).toBeUndefined();
    expect(load).toHaveBeenCalledTimes(1);
    const retry = await cache.getOrLoad('k', 1000, load);
    expect(retry.value).toBe('ok');
    expect(load).toHaveBeenCalledTimes(2);
    // Let any stray unhandled rejection surface before asserting.
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('recovers from a load that throws synchronously', async () => {
    const cache = new TtlCache<string>(now);
    const bad = (): Promise<string> => {
      throw new Error('sync');
    };
    await expect(cache.getOrLoad('k', 1000, bad)).rejects.toThrow('sync');
    const ok = await cache.getOrLoad('k', 1000, () => Promise.resolve('ok'));
    expect(ok.value).toBe('ok');
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('peek honours a maximum age: 3_599_999 ms is in, 3_600_000 ms is out', async () => {
    const cache = new TtlCache<string>(now);
    await cache.getOrLoad('k', 1000, () => Promise.resolve('v'));
    t = 3_599_999;
    expect(cache.peek('k', 3_600_000)).toEqual({ value: 'v', ageMs: 3_599_999 });
    t = 3_600_000;
    expect(cache.peek('k', 3_600_000)).toBeUndefined();
  });

  it('peek returns undefined for an absent key', () => {
    expect(new TtlCache<string>(now).peek('missing', 1000)).toBeUndefined();
  });

  it('counts a clock that went backwards as a miss', async () => {
    t = 10_000;
    const cache = new TtlCache<string>(now);
    await cache.getOrLoad('k', 1000, () => Promise.resolve('v'));
    t = 5000;
    expect(cache.peek('k', 3_600_000)).toBeUndefined();
  });
});
