import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ENDPOINTS, statementPath } from '../../src/monobank/endpoints.js';
import { getJson, type HttpDeps } from '../../src/monobank/http.js';
import { parseStatement } from '../../src/monobank/statement-schema.js';
import { createFetchStub, readFixture, textResponse } from '../helpers/fetch-stub.js';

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
