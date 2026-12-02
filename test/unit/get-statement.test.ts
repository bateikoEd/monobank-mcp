import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MonobankClient } from '../../src/monobank/client.js';
import { toToolHandler } from '../../src/tools/define-tool.js';
import { getStatement } from '../../src/tools/get-statement.js';
import {
  createFetchStub,
  jsonResponse,
  readFixture,
  type FetchStub,
  type StubReply,
} from '../helpers/fetch-stub.js';

// Fake timers drive the injected clock. T0 = 2026-12-02T12:00:00Z (14:00 in Kyiv, UTC+2).
const T0 = Date.UTC(2026, 11, 2, 12, 0, 0);
// Made up, never a real token; nothing here sends it anywhere but a fetch stub.
const CANARY = `canary-${randomUUID()}`;
const UAH_ACCOUNT = 'acc-uah-black-0001';

function clientInfoReply(): Response {
  return jsonResponse(JSON.parse(readFixture('ok-multi-currency.json', 'client-info')) as unknown);
}

function statementReply(name = 'normal.json'): Response {
  return jsonResponse(JSON.parse(readFixture(name, 'statement')) as unknown);
}

interface Harness {
  client: MonobankClient;
  stub: FetchStub;
  handler: (args: unknown) => ReturnType<ReturnType<typeof toToolHandler>>;
  logError: ReturnType<typeof vi.fn<(message: string) => void>>;
  // Requests that reached /personal/statement/.
  statementCalls: () => FetchStub['calls'];
}

function setup(replies: StubReply[], token: string | undefined = CANARY): Harness {
  const stub = createFetchStub(replies);
  const client = new MonobankClient({
    fetch: stub.fetch,
    now: () => Date.now(),
    baseUrl: 'http://monobank.test',
    timeoutMs: 1000,
    userAgent: 'monobank-mcp/test',
    logger: { info: () => undefined, warn: () => undefined },
    token,
  });
  const logError = vi.fn<(message: string) => void>();
  const handler = toToolHandler(getStatement, {
    token,
    logError,
    rates: client,
    clientInfo: client,
    statements: client,
    now: () => Date.now(),
  });
  return {
    client,
    stub,
    handler,
    logError,
    statementCalls: () => stub.calls.filter((call) => call.url.includes('/personal/statement/')),
  };
}

function textOf(result: { content: { text: string }[] }): string {
  return result.content[0]?.text ?? '';
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('tracer', () => {
  it('renders a statement for a cached account id over a Kyiv date range', async () => {
    const { client, stub, handler } = setup([clientInfoReply(), statementReply()]);
    await client.getClientInfo();
    const result = await handler({ account: UAH_ACCOUNT, from: '2026-11-01', to: '2026-11-15' });
    expect(result.isError).toBeUndefined();
    const text = textOf(result);
    expect(
      text.startsWith(
        `Monobank statement for account ${UAH_ACCOUNT} (UAH). Range 2026-11-01T00:00:00+02:00 to 2026-11-15T23:59:59+02:00 (Europe/Kyiv).`,
      ),
    ).toBe(true);
    expect(text).toContain('Showing 4 of 4 fetched');
    expect(text.split('\n').filter((line) => line.startsWith('- '))).toHaveLength(4);

    expect(stub.calls).toHaveLength(2);
    const call = stub.calls[1];
    expect(call?.url).toBe(
      `http://monobank.test/personal/statement/${UAH_ACCOUNT}/1793484000/1794779999`,
    );
    expect((call?.init?.headers as Record<string, string> | undefined)?.['X-Token']).toBe(CANARY);
  });
});
