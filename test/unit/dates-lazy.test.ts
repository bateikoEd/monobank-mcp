import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

// 04-SECURITY F5: a runtime without Kyiv time-zone data must break get_statement only, never the
// import (and so never server start-up).
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('Kyiv formatter laziness', () => {
  it('imports the dates module without constructing any formatter, and fails only on first use', async () => {
    const real = Intl.DateTimeFormat;
    const construct = vi.fn(() => {
      throw new RangeError('Invalid time zone specified');
    });
    vi.stubGlobal('Intl', { ...Intl, DateTimeFormat: construct });
    vi.resetModules();

    const dates = await import('../../src/domain/dates.js');
    expect(construct).not.toHaveBeenCalled();

    expect(() => dates.kyivFields(0)).toThrow(RangeError);
    expect(construct).toHaveBeenCalled();
    expect(real).toBeTypeOf('function');
  });

  it('builds the formatter once and reuses it across calls', async () => {
    const real = Intl.DateTimeFormat;
    const construct = vi.fn(function (...args: ConstructorParameters<typeof Intl.DateTimeFormat>) {
      return new real(...args);
    });
    vi.stubGlobal('Intl', { ...Intl, DateTimeFormat: construct });
    vi.resetModules();
    const dates = await import('../../src/domain/dates.js');
    dates.kyivFields(0);
    const afterFirst = construct.mock.calls.length;
    dates.kyivFields(1000);
    dates.kyivOffsetSeconds(5000);
    expect(construct.mock.calls.length).toBe(afterFirst);
  });
});

describe('statement cache bound', () => {
  // The 20-entry cap cannot be observed through MonobankClient: the 60 s limiter spends one slot per
  // distinct key and the 900 s stale window keeps at most 15 keys alive. So the constant is pinned
  // at the source, and TtlCache eviction itself is covered in cache.test.ts.
  it('keeps STATEMENT_CACHE_MAX_ENTRIES at 20 and passes it to the statement cache', () => {
    const src = readFileSync(new URL('../../src/monobank/client.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/const STATEMENT_CACHE_MAX_ENTRIES = 20;/);
    expect(src).toMatch(/maxEntries: STATEMENT_CACHE_MAX_ENTRIES/);
  });
});
