import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  formatRate,
  formatRatesText,
  parsePairRequests,
  selectForQuery,
  type PairQuery,
} from '../../src/domain/rates.js';
import type { FreshRates, RatesResult, StaleRates } from '../../src/monobank/client.js';
import { parseRates, type Rate } from '../../src/monobank/schemas.js';

function loadRates(name: string): Rate[] {
  const url = new URL(`../fixtures/currency/${name}`, import.meta.url);
  return parseRates(JSON.parse(readFileSync(url, 'utf8')) as unknown).rates;
}

const okRates = loadRates('rates-ok.json');

function fresh(rates: readonly Rate[], ageSeconds = 0): FreshRates {
  return { rates, ageSeconds, stale: false };
}

function stale(overrides: Partial<StaleRates> = {}): StaleRates {
  return {
    rates: okRates,
    ageSeconds: 900,
    stale: true,
    reason: 'ip-blocked',
    retryAfterSeconds: 82800,
    ...overrides,
  };
}

function listOf(query: PairQuery) {
  if (query.kind !== 'list') throw new Error(`expected a list query, got ${query.kind}`);
  return query;
}

function render(result: RatesResult, pairs: readonly string[] | undefined): string {
  return formatRatesText(result, selectForQuery(result.rates, parsePairRequests(pairs)));
}

const USD_UAH = { base: 840, quote: 980 };
const EUR_UAH = { base: 978, quote: 980 };

describe('parsePairRequests', () => {
  it.each([[undefined], [[]], [['  ']], [['', ' , ;']]])(
    'gives the default query for %j',
    (pairs) => {
      expect(parsePairRequests(pairs)).toEqual({ kind: 'default' });
    },
  );

  it.each([[['ALL']], [['all']], [['All']], [['usd', 'ALL']], [['USD/UAH, all']]])(
    'gives the all query for %j in any letter case',
    (pairs) => {
      expect(parsePairRequests(pairs)).toEqual({ kind: 'all' });
    },
  );

  it('splits one comma-joined string into several requests', () => {
    const query = listOf(parsePairRequests(['USD/UAH, EUR']));
    expect(query.requests).toEqual([USD_UAH, EUR_UAH]);
    expect(query.invalid).toEqual([]);
  });

  it('also splits on semicolons and whitespace', () => {
    const query = listOf(parsePairRequests(['USD;EUR GBP']));
    expect(query.requests).toHaveLength(3);
  });

  it('treats a bare alpha code as that currency against UAH', () => {
    expect(listOf(parsePairRequests(['eur'])).requests).toEqual([EUR_UAH]);
  });

  it('accepts / - and _ separators and drops duplicates in first-seen order', () => {
    const query = listOf(parsePairRequests(['usd-uah', 'USD_UAH', 'USD/UAH', 'EUR/USD']));
    expect(query.requests).toEqual([USD_UAH, { base: 978, quote: 840 }]);
  });

  it('accepts numeric codes, alone and in pairs', () => {
    expect(listOf(parsePairRequests(['840/980'])).requests).toEqual([USD_UAH]);
    expect(listOf(parsePairRequests(['978'])).requests).toEqual([EUR_UAH]);
    expect(listOf(parsePairRequests(['USD/980'])).requests).toEqual([USD_UAH]);
  });

  it.each([['ABC'], ['USD/UAH/EUR'], ['US'], ['USD/'], ['4/980']])(
    'records %j as an invalid echo instead of throwing',
    (entry) => {
      const query = listOf(parsePairRequests([entry]));
      expect(query.requests).toEqual([]);
      expect(query.invalid).toEqual([entry]);
    },
  );

  it('echoes only upper-case letters, digits and separators, at most 16 characters (T-02-11)', () => {
    const query = listOf(parsePairRequests(['<script>x</script>', 'a'.repeat(32)]));
    expect(query.invalid).toHaveLength(2);
    for (const echo of query.invalid) {
      expect(echo).toMatch(/^[A-Z0-9/\-_?]{1,16}$/);
      expect(echo).not.toContain('<');
    }
    expect(query.invalid[1]).toBe('A'.repeat(16));
  });

  it('uses ? when nothing survives the echo filter', () => {
    expect(listOf(parsePairRequests(['!!!'])).invalid).toEqual(['?']);
  });

  it('keeps at most 10 echoes for 30 junk tokens', () => {
    const junk = Array.from({ length: 30 }, (_, i) => `JUNK${String(i)}`);
    expect(listOf(parsePairRequests(junk)).invalid).toHaveLength(10);
  });

  it('keeps valid requests next to invalid echoes', () => {
    const query = listOf(parsePairRequests(['USD', 'ABC']));
    expect(query.requests).toEqual([USD_UAH]);
    expect(query.invalid).toEqual(['ABC']);
  });
});

