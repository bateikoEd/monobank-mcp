import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  computeNetWorth,
  formatNetWorthText,
  needsRates,
  ratesUnavailableReason,
  type RatesOutcome,
} from '../../src/domain/net-worth.js';
import { ownFundsByCurrency } from '../../src/domain/client-info.js';
import {
  CONFIG_ERROR_TEXT,
  INTERNAL_ERROR_TEXT,
  IpBlockedError,
  MalformedResponseError,
  RateLimitedError,
  UpstreamError,
} from '../../src/errors.js';
import type {
  ClientInfoResult,
  ClientInfoSource,
  RatesResult,
  RatesSource,
} from '../../src/monobank/client.js';
import { parseClientInfo, type ClientInfo } from '../../src/monobank/client-info-schema.js';
import { parseRates, type Rate } from '../../src/monobank/schemas.js';
import { toToolHandler } from '../../src/tools/define-tool.js';
import { getNetWorth } from '../../src/tools/get-net-worth.js';
import { unusedStatementSource } from '../helpers/statement-factory.js';

function fixture(dir: string, name: string): unknown {
  return JSON.parse(
    readFileSync(fileURLToPath(new URL(`../fixtures/${dir}/${name}`, import.meta.url)), 'utf8'),
  ) as unknown;
}

const okInfo: ClientInfo = parseClientInfo(fixture('client-info', 'ok-multi-currency.json'));
const okRates: readonly Rate[] = parseRates(fixture('currency', 'rates-ok.json')).rates;

const freshInfo = (info: ClientInfo = okInfo): ClientInfoResult => ({
  info,
  ageSeconds: 0,
  stale: false,
});
const freshRates = (ageSeconds = 0, rates: readonly Rate[] = okRates): RatesResult => ({
  rates,
  ageSeconds,
  stale: false,
});
const okOutcome = (result: RatesResult = freshRates()): RatesOutcome => ({ kind: 'ok', result });

function account(
  code: number,
  balance: number,
  extra: { creditLimit?: number; type?: string } = {},
): ClientInfo['accounts'][number] {
  return { id: `acc-${String(code)}-${String(balance)}`, balance, currencyCode: code, ...extra };
}

function infoOf(accounts: ClientInfo['accounts'], dropped = 0): ClientInfo {
  return { accounts, jars: [], dropped };
}

function textFor(
  info: ClientInfo,
  rates: RatesOutcome,
  options: { includeJars?: boolean; clientInfo?: ClientInfoResult } = {},
): string {
  return formatNetWorthText({
    clientInfo: options.clientInfo ?? freshInfo(info),
    includeJars: options.includeJars ?? true,
    rates,
    minIntervalSeconds: 60,
  });
}

const CONTRACT = [
  'Net worth in UAH from Monobank own funds (credit limits are not own funds; jars included).',
  'Monobank client info (fetched now).',
  'Rates: Monobank public rates, fetched now.',
  'OWN FUNDS BY CURRENCY, each converted to UAH once (rounded half away from zero to 0.01 UAH)',
  '- UAH 14846.17 (minor 1484617): already UAH; includes credit used',
  '- USD 1235.06 (minor 123506) -> 55627.10 UAH (minor 5562710) at buy rate 45.04, rate time 2026-12-01T22:01:13Z',
  '- EUR 500.00 (minor 50000) -> 24450.00 UAH (minor 2445000) at buy rate 48.9, rate time 2026-12-02T10:10:06Z',
  'TOTAL: 94923.27 UAH (minor 9492327)',
  'Included: 4 accounts (black 2, fop 1, white 1) and 2 jars.',
  'CREDIT LIMITS (not own funds, not in the total): UAH 50000.00 (minor 5000000)',
  "Note: for accounts with a credit limit, ownFunds = balance - creditLimit, because balance is taken to include the credit limit (community convention, not stated in Monobank's official spec).",
].join('\n');

