import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MonobankClient } from '../../src/monobank/client.js';
import {
  createFetchStub,
  jsonResponse,
  readFixture,
  type FetchStub,
  type StubReply,
} from '../helpers/fetch-stub.js';

// D-08 to D-12: fake timers drive the injected clock. The HTTP timeout is an AbortSignal.timeout
// that fake timers do not control, so nothing here depends on it.
const T0 = Date.UTC(2026, 11, 2, 12, 0, 0);
const T0_SECONDS = Math.floor(T0 / 1000);
// Made up, never a real token (T-04-19, T-04-20).
const CANARY = `canary-${randomUUID()}`;

const FROM = 1793484000;
const TO = 1794779999;

function advance(seconds: number): void {
  vi.setSystemTime(Date.now() + seconds * 1000);
}

function normalItems(): unknown[] {
  return JSON.parse(readFixture('normal.json', 'statement')) as unknown[];
}

// The fixture served in a shuffled order, so the client's own sort is what orders the page.
function shuffled(): Response {
  const items = normalItems();
  const byId = new Map(items.map((item) => [(item as { id: string }).id, item]));
  const order = ['nrm-0003', 'nrm-0001', 'nrm-0004', 'nrm-0002'];
  return jsonResponse(order.map((id) => byId.get(id)));
}

interface Harness {
  client: MonobankClient;
  stub: FetchStub;
  info: ReturnType<typeof vi.fn>;
  warn: ReturnType<typeof vi.fn>;
}

function setup(replies: StubReply[]): Harness {
  const stub = createFetchStub(replies);
  const info = vi.fn();
  const warn = vi.fn();
  const client = new MonobankClient({
    fetch: stub.fetch,
    now: () => Date.now(),
    baseUrl: 'http://monobank.test',
    timeoutMs: 1000,
    userAgent: 'monobank-mcp/test',
    logger: { info, warn },
    token: CANARY,
  });
  return { client, stub, info, warn };
}

function headersOf(call: FetchStub['calls'][number] | undefined): Record<string, string> {
  return (call?.init?.headers ?? {}) as Record<string, string>;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('tracer', () => {
  it('fetches one page through the real limiter, transport and schema, newest first', async () => {
    const { client, stub } = setup([shuffled()]);
    const result = await client.getStatement({
      account: 'acc-1',
      fromSeconds: FROM,
      toSeconds: TO,
    });
    expect(result.stale).toBe(false);
    expect(result.ageSeconds).toBe(0);
    expect(result.page.items.map((item) => item.id)).toEqual([
      'nrm-0001',
      'nrm-0002',
      'nrm-0003',
      'nrm-0004',
    ]);
    expect(result.page).toMatchObject({
      rawCount: 4,
      truncated: false,
      nextTo: undefined,
      openEnded: false,
      toSeconds: TO,
      fromSeconds: FROM,
    });
    expect(stub.calls).toHaveLength(1);
    const call = stub.calls[0];
    expect(call?.url).toBe(
      `http://monobank.test/personal/statement/acc-1/${String(FROM)}/${String(TO)}`,
    );
    expect(headersOf(call)['X-Token']).toBe(CANARY);
    expect(call?.init?.redirect).toBe('error');
  });

  it('serves the same request 5 s later from the cache, and fetches again past the TTL', async () => {
    const { client, stub } = setup([shuffled(), shuffled()]);
    const request = { account: 'acc-1', fromSeconds: FROM, toSeconds: TO };
    await client.getStatement(request);
    advance(5);
    const cached = await client.getStatement(request);
    expect(cached).toMatchObject({ stale: false, ageSeconds: 5 });
    expect(stub.calls).toHaveLength(1);

    advance(295);
    const fresh = await client.getStatement(request);
    expect(fresh).toMatchObject({ stale: false, ageSeconds: 0 });
    expect(stub.calls).toHaveLength(2);
  });
});

describe('cache key', () => {
  it('keys an open-ended request with a now sentinel, so the repeat is one request', async () => {
    const { client, stub } = setup([shuffled(), shuffled()]);
    const request = { account: 'acc-1', fromSeconds: 1795600000, toSeconds: undefined };
    const first = await client.getStatement(request);
    expect(first.page).toMatchObject({ openEnded: true, toSeconds: T0_SECONDS });
    expect(stub.calls[0]?.url).toBe(
      `http://monobank.test/personal/statement/acc-1/1795600000/${String(T0_SECONDS)}`,
    );

    advance(120);
    const second = await client.getStatement(request);
    expect(second).toMatchObject({ stale: false, ageSeconds: 120 });
    expect(stub.calls).toHaveLength(1);
  });

  it('keeps an explicit end distinct from an open end and from another account', async () => {
    const { client, stub } = setup([shuffled(), shuffled(), shuffled()]);
    await client.getStatement({ account: 'acc-1', fromSeconds: FROM, toSeconds: TO });
    advance(60);
    await client.getStatement({ account: 'acc-1', fromSeconds: FROM, toSeconds: undefined });
    advance(60);
    await client.getStatement({ account: 'acc-2', fromSeconds: FROM, toSeconds: TO });
    expect(stub.calls).toHaveLength(3);
  });
});
