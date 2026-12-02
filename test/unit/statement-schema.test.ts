import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  AuthError,
  ConfigError,
  IpBlockedError,
  MalformedResponseError,
  RateLimitedError,
  UpstreamError,
} from '../../src/errors.js';
import { ENDPOINTS, statementPath } from '../../src/monobank/endpoints.js';
import { getJson, type HttpDeps } from '../../src/monobank/http.js';
import { parseStatement, STATEMENT_ID_PATTERN } from '../../src/monobank/statement-schema.js';
import { createFetchStub, readFixture, textResponse } from '../helpers/fetch-stub.js';
import { buildItem, buildItems, statementBody } from '../helpers/statement-factory.js';

const ITEM_KEYS = [
  'id',
  'time',
  'description',
  'mcc',
  'hold',
  'amount',
  'operationAmount',
  'currencyCode',
  'commissionRate',
  'cashbackAmount',
  'comment',
  'counterName',
];

function deps(fetchFn: typeof fetch): HttpDeps {
  return {
    fetch: fetchFn,
    baseUrl: 'http://monobank.test',
    timeoutMs: 1000,
    userAgent: 'monobank-mcp/test',
  };
}

function fixture(name: string): unknown {
  return JSON.parse(readFixture(name, 'statement')) as unknown;
}

describe('tracer', () => {
  it('sends one token-bearing GET to the statement path and parses PII-free items', async () => {
    const token = `canary-${randomUUID()}`;
    const stub = createFetchStub([textResponse(readFixture('normal.json', 'statement'), 200)]);
    const body = await getJson(
      deps(stub.fetch),
      { ...ENDPOINTS.statement, path: statementPath('acc-1', 1793484000, 1794779999) },
      token,
    );

    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0]?.url).toBe(
      'http://monobank.test/personal/statement/acc-1/1793484000/1794779999',
    );
    const headers = stub.calls[0]?.init?.headers as Record<string, string>;
    expect(headers['X-Token']).toBe(token);
    expect(stub.calls[0]?.init?.redirect).toBe('error');

    const parsed = parseStatement(body);
    expect(parsed.items).toHaveLength(4);
    expect(parsed.rawCount).toBe(4);
    expect(parsed.dropped).toBe(0);
    for (const item of parsed.items) {
      const extra = Object.keys(item).filter((key) => !ITEM_KEYS.includes(key));
      expect(extra, Object.keys(item).join(',')).toEqual([]);
    }
    expect(parsed.items[0]).toMatchObject({ id: 'nrm-0001', amount: -45000, hold: false });
    expect(parsed.items[1]).toMatchObject({
      comment: 'for dinner',
      counterName: 'Test Counterparty',
    });
  });

  it('keeps the normal fixture free of the dropped fields', () => {
    const text = JSON.stringify(parseStatement(fixture('normal.json')));
    expect(text).not.toContain('balance');
    expect(text).not.toContain('originalMcc');
    expect(text).not.toContain('receiptId');
  });

  it('declares the statement endpoint as data with its own bucket', () => {
    expect(ENDPOINTS.statement).toEqual({
      path: '/personal/statement',
      auth: true,
      bucket: 'statement',
      ttlSeconds: 300,
      staleMaxSeconds: 900,
      minIntervalSeconds: 60,
      forbidden: 'auth',
    });
    expect(ENDPOINTS.statement.bucket).not.toBe(ENDPOINTS.clientInfo.bucket);
  });
});

