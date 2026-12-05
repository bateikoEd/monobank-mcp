import { describe, expect, it } from 'vitest';
import { MalformedResponseError } from '../../src/errors.js';
import { MonobankClient } from '../../src/monobank/client.js';
import { parseRates } from '../../src/monobank/schemas.js';
import { toToolHandler } from '../../src/tools/define-tool.js';
import { getCurrencyRates } from '../../src/tools/get-currency-rates.js';
import { createFetchStub, jsonResponse, readFixture } from '../helpers/fetch-stub.js';

const MARKER = 'HOSTILE-INJECTION-MARKER';

function fixture(name: string): unknown {
  return JSON.parse(readFixture(name));
}

const valid = {
  currencyCodeA: 840,
  currencyCodeB: 980,
  date: 1796162473,
  rateBuy: 45.04,
  rateSell: 45.4401,
};

describe('parseRates', () => {
  it('parses the happy-path fixture', () => {
    const { rates, dropped } = parseRates(fixture('rates-ok.json'));
    expect(rates).toHaveLength(6);
    expect(dropped).toBe(0);
  });

  it('rejects an object, an empty array and an array with no valid entry', () => {
    expect(() => parseRates(fixture('rates-wrong-shape.json'))).toThrow(MalformedResponseError);
    expect(() => parseRates([])).toThrow(MalformedResponseError);
    expect(() => parseRates([{ nonsense: true }, 'text', null])).toThrow(MalformedResponseError);
  });

  it('drops an entry whose rate is an instruction-shaped string and never returns the string', () => {
    const { rates, dropped } = parseRates(fixture('rates-hostile-string.json'));
    expect(rates).toHaveLength(1);
    expect(rates[0]?.currencyCodeA).toBe(840);
    expect(dropped).toBe(1);
    expect(JSON.stringify(rates)).not.toContain(MARKER);
  });

  it.each([
    ['no rate field', { currencyCodeA: 840, currencyCodeB: 980, date: 1796162473 }],
    ['an out-of-range date', { ...valid, date: 5_000_000_000 }],
    ['a negative rate', { ...valid, rateBuy: -1 }],
    ['a fractional currency code', { ...valid, currencyCodeA: 840.5 }],
  ])('drops an entry with %s', (_label, entry) => {
    const { rates, dropped } = parseRates([valid, entry]);
    expect(rates).toHaveLength(1);
    expect(dropped).toBe(1);
  });

  it('keeps rates exactly on the bounds 0.000001 and 1000000 (D-23)', () => {
    const { rates, dropped } = parseRates([
      { ...valid, rateBuy: 0.000001, rateSell: undefined },
      {
        ...valid,
        currencyCodeA: 978,
        rateBuy: undefined,
        rateSell: undefined,
        rateCross: 1_000_000,
      },
    ]);
    expect(rates).toHaveLength(2);
    expect(dropped).toBe(0);
  });

  it('drops and counts entries whose rate is outside the bounds (D-23)', () => {
    const { rates, dropped } = parseRates([
      valid,
      { ...valid, rateBuy: 2_000_000 },
      { ...valid, rateBuy: undefined, rateSell: undefined, rateCross: 0.0000001 },
    ]);
    expect(rates).toHaveLength(1);
    expect(dropped).toBe(2);
  });

  it('strips unknown keys from kept entries', () => {
    const { rates } = parseRates([{ ...valid, note: `${MARKER} extra` }]);
    expect(rates[0]).not.toHaveProperty('note');
    expect(JSON.stringify(rates)).not.toContain(MARKER);
  });

  it('keeps a hostile string out of the tool text', async () => {
    const stub = createFetchStub([jsonResponse(fixture('rates-hostile-string.json'))]);
    const client = new MonobankClient({
      fetch: stub.fetch,
      now: () => 0,
      baseUrl: 'http://monobank.test',
      timeoutMs: 1000,
      userAgent: 'monobank-mcp/test',
      logger: { info: () => undefined, warn: () => undefined },
    });
    const handler = toToolHandler(getCurrencyRates, {
      token: undefined,
      logError: () => undefined,
      rates: client,
      clientInfo: client,
      statements: client,
      now: () => Date.now(),
    });
    const result = await handler({});
    expect(result.isError).toBeUndefined();
    const text = result.content[0]?.text ?? '';
    expect(text).toContain('USD/UAH');
    expect(text).toContain("Not found in Monobank's current rate list: EUR/UAH");
    expect(text).not.toContain(MARKER);
    expect(text).not.toContain('MONOBANK_TOKEN');
    expect(stub.calls).toHaveLength(1);
  });
});
