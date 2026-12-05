import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { INTERNAL_ERROR_TEXT } from '../../src/errors.js';
import { MonobankClient } from '../../src/monobank/client.js';
import type { StatementSource } from '../../src/monobank/statement-schema.js';
import { createFetchStub, jsonResponse, readFixture } from '../helpers/fetch-stub.js';

// 04-SECURITY F3: on a runtime without Europe/Kyiv time-zone data, a range given as Unix seconds or
// as a Z instant never touches the Kyiv formatter in planRange. get_statement must still fail
// BEFORE anything is sent, so the internal-error text "Nothing was sent to Monobank." stays true.

// Injected clock, no fake timers: 2026-12-02T12:00:00Z.
const T0 = Date.UTC(2026, 11, 2, 12, 0, 0);
// Made up, never a real token; nothing here sends it anywhere but a fetch stub.
const CANARY = `canary-${randomUUID()}`;
const ACCOUNT = 'acc-uah-black-0001';
const REAL_INTL = Intl;

async function loadTool() {
  vi.resetModules();
  const { getStatement } = await import('../../src/tools/get-statement.js');
  const { toToolHandler } = await import('../../src/tools/define-tool.js');
  return { getStatement, toToolHandler };
}

function stubNoTimeZoneData(): void {
  const construct = vi.fn(() => {
    throw new RangeError('Invalid time zone specified');
  });
  vi.stubGlobal('Intl', { ...Intl, DateTimeFormat: construct });
}

function newClient() {
  const stub = createFetchStub([
    jsonResponse(JSON.parse(readFixture('normal.json', 'statement')) as unknown),
  ]);
  const client = new MonobankClient({
    fetch: stub.fetch,
    now: () => T0,
    baseUrl: 'http://monobank.test',
    timeoutMs: 1000,
    userAgent: 'monobank-mcp/test',
    logger: { info: () => undefined, warn: () => undefined },
    token: CANARY,
  });
  return { client, stub };
}

const RANGES: [string, string, string][] = [
  ['Unix seconds', '1793484000', '1794779999'],
  ['Z instants', '2026-10-31T22:00:00Z', '2026-11-15T21:59:59Z'],
];

afterEach(() => {
  // Restore only Intl: vi.unstubAllGlobals() would also remove the TEST-01 no-network fetch stub.
  vi.stubGlobal('Intl', REAL_INTL);
  vi.resetModules();
});

describe('get_statement on a runtime without time-zone data (F3)', () => {
  it('control: with the real Intl the same Unix-seconds call succeeds with one statement request', async () => {
    const { getStatement, toToolHandler } = await loadTool();
    const { client, stub } = newClient();
    const handler = toToolHandler(getStatement, {
      token: CANARY,
      logError: () => undefined,
      rates: client,
      clientInfo: client,
      statements: client,
      now: () => T0,
    });
    const result = await handler({ account: ACCOUNT, from: '1793484000', to: '1794779999' });
    expect(result.isError).toBeUndefined();
    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0]?.url).toContain('/personal/statement/');
  });

  it.each(RANGES)(
    '%s: fails with the internal-error text before the statement source is called',
    async (_form, from, to) => {
      const { getStatement, toToolHandler } = await loadTool();
      stubNoTimeZoneData();
      const getStatementSpy = vi.fn<StatementSource['getStatement']>(() =>
        Promise.reject(new Error('the statement source must not be reached')),
      );
      const source: StatementSource = {
        getStatement: getStatementSpy,
        cachedAccountIds: () => undefined,
        accountCurrency: () => undefined,
      };
      const logError = vi.fn<(message: string) => void>();
      const handler = toToolHandler(getStatement, {
        token: CANARY,
        logError,
        rates: { getRates: () => Promise.reject(new Error('rates are not used')) },
        clientInfo: { getClientInfo: () => Promise.reject(new Error('client info is not used')) },
        statements: source,
        now: () => T0,
      });
      const result = await handler({ account: ACCOUNT, from, to });
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toBe(INTERNAL_ERROR_TEXT);
      expect(logError).toHaveBeenCalledWith('tool get_statement failed: RangeError');
      expect(getStatementSpy).not.toHaveBeenCalled();
    },
  );

  it('with a real client, sends no request at all', async () => {
    const { getStatement, toToolHandler } = await loadTool();
    stubNoTimeZoneData();
    const { client, stub } = newClient();
    const handler = toToolHandler(getStatement, {
      token: CANARY,
      logError: () => undefined,
      rates: client,
      clientInfo: client,
      statements: client,
      now: () => T0,
    });
    const result = await handler({ account: ACCOUNT, from: '1793484000', to: '1794779999' });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe(INTERNAL_ERROR_TEXT);
    expect(stub.calls).toHaveLength(0);
  });
});