describe('output contract', () => {
  it('matches the 11 contract lines for the ok fixture exactly', () => {
    expect(textFor(okInfo, okOutcome())).toBe(CONTRACT);
  });

  it('without jars totals 84900.75 UAH and says so', () => {
    const lines = textFor(okInfo, okOutcome(), { includeJars: false }).split('\n');
    expect(lines[0]).toBe(
      'Net worth in UAH from Monobank own funds (credit limits are not own funds; jars excluded).',
    );
    expect(lines).toContain('- UAH 4846.17 (minor 484617): already UAH; includes credit used');
    expect(lines).toContain(
      '- USD 1234.56 (minor 123456) -> 55604.58 UAH (minor 5560458) at buy rate 45.04, rate time 2026-12-01T22:01:13Z',
    );
    expect(lines).toContain('TOTAL: 84900.75 UAH (minor 8490075)');
    expect(lines).toContain('Included: 4 accounts (black 2, fop 1, white 1); jars excluded.');
  });

  it('prints "- none" and a zero total for no accounts and no jars', () => {
    const lines = textFor(infoOf([]), { kind: 'not-needed' }).split('\n');
    expect(lines).toContain('- none');
    expect(lines).toContain('TOTAL: 0.00 UAH (minor 0)');
    expect(lines).toContain('Included: 0 accounts and 0 jars.');
  });

  it('quotes an account type that is not a short word', () => {
    const text = textFor(infoOf([account(980, 100, { type: 'a b"c' })]), { kind: 'not-needed' });
    expect(text).toContain('Included: 1 accounts ("a b\\"c" 1) and 0 jars.');
  });

  it('ends with the dropped caveat when entries were skipped', () => {
    const text = textFor({ ...okInfo, dropped: 2 }, okOutcome());
    expect(text.split('\n').at(-1)).toBe(
      "Note: 2 account or jar entries in Monobank's response could not be read and were skipped; the total may be incomplete.",
    );
  });

  it('puts the STALE client-info header second', () => {
    const stale: ClientInfoResult = {
      info: okInfo,
      ageSeconds: 45,
      stale: true,
      reason: 'limited-locally',
      retryAfterSeconds: 15,
    };
    const lines = textFor(okInfo, okOutcome(), { clientInfo: stale }).split('\n');
    expect(lines[1]).toMatch(/^STALE: this server's own rate limiter is holding requests/);
    expect(lines[1]).toContain('retryAfterSeconds: 15.');
  });
});

describe('conversion', () => {
  const usdRate: Rate[] = [
    { currencyCodeA: 840, currencyCodeB: 980, date: 1796162473, rateBuy: 45.05 },
  ];

  it('rounds the exact tie half away from zero: USD 50 minor at 45.05 is 22.53 UAH', () => {
    const text = textFor(infoOf([account(840, 50)]), okOutcome(freshRates(0, usdRate)));
    expect(text).toContain('-> 22.53 UAH (minor 2253)');
    expect(text).toContain('TOTAL: 22.53 UAH (minor 2253)');
  });

  it('rounds a negative tie away from zero and labels credit used', () => {
    const text = textFor(
      infoOf([account(840, 0, { creditLimit: 50 })]),
      okOutcome(freshRates(0, usdRate)),
    );
    expect(text).toContain('-> -22.53 UAH (minor -2253)');
    expect(text).toContain('; includes credit used');
    expect(text).toContain('TOTAL: -22.53 UAH (minor -2253)');
  });

  it('labels a cross rate as indicative, not a buy rate', () => {
    const text = textFor(infoOf([account(826, 10000)]), okOutcome());
    expect(text).toContain(
      '- GBP 100.00 (minor 10000) -> 5956.15 UAH (minor 595615) at cross rate 59.5615 (indicative, not a buy rate), rate time 2026-12-02T15:36:02Z',
    );
  });

  it('converts a currency with exponent 0 (JPY) to hryvnia minor units', () => {
    const text = textFor(infoOf([account(392, 12345)]), okOutcome());
    expect(text).toContain('-> 3512.15 UAH (minor 351215)');
  });

  it('never converts a null-exponent currency, even when a rate exists (F-8)', () => {
    const text = textFor(infoOf([account(975, 2500)]), okOutcome());
    expect(text).toContain(
      '- BGN minor 2500 (unknown minor-unit exponent): not converted (unknown minor-unit exponent), excluded from the total',
    );
    expect(text).toContain('TOTAL: 0.00 UAH (minor 0), excluding BGN (see above)');
  });

  it('lists a currency with no direct rate as not converted and names both in the total', () => {
    const text = textFor(infoOf([account(124, 10000), account(975, 2500)]), okOutcome());
    expect(text).toContain(
      "- CAD 100.00 (minor 10000): not converted (no buy or cross CAD/UAH rate in Monobank's list), excluded from the total",
    );
    expect(text).toContain('TOTAL: 0.00 UAH (minor 0), excluding CAD, BGN (see above)');
  });

  it('uses only the direct X/UAH pair: a pair that is not X/UAH is not used', () => {
    const inverted: Rate[] = [{ currencyCodeA: 980, currencyCodeB: 840, date: 1, rateBuy: 0.02 }];
    const net = computeNetWorth(ownFundsByCurrency(infoOf([account(840, 100)]), true), inverted);
    expect(net.lines[0]).toMatchObject({ kind: 'not-converted', reason: 'no-rate' });
  });

  it('prefers the buy rate over the cross rate when both are present', () => {
    const both: Rate[] = [
      { currencyCodeA: 840, currencyCodeB: 980, date: 1, rateBuy: 40, rateCross: 41 },
    ];
    const net = computeNetWorth(ownFundsByCurrency(infoOf([account(840, 100)]), true), both);
    expect(net.lines[0]).toMatchObject({ kind: 'converted', rateKind: 'buy', uahMinor: 4000n });
  });

  it('needsRates is true only for a non-UAH currency with a known exponent', () => {
    expect(needsRates(ownFundsByCurrency(infoOf([account(980, 1)]), true))).toBe(false);
    expect(needsRates(ownFundsByCurrency(infoOf([account(980, 1), account(975, 1)]), true))).toBe(
      false,
    );
    expect(needsRates(ownFundsByCurrency(infoOf([account(840, 1)]), true))).toBe(true);
  });

  it('lists the credit limit separately and never adds it to own funds', () => {
    const text = textFor(infoOf([account(980, 4250050, { creditLimit: 5000000 })]), {
      kind: 'not-needed',
    });
    expect(text).toContain('- UAH -7499.50 (minor -749950): already UAH; includes credit used');
    expect(text).toContain('CREDIT LIMITS (not own funds, not in the total): UAH 50000.00');
    expect(text).toContain('TOTAL: -7499.50 UAH (minor -749950)');
  });
});

describe('rates outcome', () => {
  it('says rates are not needed when everything is in UAH', () => {
    const text = textFor(infoOf([account(980, 100)]), { kind: 'not-needed' });
    expect(text).toContain('Rates: not needed (all convertible own funds are in UAH).');
  });

  it('labels cached rates with their age', () => {
    expect(textFor(okInfo, okOutcome(freshRates(120)))).toContain(
      'Rates: Monobank public rates, cached, age 120 s.',
    );
  });

  it('uses stale rates, labels them and still computes the total', () => {
    const stale: RatesResult = {
      rates: okRates,
      ageSeconds: 900,
      stale: true,
      reason: 'unavailable',
      retryAfterSeconds: undefined,
    };
    const text = textFor(okInfo, okOutcome(stale));
    expect(text).toContain(
      'Rates: STALE: Monobank could not be reached. Using cached rates fetched 900 s ago.',
    );
    expect(text).toContain('TOTAL: 94923.27 UAH (minor 9492327)');
  });

  it('adds retryAfterSeconds to a stale rates line when known', () => {
    const stale: RatesResult = {
      rates: okRates,
      ageSeconds: 30,
      stale: true,
      reason: 'ip-blocked',
      retryAfterSeconds: 600,
    };
    expect(textFor(okInfo, okOutcome(stale))).toContain(
      'Rates: STALE: Monobank answered HTTP 403, which usually means it is blocking this IP address. Using cached rates fetched 30 s ago. retryAfterSeconds: 600.',
    );
  });

  it('gives a normal result with subtotals and a not-computed total when rates are unavailable', () => {
    const text = textFor(okInfo, { kind: 'unavailable', reason: 'Monobank could not be reached' });
    const lines = text.split('\n');
    expect(lines).toContain('Rates: unavailable (Monobank could not be reached).');
    expect(lines).toContain(
      '- USD 1235.06 (minor 123506): not converted (current rates unavailable), excluded from the total',
    );
    expect(lines).toContain(
      '- EUR 500.00 (minor 50000): not converted (current rates unavailable), excluded from the total',
    );
    expect(lines).toContain('- UAH 14846.17 (minor 1484617): already UAH; includes credit used');
    expect(lines).toContain(
      'TOTAL: not computed because current rates are unavailable (Monobank could not be reached); the per-currency own funds above are exact.',
    );
  });

  describe('ratesUnavailableReason', () => {
    it.each([
      [new RateLimitedError(42), 'Monobank is rate limiting requests, retryAfterSeconds: 42'],
      [new IpBlockedError(86400), 'HTTP 403 from Monobank, retryAfterSeconds: 86400'],
      [new UpstreamError('server', 503), 'Monobank could not be reached'],
      [new MalformedResponseError(), 'Monobank returned rates this server could not understand'],
      [new Error('boom'), undefined],
    ])('maps %s', (err, expected) => {
      expect(ratesUnavailableReason(err)).toBe(expected);
    });
  });
});

describe('tool', () => {
  function build(options: {
    info?: ClientInfo;
    clientInfoResult?: () => Promise<ClientInfoResult>;
    ratesResult?: () => Promise<RatesResult>;
    token?: string | undefined;
  }) {
    const getClientInfo = vi.fn<ClientInfoSource['getClientInfo']>(
      options.clientInfoResult ?? (() => Promise.resolve(freshInfo(options.info))),
    );
    const getRates = vi.fn<RatesSource['getRates']>(
      options.ratesResult ?? (() => Promise.resolve(freshRates())),
    );
    const logError = vi.fn<(message: string) => void>();
    const handler = toToolHandler(getNetWorth, {
      token: 'token' in options ? options.token : 'canary-token',
      logError,
      rates: { getRates },
      clientInfo: { getClientInfo },
      statements: unusedStatementSource(),
      now: () => Date.now(),
    });
    return { handler, getClientInfo, getRates };
  }

  const textOf = (result: { content: { text: string }[] }): string => result.content[0]?.text ?? '';

  it('totals the ok fixture and fetches each source once', async () => {
    const { handler, getClientInfo, getRates } = build({});
    const result = await handler({});
    expect(result.isError).toBeUndefined();
    expect(textOf(result)).toBe(CONTRACT);
    expect(getClientInfo).toHaveBeenCalledTimes(1);
    expect(getRates).toHaveBeenCalledTimes(1);
  });

  it('honours includeJars false', async () => {
    const { handler } = build({});
    const text = textOf(await handler({ includeJars: false }));
    expect(text).toContain('TOTAL: 84900.75 UAH (minor 8490075)');
  });

  it('never calls getRates for a UAH-only client or a UAH plus BGN client', async () => {
    for (const accounts of [[account(980, 100)], [account(980, 100), account(975, 5)]]) {
      const { handler, getRates } = build({ info: infoOf(accounts) });
      const result = await handler({});
      expect(result.isError).toBeUndefined();
      expect(getRates).not.toHaveBeenCalled();
    }
  });

  it('returns the static error when client info fails and does not call getRates', async () => {
    const { handler, getRates } = build({
      clientInfoResult: () => Promise.reject(new UpstreamError('server', 503)),
    });
    const result = await handler({});
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('HTTP 503');
    expect(getRates).not.toHaveBeenCalled();
  });

  it.each([
    new RateLimitedError(30),
    new IpBlockedError(86400),
    new UpstreamError('network'),
    new MalformedResponseError(),
  ])('gives a normal not-computed result when rates fail with %s', async (err) => {
    const { handler } = build({ ratesResult: () => Promise.reject(err) });
    const result = await handler({});
    expect(result.isError).toBeUndefined();
    expect(textOf(result)).toContain('TOTAL: not computed');
  });

  it('gives the internal error for an unexpected rates failure', async () => {
    const { handler } = build({ ratesResult: () => Promise.reject(new Error('boom')) });
    const result = await handler({});
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(INTERNAL_ERROR_TEXT);
  });

  it('gives the configuration error and calls nothing without a token', async () => {
    const { handler, getClientInfo, getRates } = build({ token: undefined });
    const result = await handler({});
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(CONFIG_ERROR_TEXT);
    expect(getClientInfo).not.toHaveBeenCalled();
    expect(getRates).not.toHaveBeenCalled();
  });
});