describe('endpoint', () => {
  it('builds the path from an id and two integers', () => {
    expect(statementPath('acc-1', 1793484000, 1794779999)).toBe(
      '/personal/statement/acc-1/1793484000/1794779999',
    );
  });

  it("accepts the default account '0'", () => {
    expect(statementPath('0', 0, 1)).toBe('/personal/statement/0/0/1');
  });

  it.each<[string, string, number, number]>([
    ['a path traversal id', 'acc/../x', 1, 2],
    ['an id with a space', 'a b', 1, 2],
    ['an empty id', '', 1, 2],
    ['an id of 65 characters', 'a'.repeat(65), 1, 2],
    ['a float from', 'acc-1', 1.5, 2],
    ['a negative from', 'acc-1', -1, 2],
    ['a NaN to', 'acc-1', 1, Number.NaN],
    ['a to beyond 2^53', 'acc-1', 1, 2 ** 53],
  ])('rejects %s with a constant RangeError', (_name, account, from, to) => {
    let caught: unknown;
    try {
      statementPath(account, from, to);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(RangeError);
    const message = (caught as RangeError).message;
    for (const input of [account, String(from), String(to)]) {
      if (input.length > 1) expect(message).not.toContain(input);
    }
  });
});

describe('transport', () => {
  const marker = /STATEMENT-\d+-MARKER|STATEMENT-SHAPE-MARKER/;

  async function failure(
    replies: Parameters<typeof createFetchStub>[0],
    withToken = true,
  ): Promise<{ error: unknown; token: string | undefined; calls: number }> {
    const stub = createFetchStub(replies);
    const token = withToken ? `canary-${randomUUID()}` : undefined;
    try {
      await getJson(
        deps(stub.fetch),
        { ...ENDPOINTS.statement, path: statementPath('acc-1', 1793484000, 1794779999) },
        token,
      );
    } catch (error) {
      return { error, token, calls: stub.calls.length };
    }
    return expect.unreachable('getJson should have rejected');
  }

  function expectClean(result: { error: unknown; token: string | undefined }): void {
    const message = (result.error as Error).message;
    expect(message).not.toMatch(marker);
    if (result.token !== undefined) expect(message).not.toContain(result.token);
  }

  it('maps HTTP 400 to an UpstreamError of kind status for the client to remap', async () => {
    const result = await failure([textResponse('{"errorDescription":"bad range"}', 400)]);
    expect(result.error).toBeInstanceOf(UpstreamError);
    expect(result.error).toMatchObject({ kind: 'status', status: 400 });
    expectClean(result);
  });

  it('maps a 403 with a JSON object body to AuthError', async () => {
    const result = await failure([
      textResponse(readFixture('forbidden-json.json', 'statement'), 403),
    ]);
    expect(result.error).toBeInstanceOf(AuthError);
    expectClean(result);
  });

  it('maps a 403 with an HTML body to IpBlockedError with the 24 h cooldown', async () => {
    const result = await failure([textResponse(readFixture('forbidden.html'), 403)]);
    expect(result.error).toBeInstanceOf(IpBlockedError);
    expect(result.error).toMatchObject({ retryAfterSeconds: 86400 });
    expectClean(result);
  });

  it('maps a 429 with retry-after 45 to RateLimitedError 45', async () => {
    const result = await failure([
      textResponse(readFixture('error-429.json', 'statement'), 429, { 'retry-after': '45' }),
    ]);
    expect(result.error).toBeInstanceOf(RateLimitedError);
    expect(result.error).toMatchObject({ retryAfterSeconds: 45, origin: 'upstream' });
    expectClean(result);
  });

  it('maps a 429 without retry-after to the 60 s interval', async () => {
    const result = await failure([textResponse(readFixture('error-429.json', 'statement'), 429)]);
    expect(result.error).toBeInstanceOf(RateLimitedError);
    expect(result.error).toMatchObject({ retryAfterSeconds: 60 });
    expectClean(result);
  });

  it('maps a 503 to an UpstreamError of kind server', async () => {
    const result = await failure([textResponse('unavailable', 503)]);
    expect(result.error).toBeInstanceOf(UpstreamError);
    expect(result.error).toMatchObject({ kind: 'server', status: 503 });
    expectClean(result);
  });

  it('rejects with ConfigError after zero fetches when there is no token', async () => {
    const result = await failure([textResponse('[]', 200)], false);
    expect(result.error).toBeInstanceOf(ConfigError);
    expect(result.calls).toBe(0);
  });
});

describe('schema', () => {
  function without(item: Record<string, unknown>, ...keys: string[]): Record<string, unknown> {
    return Object.fromEntries(Object.entries(item).filter(([key]) => !keys.includes(key)));
  }

  it('defaults an absent hold, description, commissionRate and cashbackAmount', () => {
    const entry = without(buildItem(), 'hold', 'description', 'commissionRate', 'cashbackAmount');
    const parsed = parseStatement([entry]);
    expect(parsed.dropped).toBe(0);
    expect(parsed.items[0]).toMatchObject({
      hold: false,
      description: '',
      commissionRate: 0,
      cashbackAmount: 0,
    });
  });

  it('keeps an entry whose optional fields are all absent', () => {
    const entry = without(buildItem(), 'mcc', 'operationAmount', 'currencyCode');
    const parsed = parseStatement([entry]);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]?.mcc).toBeUndefined();
  });

  it.each<[string, Record<string, unknown>]>([
    ['a float amount', { amount: 1.5 }],
    ['an amount beyond 2^53', { amount: 2 ** 53 }],
    ['a negative time', { time: -1 }],
    ['a time as a string', { time: '1794326400' }],
    ['a currency code of 10000', { currencyCode: 10000 }],
    ['an mcc of 10000', { mcc: 10000 }],
    ['a float operation amount', { operationAmount: 0.5 }],
    ['a null amount', { amount: null }],
  ])('drops an entry with %s and counts it', (_name, change) => {
    const parsed = parseStatement([buildItem(change), buildItem({ id: 'tx-0001' })]);
    expect(parsed.items.map((item) => item.id)).toEqual(['tx-0001']);
    expect(parsed.rawCount).toBe(2);
    expect(parsed.dropped).toBe(1);
  });

  it('drops entries that are not objects without throwing', () => {
    const parsed = parseStatement([null, 'x', 7, []]);
    expect(parsed.items).toHaveLength(0);
    expect(parsed.rawCount).toBe(4);
    expect(parsed.dropped).toBe(4);
  });

  it('returns an empty page for an empty array', () => {
    expect(parseStatement([])).toEqual({ items: [], rawCount: 0, dropped: 0 });
  });

  it.each<[string, string]>([
    ['a base64 id with an equals sign', 'ZuHWzqkKGVo='],
    ['an id with every allowed symbol', 'abc_-+/='],
    ['an id of 128 characters', 'a'.repeat(128)],
  ])('keeps %s', (_name, id) => {
    expect(STATEMENT_ID_PATTERN.test(id)).toBe(true);
    const parsed = parseStatement([buildItem({ id })]);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.dropped).toBe(0);
  });

  it.each<[string, string]>([
    ['an empty id', ''],
    ['an id of 129 characters', 'a'.repeat(129)],
    ['an id with a space', 'a b'],
    ['an id with a newline', 'a\nb'],
    ['an id with a quote', 'a"b'],
    ['an id with angle brackets', '<x>'],
  ])('drops %s', (_name, id) => {
    expect(STATEMENT_ID_PATTERN.test(id)).toBe(false);
    const parsed = parseStatement([buildItem({ id })]);
    expect(parsed.items).toHaveLength(0);
    expect(parsed.dropped).toBe(1);
  });

  it('throws MalformedResponseError for a body that is not an array', () => {
    for (const input of [null, {}, 'x', 7, { items: [] }]) {
      expect(() => parseStatement(input)).toThrow(MalformedResponseError);
    }
  });
});

