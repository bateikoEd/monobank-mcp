import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RateLimitedError, UpstreamError } from '../../src/errors.js';
import { MonobankClient } from '../../src/monobank/client.js';
import {
  createFetchStub,
  jsonResponse,
  readFixture,
  textResponse,
  type FetchStub,
  type StubReply,
} from '../helpers/fetch-stub.js';

// D-18, D-20: fake timers drive the injected clock. The HTTP timeout is an AbortSignal.timeout that
// fake timers do not control, so nothing here depends on it.
const T0 = Date.UTC(2026, 11, 2, 12, 0, 0);
// Made up, never a real token (T-03-03).
const CANARY = `canary-${randomUUID()}`;

function advance(seconds: number): void {
  vi.setSystemTime(Date.now() + seconds * 1000);
}

function ok(): Response {
  return jsonResponse(JSON.parse(readFixture('ok-multi-currency.json', 'client-info')) as unknown);
}

function unavailable(): Response {
  return textResponse('upstream down', 503);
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

describe('limiter', () => {
  it('serves 59.999 s from the cache without a fetch and fetches again at 60 s', async () => {
    const { client, stub } = setup([ok(), ok()]);
    await client.getClientInfo();
    vi.setSystemTime(T0 + 59_999);
    const cached = await client.getClientInfo();
    expect(cached.stale).toBe(false);
    expect(stub.calls).toHaveLength(1);
    vi.setSystemTime(T0 + 60_000);
    const fresh = await client.getClientInfo();
    expect(fresh).toMatchObject({ stale: false, ageSeconds: 0 });
    expect(stub.calls).toHaveLength(2);
  });

  it('stamps every attempt: a 503 blocks the next call for 60 s with nothing sent', async () => {
    const { client, stub } = setup([unavailable(), ok()]);
    await expect(client.getClientInfo()).rejects.toBeInstanceOf(UpstreamError);
    expect(stub.calls).toHaveLength(1);

    advance(1);
    const err: unknown = await client.getClientInfo().then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(RateLimitedError);
    expect(err).toMatchObject({ origin: 'local', retryAfterSeconds: 59 });
    expect(stub.calls).toHaveLength(1);

    advance(59);
    await expect(client.getClientInfo()).resolves.toMatchObject({ stale: false });
    expect(stub.calls).toHaveLength(2);
  });

  it('shares one request between concurrent calls', async () => {
    const { client, stub } = setup([ok()]);
    const [a, b] = await Promise.all([client.getClientInfo(), client.getClientInfo()]);
    expect(a.stale).toBe(false);
    expect(b.stale).toBe(false);
    expect(stub.calls).toHaveLength(1);
  });
});

describe('headers', () => {
  it('sends the configured token and redirect error on client info, and no token on rates', async () => {
    const { client, stub } = setup([ok(), jsonResponse(JSON.parse(readFixture('rates-ok.json')))]);
    await client.getClientInfo();
    const call = stub.calls[0];
    expect(call?.url).toBe('http://monobank.test/personal/client-info');
    expect(headersOf(call)['X-Token']).toBe(CANARY);
    expect(call?.init?.redirect).toBe('error');

    await client.getRates();
    const rates = stub.calls[1];
    expect(rates?.url).toBe('http://monobank.test/bank/currency');
    expect(Object.keys(headersOf(rates)).map((k) => k.toLowerCase())).not.toContain('x-token');
  });
});
