import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { UpstreamError } from '../../src/errors.js';
import type { RatesResult, RatesSource } from '../../src/monobank/client.js';
import { parseRates } from '../../src/monobank/schemas.js';
import { getCurrencyRates } from '../../src/tools/get-currency-rates.js';
import { toToolHandler } from '../../src/tools/define-tool.js';

function loadRates(name: string) {
  const url = new URL(`../fixtures/currency/${name}`, import.meta.url);
  return parseRates(JSON.parse(readFileSync(url, 'utf8')) as unknown).rates;
}

function handlerFor(source: RatesSource) {
  const logError = vi.fn<(message: string) => void>();
  return toToolHandler(getCurrencyRates, { token: undefined, logError, rates: source });
}

function stubSource(result: RatesResult): RatesSource {
  return { getRates: () => Promise.resolve(result) };
}

const fresh12: RatesResult = { rates: loadRates('rates-ok.json'), ageSeconds: 12, stale: false };

function textOf(result: { content: { text: string }[] }): string {
  return result.content[0]?.text ?? '';
}

describe('get_currency_rates handler', () => {
  it('returns the three default lines and the cache age when pairs is omitted', async () => {
    const result = await handlerFor(stubSource(fresh12))({});
    const text = textOf(result);
    expect(result.isError).toBeUndefined();
    expect(text).toContain('cached, age 12 s');
    expect(text).toContain('USD/UAH (US Dollar / Ukrainian Hryvnia): buy 45.04, sell 45.4401');
    expect(text).toContain('EUR/UAH (Euro / Ukrainian Hryvnia): buy 48.9, sell 49.4951');
    expect(text).toContain('EUR/USD (Euro / US Dollar): buy 1.083, sell 1.093');
    expect(text).not.toContain('GBP/UAH');
  });

  it('returns only the EUR/UAH line for pairs ["EUR"]', async () => {
    const result = await handlerFor(stubSource(fresh12))({ pairs: ['EUR'] });
    const text = textOf(result);
    expect(result.isError).toBeUndefined();
    expect(text).toContain('EUR/UAH (Euro / Ukrainian Hryvnia): buy 48.9, sell 49.4951');
    expect(text).not.toContain('USD/UAH');
    expect(text).not.toContain('EUR/USD');
    expect(text).not.toContain('Not found');
  });

  it('maps an upstream failure to static isError text carrying the HTTP status', async () => {
    const failing: RatesSource = {
      getRates: () => Promise.reject(new UpstreamError('server', 502)),
    };
    const result = await handlerFor(failing)({});
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('HTTP 502');
  });
});
