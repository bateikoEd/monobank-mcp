import { describe, expect, it } from 'vitest';
import {
  IpBlockedError,
  MalformedResponseError,
  RateLimitedError,
  UpstreamError,
} from '../../src/errors.js';
import { ENDPOINTS, MAX_BODY_BYTES } from '../../src/monobank/endpoints.js';
import { getJson, joinUrl, parseRetryAfter, type HttpDeps } from '../../src/monobank/http.js';
import { createFetchStub, jsonResponse, readFixture, textResponse } from '../helpers/fetch-stub.js';

const MARKER = 'HOSTILE-BODY-MARKER';

function depsFor(stubFetch: typeof fetch, timeoutMs = 1000): HttpDeps {
  return {
    fetch: stubFetch,
    baseUrl: 'http://monobank.test',
    timeoutMs,
    userAgent: 'monobank-mcp/test',
  };
}

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected getJson to reject');
}

describe('getJson', () => {
  it('sends one GET with Accept, the User-Agent, redirect error, a signal and no token', async () => {
    const stub = createFetchStub([jsonResponse([{ ok: true }])]);
    const body = await getJson(depsFor(stub.fetch), ENDPOINTS.currency);
    expect(body).toEqual([{ ok: true }]);
    expect(stub.calls).toHaveLength(1);
    const call = stub.calls[0];
    expect(call?.url).toBe('http://monobank.test/bank/currency');
    expect(call?.init?.method).toBe('GET');
    expect(call?.init?.redirect).toBe('error');
    expect(call?.init?.signal).toBeInstanceOf(AbortSignal);
    const headers = new Headers(call?.init?.headers);
    expect(headers.get('accept')).toBe('application/json');
    expect(headers.get('user-agent')).toBe('monobank-mcp/test');
    expect(headers.has('x-token')).toBe(false);
  });

  it('joins a base URL with or without a trailing slash or a path prefix', () => {
    expect(joinUrl('http://h/', '/bank/currency')).toBe('http://h/bank/currency');
    expect(joinUrl('http://h', '/bank/currency')).toBe('http://h/bank/currency');
    expect(joinUrl('http://h/prefix/', '/bank/currency')).toBe('http://h/prefix/bank/currency');
  });

  it.each([500, 502, 503])('maps %i to an UpstreamError of kind server', async (status) => {
    const stub = createFetchStub([textResponse(MARKER, status)]);
    const err = await failureOf(getJson(depsFor(stub.fetch), ENDPOINTS.currency));
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as UpstreamError).kind).toBe('server');
    expect((err as UpstreamError).status).toBe(status);
    expect((err as Error).message).not.toContain(MARKER);
    expect(stub.calls).toHaveLength(1);
  });

  it.each([400, 404])('maps %i to an UpstreamError of kind status', async (status) => {
    const stub = createFetchStub([textResponse(MARKER, status)]);
    const err = await failureOf(getJson(depsFor(stub.fetch), ENDPOINTS.currency));
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as UpstreamError).kind).toBe('status');
    expect((err as UpstreamError).status).toBe(status);
    expect((err as Error).message).not.toContain(MARKER);
    expect(stub.calls).toHaveLength(1);
  });

  it('maps a rejected fetch to an UpstreamError of kind network', async () => {
    const stub = createFetchStub([new TypeError(`fetch failed ${MARKER}`)]);
    const err = await failureOf(getJson(depsFor(stub.fetch), ENDPOINTS.currency));
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as UpstreamError).kind).toBe('network');
    expect((err as Error).message).not.toContain(MARKER);
    expect(stub.calls).toHaveLength(1);
  });

  it('maps a timeout to an UpstreamError of kind network (real timers)', async () => {
    const stub = createFetchStub([
      (init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        }),
    ]);
    const err = await failureOf(getJson(depsFor(stub.fetch, 15), ENDPOINTS.currency));
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as UpstreamError).kind).toBe('network');
    expect(stub.calls).toHaveLength(1);
  });

  it('maps a 200 that is not JSON to a MalformedResponseError', async () => {
    const stub = createFetchStub([textResponse(`<html>${MARKER}</html>`, 200)]);
    const err = await failureOf(getJson(depsFor(stub.fetch), ENDPOINTS.currency));
    expect(err).toBeInstanceOf(MalformedResponseError);
    expect((err as Error).message).not.toContain(MARKER);
    expect(stub.calls).toHaveLength(1);
  });
});

