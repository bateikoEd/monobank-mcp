import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatClientInfoText } from '../../src/domain/client-info.js';
import {
  AuthError,
  IpBlockedError,
  MalformedResponseError,
  RateLimitedError,
  UpstreamError,
  toToolError,
} from '../../src/errors.js';
import { DOCUMENTED_LIMITS } from '../../src/limits.js';
import { MonobankClient } from '../../src/monobank/client.js';
import { ENDPOINTS } from '../../src/monobank/endpoints.js';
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

function forbiddenJson(): Response {
  return textResponse(readFixture('forbidden-json.json', 'client-info'), 403);
}

function forbiddenHtml(): Response {
  return textResponse(readFixture('forbidden.html'), 403);
}

function tooMany(retryAfter?: string): Response {
  return textResponse(
    readFixture('error-429.json', 'client-info'),
    429,
    retryAfter === undefined ? {} : { 'retry-after': retryAfter },
  );
}

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected the call to reject');
}

describe('auth', () => {
  it.each([
    ['a 403 with a JSON body', forbiddenJson],
    ['a 401', () => textResponse('nope', 401)],
  ])('treats %s as a sticky rejected token for 60 s', async (_name, reply) => {
    const { client, stub, warn } = setup([reply(), ok()]);
    await expect(client.getClientInfo()).rejects.toBeInstanceOf(AuthError);
    expect(stub.calls).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);

    advance(1);
    await expect(client.getClientInfo()).rejects.toBeInstanceOf(AuthError);
    expect(stub.calls).toHaveLength(1);

    advance(59);
    await expect(client.getClientInfo()).resolves.toMatchObject({ stale: false });
    expect(stub.calls).toHaveLength(2);
  });
});

describe('ip block', () => {
  it('pauses client info and rates together for 24 h, counting down', async () => {
    const { client, stub } = setup([forbiddenHtml(), ok()]);
    const first = await failureOf(client.getClientInfo());
    expect(first).toBeInstanceOf(IpBlockedError);
    expect((first as IpBlockedError).retryAfterSeconds).toBe(86_400);
    expect(stub.calls).toHaveLength(1);

    await expect(client.getRates()).rejects.toBeInstanceOf(IpBlockedError);
    expect(stub.calls).toHaveLength(1);

    advance(3600);
    const later = await failureOf(client.getClientInfo());
    expect(later).toBeInstanceOf(IpBlockedError);
    expect((later as IpBlockedError).retryAfterSeconds).toBe(82_800);
    expect(stub.calls).toHaveLength(1);
  });

  it('is also set by a rates IP block', async () => {
    const { client, stub } = setup([forbiddenHtml(), ok()]);
    await expect(client.getRates()).rejects.toBeInstanceOf(IpBlockedError);
    await expect(client.getClientInfo()).rejects.toBeInstanceOf(IpBlockedError);
    expect(stub.calls).toHaveLength(1);
  });
});

describe('429', () => {
  it('returns the upstream seconds, then fails fast locally with no request', async () => {
    const { client, stub } = setup([tooMany('42'), ok()]);
    const first = await failureOf(client.getClientInfo());
    expect(first).toBeInstanceOf(RateLimitedError);
    expect(first).toMatchObject({ origin: 'upstream', retryAfterSeconds: 42 });

    advance(1);
    const second = await failureOf(client.getClientInfo());
    expect(second).toBeInstanceOf(RateLimitedError);
    expect(second).toMatchObject({ origin: 'local' });
    expect(stub.calls).toHaveLength(1);
  });

  it('extends the local window to a long Retry-After and fetches again after it', async () => {
    const { client, stub } = setup([tooMany('600'), ok()]);
    await expect(client.getClientInfo()).rejects.toMatchObject({ retryAfterSeconds: 600 });

    advance(100);
    const mid = await failureOf(client.getClientInfo());
    expect(mid).toMatchObject({ origin: 'local', retryAfterSeconds: 500 });
    expect(stub.calls).toHaveLength(1);

    advance(500);
    await expect(client.getClientInfo()).resolves.toMatchObject({ stale: false });
    expect(stub.calls).toHaveLength(2);
  });
});