describe('selectForQuery', () => {
  it('returns the three default pairs for the default query', () => {
    const selection = selectForQuery(okRates, { kind: 'default' });
    expect(selection.found).toHaveLength(3);
    expect(selection.notFound).toEqual([]);
  });

  it('returns every upstream entry in upstream order for the all query', () => {
    const selection = selectForQuery(okRates, { kind: 'all' });
    expect(selection.found).toEqual(okRates);
    expect(selection.found).toHaveLength(6);
    expect(selection.notFound).toEqual([]);
  });

  it('reports a reversed pair as not found without inverting it (D-03)', () => {
    const selection = selectForQuery(okRates, parsePairRequests(['UAH/USD']));
    expect(selection.found).toEqual([]);
    expect(selection.notFound).toEqual(['UAH/USD']);
  });

  it('appends invalid echoes after the not-found pair labels', () => {
    const selection = selectForQuery(okRates, parsePairRequests(['CHF', 'ABC']));
    expect(selection.found).toEqual([]);
    expect(selection.notFound).toEqual(['CHF/UAH', 'ABC']);
  });
});

describe('formatRatesText', () => {
  it('lists the guidance for a not-found pair and claims nothing about directions', () => {
    const text = render(fresh(okRates), ['UAH/USD']);
    expect(text).toContain("Not found in Monobank's current rate list: UAH/USD");
    expect(text).toContain('Pairs are BASE/QUOTE alpha codes such as USD/UAH');
    expect(text).toContain('Available pairs: USD/UAH, EUR/UAH, EUR/USD, GBP/UAH, JPY/UAH, BGN/UAH');
    expect(text).not.toContain('reverse');
    expect(text).not.toContain('not published');
  });

  it('says "fetched now" at age 0 and the cache age otherwise', () => {
    const now = render(fresh(okRates, 0), undefined).split('\n')[0] ?? '';
    expect(now).toContain('fetched now');
    expect(now).not.toContain('cached, age');
    const cached = render(fresh(okRates, 12), undefined).split('\n')[0] ?? '';
    expect(cached).toContain('cached, age 12 s');
  });

  it('prints cross-only entries as cross with no buy or sell', () => {
    const line = render(fresh(okRates), ['GBP']).split('\n')[1] ?? '';
    expect(line).toContain('cross 59.5615');
    expect(line).not.toContain('buy');
    expect(line).not.toContain('sell');
  });

  it('prints buy without sell when only rateBuy is present', () => {
    const rates = parseRates([
      { currencyCodeA: 840, currencyCodeB: 980, date: 1796162473, rateBuy: 45.04 },
    ]).rates;
    const line = render(fresh(rates), ['USD']).split('\n')[1] ?? '';
    expect(line).toContain('buy 45.04');
    expect(line).not.toContain('sell');
  });

  it('prints ISO times without milliseconds', () => {
    const text = render(fresh(okRates), undefined);
    expect(text).toContain('rate time 2026-12-01T');
    expect(text).not.toContain('.000');
  });

  it('formats rate values without exponent notation and without arithmetic', () => {
    expect(formatRate(45.04)).toBe('45.04');
    expect(formatRate(5e-7)).toBe('0.0000005');
  });

  it('prints extreme rates exactly (D-23, F1)', () => {
    expect(formatRate(48.9)).toBe('48.9');
    expect(formatRate(1e-13)).toBe('0.0000000000001');
    expect(formatRate(1e30)).toBe(`1${'0'.repeat(30)}`);
  });

  it('labels an upstream code missing from the ISO table as UNKNOWN(n) instead of failing', () => {
    const rates = loadRates('rates-unknown-code.json');
    const text = render(fresh(rates), ['ALL']);
    expect(text).toContain('UNKNOWN(9999)/UAH (UNKNOWN(9999) / Ukrainian Hryvnia): cross 1.5');
  });

  it('renders a STALE header with age and retryAfterSeconds', () => {
    const first = render(stale(), undefined).split('\n')[0] ?? '';
    expect(first.startsWith('STALE:')).toBe(true);
    expect(first).toContain('HTTP 403');
    expect(first).toContain('usually');
    expect(first).toContain('900 s ago');
    expect(first).toContain('retryAfterSeconds: 82800');
  });

  it('omits retryAfterSeconds from the stale header when there is none', () => {
    const first =
      render(stale({ reason: 'unavailable', retryAfterSeconds: undefined }), undefined).split(
        '\n',
      )[0] ?? '';
    expect(first.startsWith('STALE:')).toBe(true);
    expect(first).not.toContain('retryAfterSeconds');
  });
});