describe('429', () => {
  it.each([
    ['42', 42],
    ['  42  ', 42],
    [null, 300],
    ['Wed, 21 Oct 2026 07:28:00 GMT', 300],
    ['-5', 300],
    ['abc', 300],
    ['', 300],
    ['9999999', 300],
    ['0', 1],
    ['86400', 3600],
  ])('parseRetryAfter(%j) is %i', (header, expected) => {
    expect(parseRetryAfter(header, 300)).toBe(expected);
  });

  it.each([
    ['42', 42],
    ['  42  ', 42],
    ['Wed, 21 Oct 2026 07:28:00 GMT', 300],
    ['-5', 300],
    ['abc', 300],
    ['9999999', 300],
    ['0', 1],
    ['86400', 3600],
  ])('getJson with Retry-After %j gives retryAfterSeconds %i', async (header, expected) => {
    const stub = createFetchStub([textResponse(MARKER, 429, { 'retry-after': header })]);
    const err = await failureOf(getJson(depsFor(stub.fetch), ENDPOINTS.currency));
    expect(err).toBeInstanceOf(RateLimitedError);
    expect((err as RateLimitedError).retryAfterSeconds).toBe(expected);
    expect((err as Error).message).not.toContain(MARKER);
    expect((err as Error).message).not.toContain(header);
    expect(stub.calls).toHaveLength(1);
  });

  it('uses the endpoint interval when Retry-After is absent', async () => {
    const stub = createFetchStub([textResponse(MARKER, 429)]);
    const err = await failureOf(getJson(depsFor(stub.fetch), ENDPOINTS.currency));
    expect((err as RateLimitedError).retryAfterSeconds).toBe(300);
    expect(stub.calls).toHaveLength(1);
  });
});

describe('403', () => {
  it.each(['forbidden.html', 'forbidden-plain.txt'])(
    'maps the %s body to an IpBlockedError before any parsing',
    async (fixture) => {
      const stub = createFetchStub([textResponse(readFixture(fixture), 403)]);
      const err = await failureOf(getJson(depsFor(stub.fetch), ENDPOINTS.currency));
      expect(err).toBeInstanceOf(IpBlockedError);
      expect((err as IpBlockedError).retryAfterSeconds).toBe(86_400);
      expect(stub.calls).toHaveLength(1);
    },
  );
});

describe('body cap', () => {
  it('maps a 200 body over the cap to a MalformedResponseError, even when it is valid JSON', async () => {
    const stub = createFetchStub([textResponse(`[]${' '.repeat(MAX_BODY_BYTES - 1)}`, 200)]);
    const err = await failureOf(getJson(depsFor(stub.fetch), ENDPOINTS.currency));
    expect(err).toBeInstanceOf(MalformedResponseError);
    expect(stub.calls).toHaveLength(1);
  });

  it('stops reading and cancels a body stream that never ends', async () => {
    let cancelled = false;
    const chunk = new Uint8Array(64 * 1024);
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const stub = createFetchStub([new Response(body, { status: 200 })]);
    const err = await failureOf(getJson(depsFor(stub.fetch), ENDPOINTS.currency));
    expect(err).toBeInstanceOf(MalformedResponseError);
    expect(cancelled).toBe(true);
  });

  it('accepts a 200 body of exactly the cap', async () => {
    const padding = ' '.repeat(MAX_BODY_BYTES - 2);
    const stub = createFetchStub([textResponse(`[]${padding}`, 200)]);
    await expect(getJson(depsFor(stub.fetch), ENDPOINTS.currency)).resolves.toEqual([]);
  });

  it('keeps the 429 mapping when the body is oversized', async () => {
    const stub = createFetchStub([
      textResponse('a'.repeat(MAX_BODY_BYTES + 1), 429, { 'retry-after': '7' }),
    ]);
    const err = await failureOf(getJson(depsFor(stub.fetch), ENDPOINTS.currency));
    expect(err).toBeInstanceOf(RateLimitedError);
    expect((err as RateLimitedError).retryAfterSeconds).toBe(7);
  });

  it('keeps the 403 and 500 mappings when the body is oversized', async () => {
    const big = 'a'.repeat(MAX_BODY_BYTES + 1);
    const blocked = createFetchStub([textResponse(big, 403)]);
    expect(await failureOf(getJson(depsFor(blocked.fetch), ENDPOINTS.currency))).toBeInstanceOf(
      IpBlockedError,
    );
    const broken = createFetchStub([textResponse(big, 500)]);
    expect(await failureOf(getJson(depsFor(broken.fetch), ENDPOINTS.currency))).toBeInstanceOf(
      UpstreamError,
    );
  });
});

describe('no-network guard', () => {
  it('makes the global fetch reject under vitest (TEST-01)', async () => {
    await expect(fetch('https://api.monobank.ua/bank/currency')).rejects.toThrow(
      'Network access is disabled in tests',
    );
  });
});