describe('fixtures', () => {
  it('parses foreign-currency with the transaction currency kept per item', () => {
    const parsed = parseStatement(fixture('foreign-currency.json'));
    expect(parsed.items).toHaveLength(3);
    expect(parsed.items[0]).toMatchObject({
      id: 'fx-0001',
      currencyCode: 980,
      operationAmount: -45000,
      amount: -1050,
    });
  });

  it('parses hold with exactly one hold item', () => {
    const parsed = parseStatement(fixture('hold.json'));
    expect(parsed.items).toHaveLength(3);
    expect(parsed.items.filter((item) => item.hold)).toHaveLength(1);
  });

  it('parses jar with two top-ups', () => {
    expect(parseStatement(fixture('jar.json')).items).toHaveLength(2);
  });

  it('parses credit-card with a commission on the first item', () => {
    const parsed = parseStatement(fixture('credit-card.json'));
    expect(parsed.items).toHaveLength(3);
    expect(parsed.items[0]).toMatchObject({ id: 'cc-0001', commissionRate: 1500 });
  });

  it('parses the two cashback fixtures', () => {
    const uah = parseStatement(fixture('cashback-uah.json'));
    const miles = parseStatement(fixture('cashback-miles.json'));
    expect(uah.items).toHaveLength(1);
    expect(uah.items[0]?.cashbackAmount).toBe(1500);
    expect(miles.items).toHaveLength(1);
    expect(miles.items[0]?.cashbackAmount).toBe(12);
  });

  it('parses exponent-0 with the yen currency code', () => {
    const parsed = parseStatement(fixture('exponent-0.json'));
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.every((item) => item.currencyCode === 392)).toBe(true);
  });

  it('parses malformed-items into 2 kept and 3 dropped of 5', () => {
    const parsed = parseStatement(fixture('malformed-items.json'));
    expect(parsed.rawCount).toBe(5);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.dropped).toBe(3);
  });

  it('throws MalformedResponseError for malformed-shape without echoing its text', () => {
    try {
      parseStatement(fixture('malformed-shape.json'));
      expect.unreachable('parseStatement should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(MalformedResponseError);
      expect((err as Error).message).not.toContain('STATEMENT-SHAPE-MARKER');
    }
  });

  describe('hostile-text', () => {
    const parsed = parseStatement(fixture('hostile-text.json'));
    const item = parsed.items[0];

    it('keeps the item and drops nothing', () => {
      expect(parsed.items).toHaveLength(1);
      expect(parsed.dropped).toBe(0);
    });

    it('drops every personal field and unknown key at the boundary', () => {
      const text = JSON.stringify(parsed.items);
      for (const sentinel of [
        'UA00SENTINELIBAN',
        'SENTINEL-EDRPOU',
        'SENTINEL-RECEIPT',
        'SENTINEL-INVOICE',
        'SENTINEL-EXTRA',
        '31415926',
        '7777',
      ]) {
        expect(text, sentinel).not.toContain(sentinel);
      }
      const keys = Object.keys(item ?? {});
      for (const key of ['balance', 'originalMcc', 'extraField', 'counterIban', 'receiptId']) {
        expect(keys).not.toContain(key);
      }
    });

    it('leaves the raw text untouched: cleaning is the renderer job', () => {
      expect(item?.description).toContain('\n');
      expect(item?.description).toContain('‮');
      expect(item?.comment).toHaveLength(5000);
    });
  });
});

describe('factory', () => {
  it('builds 500 unique valid items, newest first, 60 s apart', () => {
    const items = buildItems({ count: 500, newest: 1794700000 });
    expect(items).toHaveLength(500);
    const ids = items.map((entry) => entry.id as string);
    expect(new Set(ids).size).toBe(500);
    expect(ids.every((id) => STATEMENT_ID_PATTERN.test(id))).toBe(true);
    for (let index = 1; index < items.length; index += 1) {
      expect((items[index - 1]?.time as number) - (items[index]?.time as number)).toBe(60);
    }
    const parsed = parseStatement(JSON.parse(statementBody(items)) as unknown);
    expect(parsed.items).toHaveLength(500);
    expect(parsed.rawCount).toBe(500);
    expect(parsed.dropped).toBe(0);
  });

  it('applies a prefix and an override to the given index only', () => {
    const items = buildItems({
      count: 3,
      newest: 1794700000,
      prefix: 'p2-',
      overrides: (index) => (index === 1 ? { hold: true } : {}),
    });
    expect(items.map((entry) => entry.id)).toEqual(['p2-0000', 'p2-0001', 'p2-0002']);
    expect(items.map((entry) => entry.hold)).toEqual([false, true, false]);
  });
});
