import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PAIRS, formatRatesText, selectRates } from '../../src/domain/rates.js';
import {
  IpBlockedError,
  MalformedResponseError,
  RateLimitedError,
  UpstreamError,
} from '../../src/errors.js';
import { DOCUMENTED_LIMITS } from '../../src/limits.js';
import { MonobankClient, type StaleRates } from '../../src/monobank/client.js';
import { ENDPOINTS } from '../../src/monobank/endpoints.js';
import {
  createFetchStub,
  jsonResponse,
  readFixture,
  textResponse,
  type FetchStub,
  type StubReply,
} from '../helpers/fetch-stub.js';

// D-18: fake timers drive the injected clock. Nothing here depends on the HTTP timeout, which is
// an AbortSignal.timeout that fake timers do not control (research Pitfall 3).
const T0 = Date.UTC(2026, 11, 2, 12, 0, 0);

function advance(seconds: number): void {
  vi.setSystemTime(Date.now() + seconds * 1000);
}

function ok(): Response {
  return jsonResponse(JSON.parse(readFixture('rates-ok.json')) as unknown);
}

function forbidden(): Response {
  return textResponse(readFixture('forbidden.html'), 403);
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
  });
  return { client, stub, info, warn };
}

function expectStale(result: Awaited<ReturnType<MonobankClient['getRates']>>): StaleRates {
  if (!result.stale) throw new Error('expected a stale result');
  return result;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('cache', () => {
  it('returns ageSeconds 0 first and the cached value with its age later, without a fetch', async () => {
    const { client, stub } = setup([ok()]);
    const first = await client.getRates();
    expect(first).toMatchObject({ stale: false, ageSeconds: 0 });
    const selection = selectRates(first.rates, DEFAULT_PAIRS);
    expect(formatRatesText(first, selection)).toContain('fetched now');

    advance(120);
    const second = await client.getRates();
    expect(second).toMatchObject({ stale: false, ageSeconds: 120 });
    expect(formatRatesText(second, selectRates(second.rates, DEFAULT_PAIRS))).toContain(
      'cached, age 120 s',
    );
    expect(stub.calls).toHaveLength(1);
  });

  it('fetches again once 300 seconds have passed', async () => {
    const { client, stub } = setup([ok(), ok()]);
    await client.getRates();
    advance(299);
    await client.getRates();
    expect(stub.calls).toHaveLength(1);
    advance(1);
    const third = await client.getRates();
    expect(third).toMatchObject({ stale: false, ageSeconds: 0 });
    expect(stub.calls).toHaveLength(2);
  });

  it('shares one request between concurrent calls', async () => {
    const { client, stub } = setup([ok()]);
    const [a, b] = await Promise.all([client.getRates(), client.getRates()]);
    expect(a.stale).toBe(false);
    expect(b.stale).toBe(false);
    expect(stub.calls).toHaveLength(1);
  });
});

describe('403', () => {
  it('without a cached value fails fast during the cooldown and fetches again after 24 h', async () => {
    const { client, stub } = setup([forbidden(), ok()]);
    await expect(client.getRates()).rejects.toMatchObject({
      name: 'IpBlockedError',
      retryAfterSeconds: 86_400,
    });
    expect(stub.calls).toHaveLength(1);

    advance(3600);
    const error: unknown = await client.getRates().catch((err: unknown) => err);
    expect(error).toBeInstanceOf(IpBlockedError);
    expect((error as IpBlockedError).retryAfterSeconds).toBe(82_800);
    expect(stub.calls).toHaveLength(1);

    advance(86_400 - 3600);
    const result = await client.getRates();
    expect(result).toMatchObject({ stale: false, ageSeconds: 0 });
    expect(stub.calls).toHaveLength(2);
  });

  it('with a cached value serves a labelled stale result, then fails fast after the 1 h cap', async () => {
    const { client, stub } = setup([ok(), forbidden()]);
    await client.getRates();

    advance(301);
    const first = expectStale(await client.getRates());
    expect(first).toMatchObject({
      reason: 'ip-blocked',
      retryAfterSeconds: 86_400,
      ageSeconds: 301,
    });
    expect(stub.calls).toHaveLength(2);

    advance(10);
    const second = expectStale(await client.getRates());
    expect(second).toMatchObject({
      reason: 'ip-blocked',
      retryAfterSeconds: 86_390,
      ageSeconds: 311,
    });
    expect(stub.calls).toHaveLength(2);

    advance(3600 - 311);
    await expect(client.getRates()).rejects.toBeInstanceOf(IpBlockedError);
    expect(stub.calls).toHaveLength(2);
  });

  it('logs one warn line without the body', async () => {
    const { client, warn } = setup([forbidden()]);
    await client.getRates().catch(() => undefined);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('<html');
  });
});

describe('429', () => {
  it('without Retry-After and no cache uses the 300 s interval and makes no fetch while cooling down', async () => {
    const { client, stub } = setup([textResponse('', 429), ok()]);
    await expect(client.getRates()).rejects.toMatchObject({
      name: 'RateLimitedError',
      retryAfterSeconds: 300,
    });
    expect(stub.calls).toHaveLength(1);

    advance(100);
    const error: unknown = await client.getRates().catch((err: unknown) => err);
    expect(error).toBeInstanceOf(RateLimitedError);
    expect((error as RateLimitedError).retryAfterSeconds).toBe(200);
    expect(stub.calls).toHaveLength(1);

    advance(200);
    const result = await client.getRates();
    expect(result).toMatchObject({ stale: false, ageSeconds: 0 });
    expect(stub.calls).toHaveLength(2);
  });

  it('honours Retry-After 42 for the local cooldown', async () => {
    const { client, stub } = setup([textResponse('', 429, { 'retry-after': '42' }), ok()]);
    await expect(client.getRates()).rejects.toMatchObject({ retryAfterSeconds: 42 });
    advance(41);
    await expect(client.getRates()).rejects.toMatchObject({ retryAfterSeconds: 1 });
    expect(stub.calls).toHaveLength(1);
    advance(1);
    await client.getRates();
    expect(stub.calls).toHaveLength(2);
  });

  it('with a cached value serves a labelled stale result with the remaining seconds', async () => {
    const { client, stub } = setup([ok(), textResponse('', 429)]);
    await client.getRates();

    advance(301);
    const first = expectStale(await client.getRates());
    expect(first).toMatchObject({
      reason: 'rate-limited',
      retryAfterSeconds: 300,
      ageSeconds: 301,
    });

    advance(100);
    const second = expectStale(await client.getRates());
    expect(second).toMatchObject({
      reason: 'rate-limited',
      retryAfterSeconds: 200,
      ageSeconds: 401,
    });
    expect(stub.calls).toHaveLength(2);
  });
});

describe('stale', () => {
  it('serves a labelled stale result after a 503 once the cache expired', async () => {
    const { client } = setup([ok(), textResponse('', 503)]);
    await client.getRates();
    advance(400);
    const result = expectStale(await client.getRates());
    expect(result).toMatchObject({
      reason: 'unavailable',
      retryAfterSeconds: undefined,
      ageSeconds: 400,
    });
    const text = formatRatesText(result, selectRates(result.rates, DEFAULT_PAIRS));
    expect(text.startsWith('STALE:')).toBe(true);
  });

  it('serves a labelled stale result after a network failure', async () => {
    const { client } = setup([ok(), new Error('socket hang up')]);
    await client.getRates();
    advance(400);
    expect(expectStale(await client.getRates())).toMatchObject({ reason: 'unavailable' });
  });

  it('never serves stale data for a malformed response', async () => {
    const { client } = setup([ok(), textResponse('<html>', 200)]);
    await client.getRates();
    advance(400);
    await expect(client.getRates()).rejects.toBeInstanceOf(MalformedResponseError);
  });

  it('gives the static error when the last good value is older than 1 h', async () => {
    const { client } = setup([ok(), textResponse('', 503)]);
    await client.getRates();
    advance(3600);
    await expect(client.getRates()).rejects.toBeInstanceOf(UpstreamError);
  });

  it('rejects with UpstreamError on a 503 without a cached value, and does not cache the failure', async () => {
    const { client, stub } = setup([textResponse('', 503), ok()]);
    await expect(client.getRates()).rejects.toBeInstanceOf(UpstreamError);
    const result = await client.getRates();
    expect(result).toMatchObject({ stale: false, ageSeconds: 0 });
    expect(stub.calls).toHaveLength(2);
  });

  it('does not write a stale value back as fresh', async () => {
    const { client, stub } = setup([ok(), textResponse('', 503), ok()]);
    await client.getRates();
    advance(400);
    expect(expectStale(await client.getRates()).stale).toBe(true);
    const recovered = await client.getRates();
    expect(recovered).toMatchObject({ stale: false, ageSeconds: 0 });
    expect(stub.calls).toHaveLength(3);
  });

  it('logs the stale serve with numbers and a reason name only', async () => {
    const { client, info } = setup([ok(), textResponse('SECRET-BODY', 503)]);
    await client.getRates();
    advance(400);
    await client.getRates();
    const lines = JSON.stringify(info.mock.calls);
    expect(lines).toContain('stale');
    expect(lines).not.toContain('SECRET-BODY');
  });
});

describe('limits', () => {
  it('keeps the rates cache TTL equal to the documented refresh cadence', () => {
    expect(ENDPOINTS.currency.ttlSeconds).toBe(DOCUMENTED_LIMITS.currencyRates.refreshSeconds);
  });
});
