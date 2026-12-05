import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CURRENCIES } from '../../src/data/currencies.js';
import { currencyName, describeCurrency, findCurrencyByAlpha } from '../../src/domain/currency.js';

interface FixtureEntry {
  currencyCodeA: number;
  currencyCodeB: number;
}

const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/currency/rates-ok.json', import.meta.url), 'utf8'),
) as FixtureEntry[];

// Alpha codes that some ICU versions cannot name through Intl.DisplayNames. XAD comes from a recent
// ISO amendment: Node 22.23.5 and 26.13.1 cannot name it, and the CI Node 24 image is unmeasured, so
// the tests compare against whatever the running ICU answers instead of assuming it cannot.
// currencyName falls back to the alpha code when ICU has no name.
const KNOWN_UNRESOLVED = new Set(['XAD']);

describe('currency table', () => {
  it('has unique numeric codes', () => {
    expect(new Set(CURRENCIES.map((r) => r.numeric)).size).toBe(CURRENCIES.length);
  });

  it('has unique, well-formed alpha codes', () => {
    expect(new Set(CURRENCIES.map((r) => r.alpha)).size).toBe(CURRENCIES.length);
    for (const r of CURRENCIES) expect(r.alpha).toMatch(/^[A-Z]{3}$/);
  });

  it('has exponents that are null or an integer from 0 to 4', () => {
    for (const r of CURRENCIES) {
      if (r.exponent !== null) {
        expect(Number.isInteger(r.exponent)).toBe(true);
        expect(r.exponent).toBeGreaterThanOrEqual(0);
        expect(r.exponent).toBeLessThanOrEqual(4);
      }
    }
  });

  it('has at least 150 rows', () => {
    expect(CURRENCIES.length).toBeGreaterThanOrEqual(150);
  });

  it('carries the ISO exponents for known currencies', () => {
    for (const code of [980, 840, 978, 826]) expect(describeCurrency(code).exponent).toBe(2);
    expect(describeCurrency(392).exponent).toBe(0);
  });

  it('keeps withdrawn rows that the live feed still lists', () => {
    for (const code of [975, 191, 694]) {
      const row = CURRENCIES.find((r) => r.numeric === code);
      expect(row?.withdrawn).toBe(true);
    }
  });

  it('describes the headline currencies', () => {
    expect(describeCurrency(840)).toMatchObject({
      alpha: 'USD',
      name: 'US Dollar',
      exponent: 2,
      known: true,
      withdrawn: false,
    });
    expect(describeCurrency(980)).toMatchObject({ alpha: 'UAH', name: 'Ukrainian Hryvnia' });
    expect(describeCurrency(978)).toMatchObject({ alpha: 'EUR', exponent: 2 });
    expect(describeCurrency(392)).toMatchObject({ alpha: 'JPY', exponent: 0 });
    expect(describeCurrency(975)).toMatchObject({ alpha: 'BGN', withdrawn: true, exponent: null });
  });
});

describe('fixture codes', () => {
  it('resolves every code in rates-ok.json, including the withdrawn 975', () => {
    expect(fixture.length).toBeGreaterThan(0);
    for (const entry of fixture) {
      expect(describeCurrency(entry.currencyCodeA).known).toBe(true);
      expect(describeCurrency(entry.currencyCodeB).known).toBe(true);
    }
  });
});

describe('DisplayNames', () => {
  const display = new Intl.DisplayNames(['en'], { type: 'currency', fallback: 'none' });

  it('resolves an English name for every alpha code outside the allowlist', () => {
    for (const r of CURRENCIES) {
      if (KNOWN_UNRESOLVED.has(r.alpha)) continue;
      const name = display.of(r.alpha);
      expect(name, r.alpha).toBeTypeOf('string');
      expect(name?.length, r.alpha).toBeGreaterThan(0);
    }
  });

  it('names USD and UAH in English', () => {
    expect(describeCurrency(840).name).toBe('US Dollar');
    expect(describeCurrency(980).name).toBe('Ukrainian Hryvnia');
  });

  it('names allowlisted codes from ICU when it can and falls back to the alpha code when it cannot', () => {
    for (const alpha of KNOWN_UNRESOLVED) {
      const expected = display.of(alpha) ?? alpha;
      const row = CURRENCIES.find((r) => r.alpha === alpha);
      if (row !== undefined) expect(describeCurrency(row.numeric).name).toBe(expected);
      expect(currencyName(alpha)).toBe(expected);
    }
  });

  it('falls back to the alpha code for a code no ICU names, independent of the ICU version', () => {
    expect(display.of('XQZ')).toBeUndefined();
    expect(currencyName('XQZ')).toBe('XQZ');
  });

  it('falls back to the input for a malformed alpha code instead of throwing', () => {
    expect(currencyName('not a code')).toBe('not a code');
  });
});

describe('fallback', () => {
  it('labels an unlisted non-negative integer as UNKNOWN(code)', () => {
    expect(describeCurrency(9999)).toMatchObject({
      alpha: 'UNKNOWN(9999)',
      name: 'UNKNOWN(9999)',
      exponent: null,
      known: false,
      withdrawn: false,
    });
  });

  it('labels invalid input as UNKNOWN(?) without throwing', () => {
    const inputs: unknown[] = [NaN, -1, 1.5, Infinity, '840', null, undefined, {}];
    for (const input of inputs) {
      const label = describeCurrency(input as number);
      expect(label.alpha).toBe('UNKNOWN(?)');
      expect(label.name).toBe('UNKNOWN(?)');
      expect(label.known).toBe(false);
      expect(label.exponent).toBeNull();
    }
  });

  it('finds currencies by alpha code case-insensitively', () => {
    expect(findCurrencyByAlpha('usd')?.numeric).toBe(840);
    expect(findCurrencyByAlpha('UAH')?.numeric).toBe(980);
  });

  it('returns undefined for unknown or hostile alpha codes without throwing', () => {
    expect(findCurrencyByAlpha('ZZZ')).toBeUndefined();
    expect(findCurrencyByAlpha('__proto__')).toBeUndefined();
    expect(findCurrencyByAlpha('constructor')).toBeUndefined();
    expect(findCurrencyByAlpha(42 as unknown as string)).toBeUndefined();
  });
});
