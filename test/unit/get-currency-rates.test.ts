import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { UpstreamError } from '../../src/errors.js';
import type { RatesResult, RatesSource } from '../../src/monobank/client.js';
import { parseRates } from '../../src/monobank/schemas.js';
import { getCurrencyRates } from '../../src/tools/get-currency-rates.js';
import { toToolHandler } from '../../src/tools/define-tool.js';
import { unusedStatementSource } from '../helpers/statement-factory.js';

function loadRates(name: string) {
  const url = new URL(`../fixtures/currency/${name}`, import.meta.url);
  return parseRates(JSON.parse(readFileSync(url, 'utf8')) as unknown).rates;
}

function handlerFor(source: RatesSource) {
  const logError = vi.fn<(message: string) => void>();
  const clientInfo = {
    getClientInfo: () =>
      Promise.reject(new Error('clientInfo must not be called in rates handler tests')),
  };
  return toToolHandler(getCurrencyRates, {
    token: undefined,
    logError,
    rates: source,
    clientInfo,
    statements: unusedStatementSource(),
    now: () => Date.now(),
  });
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

  it.each([['usd/uah'], ['840/980']])('returns the USD/UAH line for pairs [%j]', async (pair) => {
    const result = await handlerFor(stubSource(fresh12))({ pairs: [pair] });
    const text = textOf(result);
    expect(result.isError).toBeUndefined();
    expect(text).toContain('USD/UAH (US Dollar / Ukrainian Hryvnia): buy 45.04, sell 45.4401');
    expect(text).not.toContain('EUR/UAH');
  });

  it('returns both lines for one comma-joined string', async () => {
    const result = await handlerFor(stubSource(fresh12))({ pairs: ['USD/UAH, EUR'] });
    const text = textOf(result);
    expect(text).toContain('USD/UAH (');
    expect(text).toContain('EUR/UAH (');
    expect(text).not.toContain('EUR/USD');
  });

  it('returns every upstream pair for ["all"], including cross-only pairs', async () => {
    const result = await handlerFor(stubSource(fresh12))({ pairs: ['all'] });
    const text = textOf(result);
    expect(text).toContain('JPY/UAH (Japanese Yen / Ukrainian Hryvnia): cross 0.2845');
    expect(text.split('\n')).toHaveLength(1 + 6);
  });

  it('returns a normal result with guidance for a reversed pair', async () => {
    const result = await handlerFor(stubSource(fresh12))({ pairs: ['UAH/USD'] });
    expect(result.isError).toBeUndefined();
    expect(textOf(result)).toContain("Not found in Monobank's current rate list: UAH/USD");
    expect(textOf(result)).toContain('Available pairs: USD/UAH');
  });

  it('still fetches rates when every entry is invalid, so the pairs can be listed', async () => {
    const getRates = vi.fn(() => Promise.resolve(fresh12));
    const result = await handlerFor({ getRates })({ pairs: ['ABC'] });
    expect(getRates).toHaveBeenCalledTimes(1);
    expect(result.isError).toBeUndefined();
    expect(textOf(result)).toContain('ABC');
    expect(textOf(result)).toContain('Available pairs:');
  });

  it('renders a STALE header from a stale result', async () => {
    const staleResult: RatesResult = {
      rates: loadRates('rates-ok.json'),
      ageSeconds: 900,
      stale: true,
      reason: 'ip-blocked',
      retryAfterSeconds: 82800,
    };
    const result = await handlerFor(stubSource(staleResult))({});
    expect(result.isError).toBeUndefined();
    expect(textOf(result).split('\n')[0]).toContain('STALE:');
  });

  it('rejects more than 20 entries and an entry longer than 32 characters (T-02-12)', () => {
    const tooMany = Array.from({ length: 21 }, () => 'USD');
    expect(getCurrencyRates.inputSchema.safeParse({ pairs: tooMany }).success).toBe(false);
    expect(getCurrencyRates.inputSchema.safeParse({ pairs: ['A'.repeat(33)] }).success).toBe(false);
    expect(getCurrencyRates.inputSchema.safeParse({ pairs: ['A'.repeat(32)] }).success).toBe(true);
    expect(getCurrencyRates.inputSchema.safeParse({ pairs: tooMany.slice(0, 20) }).success).toBe(
      true,
    );
  });
});