describe('stale', () => {
  it('serves a labelled stale value for a 503, then for the local window, without a fetch', async () => {
    const { client, stub, info } = setup([ok(), unavailable()]);
    await client.getClientInfo();
    advance(60);
    expect(await client.getClientInfo()).toMatchObject({
      stale: true,
      reason: 'unavailable',
      ageSeconds: 60,
      retryAfterSeconds: undefined,
    });
    expect(stub.calls).toHaveLength(2);
    expect(info).toHaveBeenCalledWith('serving stale client info (reason unavailable, age 60 s)');

    advance(1);
    expect(await client.getClientInfo()).toMatchObject({
      stale: true,
      reason: 'limited-locally',
      ageSeconds: 61,
      retryAfterSeconds: 59,
    });
    expect(stub.calls).toHaveLength(2);
  });

  it('labels a 429, an IP block and a network failure', async () => {
    const cases: [StubReply, object][] = [
      [tooMany('30'), { reason: 'rate-limited', retryAfterSeconds: 30 }],
      [forbiddenHtml(), { reason: 'ip-blocked', retryAfterSeconds: 86_400 }],
      [new TypeError('fetch failed'), { reason: 'unavailable', retryAfterSeconds: undefined }],
    ];
    for (const [reply, expected] of cases) {
      const { client } = setup([ok(), reply]);
      await client.getClientInfo();
      advance(60);
      expect(await client.getClientInfo()).toMatchObject({ stale: true, ...expected });
      vi.setSystemTime(T0);
    }
  });

  it('never serves stale data for a malformed response or a rejected token', async () => {
    const { client, stub } = setup([ok(), textResponse('<html>not json</html>', 200)]);
    await client.getClientInfo();
    advance(60);
    await expect(client.getClientInfo()).rejects.toBeInstanceOf(MalformedResponseError);
    expect(stub.calls).toHaveLength(2);

    const rejected = setup([ok(), forbiddenJson()]);
    vi.setSystemTime(T0);
    await rejected.client.getClientInfo();
    advance(60);
    await expect(rejected.client.getClientInfo()).rejects.toBeInstanceOf(AuthError);
  });

  it('stops serving stale data at 900 seconds', async () => {
    const young = setup([ok(), unavailable()]);
    await young.client.getClientInfo();
    advance(899);
    expect(await young.client.getClientInfo()).toMatchObject({ stale: true, ageSeconds: 899 });

    vi.setSystemTime(T0);
    const old = setup([ok(), unavailable()]);
    await old.client.getClientInfo();
    advance(900);
    await expect(old.client.getClientInfo()).rejects.toBeInstanceOf(UpstreamError);
  });

  it('never writes a stale value back to the cache', async () => {
    const { client, stub } = setup([ok(), unavailable(), ok()]);
    await client.getClientInfo();
    advance(60);
    expect((await client.getClientInfo()).stale).toBe(true);
    advance(60);
    expect(await client.getClientInfo()).toMatchObject({ stale: false, ageSeconds: 0 });
    expect(stub.calls).toHaveLength(3);
  });

  it('renders a stale result with the STALE prefix', async () => {
    const { client } = setup([ok(), unavailable()]);
    await client.getClientInfo();
    advance(60);
    const result = await client.getClientInfo();
    const text = formatClientInfoText(result, { refreshRequested: false, minIntervalSeconds: 60 });
    expect(text.startsWith('STALE:')).toBe(true);
    expect(text).toContain('fetched 60 s ago');
  });
});

describe('limits', () => {
  it('keeps the cache TTL equal to the limiter interval and the documented limit', () => {
    expect(ENDPOINTS.clientInfo.ttlSeconds).toBe(ENDPOINTS.clientInfo.minIntervalSeconds);
    expect(ENDPOINTS.clientInfo.minIntervalSeconds).toBe(DOCUMENTED_LIMITS.clientInfo.perSeconds);
    expect(ENDPOINTS.clientInfo.staleMaxSeconds).toBe(900);
  });
});

describe('token safety', () => {
  it('keeps the token out of JSON.stringify and util.inspect of the client', () => {
    const { client } = setup([]);
    expect(JSON.stringify(client)).not.toContain(CANARY);
    expect(inspect(client, { depth: 5 })).not.toContain(CANARY);
  });

  it('never puts the canary or a body marker in an error text or a log line', async () => {
    const marker = 'BODY-MARKER-ECHO';
    const echo = (status: number): Response =>
      textResponse(JSON.stringify({ errorDescription: `${CANARY} ${marker}` }), status);
    for (const reply of [echo(403), echo(503), echo(429), echo(401), echo(200)]) {
      const { client, info, warn } = setup([reply]);
      const err = await failureOf(client.getClientInfo());
      const text = toToolError(err);
      expect(text).not.toContain(CANARY);
      expect(text).not.toContain(marker);
      const logged = JSON.stringify([...info.mock.calls, ...warn.mock.calls]);
      expect(logged).not.toContain(CANARY);
      expect(logged).not.toContain(marker);
      for (const call of warn.mock.calls) {
        expect(String(call[0])).toMatch(/^[\w .,;:()-]+$/);
      }
    }
  });
});
