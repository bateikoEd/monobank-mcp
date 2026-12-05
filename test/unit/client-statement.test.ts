import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AuthError,
  IpBlockedError,
  MalformedResponseError,
  RateLimitedError,
  STATEMENT_REJECTED_TEXT,
  StatementRejectedError,
  UpstreamError,
  toToolError,
} from '../../src/errors.js';
import { MonobankClient } from '../../src/monobank/client.js';
import { RateLimiter } from '../../src/monobank/rate-limiter.js';
import type { StatementRequest } from '../../src/monobank/statement-schema.js';
import {
  createFetchStub,
  jsonResponse,
  readFixture,
  textResponse,
  type FetchStub,
  type StubReply,
} from '../helpers/fetch-stub.js';
import { buildItem, buildItems } from '../helpers/statement-factory.js';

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

function clientInfoOk(): Response {
  return jsonResponse(JSON.parse(readFixture('ok-multi-currency.json', 'client-info')) as unknown);
}

function pageOf(items: unknown[]): Response {
  return jsonResponse(items);
}

const NEWEST = 1794700000;
const STEP = 60;
// Time of the 500th (oldest) item of a full page built from NEWEST with STEP.
const OLDEST_OF_500 = NEWEST - 499 * STEP;

describe('truncation and cursor', () => {
  const request = { account: 'acc-1', fromSeconds: FROM, toSeconds: TO };

  it('flags exactly 500 items as truncated with nextTo at the oldest time', async () => {
    const { client } = setup([pageOf(buildItems({ count: 500, newest: NEWEST, step: STEP }))]);
    const { page } = await client.getStatement(request);
    expect(page.items).toHaveLength(500);
    expect(page.truncated).toBe(true);
    expect(page.nextTo).toBe(OLDEST_OF_500);
    expect(page.items[0]?.time).toBe(NEWEST);
    expect(page.items.at(-1)?.time).toBe(OLDEST_OF_500);
  });

  it('is complete under 500 items', async () => {
    const { client } = setup([pageOf(buildItems({ count: 499, newest: NEWEST, step: STEP }))]);
    const { page } = await client.getStatement(request);
    expect(page).toMatchObject({ truncated: false, nextTo: undefined });
    expect(page.items).toHaveLength(499);
  });

  it('flags 501 items served in shuffled order as truncated and sorts them newest first', async () => {
    const items = buildItems({ count: 501, newest: NEWEST, step: STEP });
    const reordered = [...items.slice(250), ...items.slice(0, 250)].reverse();
    const { client } = setup([pageOf(reordered)]);
    const { page } = await client.getStatement(request);
    expect(page.truncated).toBe(true);
    expect(page.nextTo).toBe(NEWEST - 500 * STEP);
    const times = page.items.map((item) => item.time);
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(page.items).toHaveLength(501);
  });

  it('is complete when 500 items reach back to the range start', async () => {
    const { client } = setup([pageOf(buildItems({ count: 500, newest: NEWEST, step: STEP }))]);
    const { page } = await client.getStatement({ ...request, fromSeconds: OLDEST_OF_500 });
    expect(page).toMatchObject({ truncated: false, nextTo: undefined });
  });

  it('is complete when 500 items reach back before the range start', async () => {
    const { client } = setup([pageOf(buildItems({ count: 500, newest: NEWEST, step: STEP }))]);
    const { page } = await client.getStatement({ ...request, fromSeconds: OLDEST_OF_500 + 1 });
    expect(page.truncated).toBe(false);
  });

  it('steps the cursor back one second when every item sits on the requested end second', async () => {
    const { client } = setup([pageOf(buildItems({ count: 500, newest: NEWEST, step: 0 }))]);
    const { page } = await client.getStatement({ ...request, toSeconds: NEWEST });
    expect(page.truncated).toBe(true);
    expect(page.nextTo).toBe(NEWEST - 1);
  });

  it('decides truncation on the raw count when malformed entries are dropped', async () => {
    const items = buildItems({ count: 500, newest: NEWEST, step: STEP });
    items[10] = { id: 'bad id with spaces', time: 'x' };
    items[20] = { nothing: true };
    const { client, warn } = setup([pageOf(items)]);
    const { page } = await client.getStatement(request);
    expect(page.items).toHaveLength(498);
    expect(page.dropped).toBe(2);
    expect(page.rawCount).toBe(500);
    expect(page.truncated).toBe(true);
    expect(warn).toHaveBeenCalledWith('dropped 2 malformed entries from the statement');
  });

  it('logs only counts and a yes or no word for the fetch', async () => {
    const { client, info } = setup([
      pageOf(buildItems({ count: 500, newest: NEWEST, step: STEP })),
    ]);
    await client.getStatement(request);
    expect(info).toHaveBeenCalledWith('fetched statement (500 items, truncated yes)');
  });
});

describe('boundary de-duplication', () => {
  const first = { account: 'acc-1', fromSeconds: FROM, toSeconds: TO };

  async function fullFirstPage(h: Harness): Promise<number> {
    const { page } = await h.client.getStatement(first);
    return page.nextTo ?? -1;
  }

  it('drops a repeated boundary id on the next page and keeps a new same-second item', async () => {
    const page1 = buildItems({ count: 500, newest: NEWEST, step: STEP });
    const boundaryId = (page1[499] as { id: string }).id;
    const second = [
      buildItem({ id: boundaryId, time: OLDEST_OF_500 }),
      buildItem({ id: 'new-same-second', time: OLDEST_OF_500 }),
      ...buildItems({ count: 28, newest: OLDEST_OF_500 - STEP, step: STEP, prefix: 'older-' }),
    ];
    const h = setup([pageOf(page1), pageOf(second)]);
    const nextTo = await fullFirstPage(h);
    expect(nextTo).toBe(OLDEST_OF_500);

    advance(60);
    const next = await h.client.getStatement({ ...first, toSeconds: nextTo });
    expect(h.stub.calls[1]?.url.endsWith(`/${String(nextTo)}`)).toBe(true);
    expect(next.page.duplicatesDropped).toBe(1);
    expect(next.page.unmatchedBoundaryCount).toBe(0);
    expect(next.page.items.map((item) => item.id)).toContain('new-same-second');
    expect(next.page.items).toHaveLength(29);
    const firstIds = new Set(page1.map((item) => (item as { id: string }).id));
    for (const item of next.page.items) expect(firstIds.has(item.id)).toBe(false);
  });

  it('never drops an item at another second, even with a remembered id', async () => {
    const page1 = buildItems({ count: 500, newest: NEWEST, step: STEP });
    const boundaryId = (page1[499] as { id: string }).id;
    const h = setup([
      pageOf(page1),
      pageOf([buildItem({ id: boundaryId, time: OLDEST_OF_500 - 1 })]),
    ]);
    const nextTo = await fullFirstPage(h);
    advance(60);
    const next = await h.client.getStatement({ ...first, toSeconds: nextTo });
    expect(next.page.duplicatesDropped).toBe(0);
    expect(next.page.items).toHaveLength(1);
  });

  it('counts items at the end second as possibly repeated when no memo matches', async () => {
    const to = 1794600000;
    const items = [
      buildItem({ id: 'a-1', time: to }),
      buildItem({ id: 'a-2', time: to }),
      buildItem({ id: 'a-3', time: to }),
      buildItem({ id: 'a-4', time: to - 5 }),
    ];
    const { client } = setup([pageOf(items)]);
    const { page } = await client.getStatement({ ...first, toSeconds: to });
    expect(page.unmatchedBoundaryCount).toBe(3);
    expect(page.duplicatesDropped).toBe(0);
    expect(page.items).toHaveLength(4);
  });

  it('reports no unmatched boundary for an open-ended request', async () => {
    const items = [
      buildItem({ id: 'o-1', time: T0_SECONDS }),
      buildItem({ id: 'o-2', time: T0_SECONDS - 1 }),
    ];
    const { client } = setup([pageOf(items)]);
    const { page } = await client.getStatement({ ...first, toSeconds: undefined });
    expect(page.unmatchedBoundaryCount).toBe(0);
  });

  // Each different request needs its own 60 s window, so the 21 loads span 20 minutes.
  async function loadTwentyOne(h: Harness): Promise<void> {
    for (let index = 0; index < 21; index += 1) {
      await h.client.getStatement({
        account: `acc-${String(index)}`,
        fromSeconds: FROM,
        toSeconds: TO,
      });
      advance(60);
    }
  }

  function twentyOneFullPages(): Response[] {
    const replies: Response[] = [];
    for (let index = 0; index < 21; index += 1) {
      replies.push(
        pageOf(
          buildItems({ count: 500, newest: NEWEST, step: STEP, prefix: `p${String(index)}-` }),
        ),
      );
    }
    return replies;
  }

  it('evicts the oldest memo after 21 truncated pages and keeps the next one', async () => {
    const h = setup([
      ...twentyOneFullPages(),
      pageOf([buildItem({ id: 'p0-0499', time: OLDEST_OF_500 })]),
      pageOf([buildItem({ id: 'p1-0499', time: OLDEST_OF_500 })]),
    ]);
    await loadTwentyOne(h);
    // The loads took 20 minutes, which would age every early memo out by itself. Rewinding the
    // clock (the limiter frees a bucket whose clock moved backwards) isolates the size bound:
    // both memos are young again, so only eviction can explain a missing one.
    vi.setSystemTime(T0 + 61_000);
    const evicted = await h.client.getStatement({
      account: 'acc-0',
      fromSeconds: FROM,
      toSeconds: OLDEST_OF_500,
    });
    expect(evicted.page.duplicatesDropped).toBe(0);
    expect(evicted.page.unmatchedBoundaryCount).toBe(1);

    advance(60);
    const kept = await h.client.getStatement({
      account: 'acc-1',
      fromSeconds: FROM,
      toSeconds: OLDEST_OF_500,
    });
    expect(kept.page.duplicatesDropped).toBe(1);
    expect(kept.page.unmatchedBoundaryCount).toBe(0);
  });

  it('ignores a memo older than 900 s', async () => {
    const page1 = buildItems({ count: 500, newest: NEWEST, step: STEP });
    const boundaryId = (page1[499] as { id: string }).id;
    const h = setup([pageOf(page1), pageOf([buildItem({ id: boundaryId, time: OLDEST_OF_500 })])]);
    const nextTo = await fullFirstPage(h);
    advance(900);
    const next = await h.client.getStatement({ ...first, toSeconds: nextTo });
    expect(next.page.duplicatesDropped).toBe(0);
    expect(next.page.unmatchedBoundaryCount).toBe(1);
  });
});

describe('memos', () => {
  it('knows nothing before client info has been loaded, and never fetches', () => {
    const { client, stub } = setup([]);
    expect(client.accountCurrency('acc-uah-black-0001')).toBeUndefined();
    expect(client.cachedAccountIds()).toBeUndefined();
    expect(stub.calls).toHaveLength(0);
  });

  it('remembers every account and jar currency after a successful client-info load', async () => {
    const { client, stub } = setup([clientInfoOk()]);
    await client.getClientInfo();
    expect(client.accountCurrency('acc-uah-black-0001')).toBe(980);
    expect(client.accountCurrency('acc-usd-black-0003')).toBe(840);
    expect(client.accountCurrency('acc-eur-fop-0004')).toBe(978);
    expect(client.accountCurrency('jar-uah-0001')).toBe(980);
    expect(client.accountCurrency('jar-usd-0002')).toBe(840);
    expect(client.accountCurrency('unknown')).toBeUndefined();
    expect(client.cachedAccountIds()).toEqual(
      new Set([
        'acc-uah-black-0001',
        'acc-uah-white-0002',
        'acc-usd-black-0003',
        'acc-eur-fop-0004',
        'jar-uah-0001',
        'jar-usd-0002',
      ]),
    );
    expect(stub.calls).toHaveLength(1);
  });

  it('stops listing ids at 900 s while the currency memo keeps answering', async () => {
    const { client, stub } = setup([clientInfoOk()]);
    await client.getClientInfo();
    advance(899);
    expect(client.cachedAccountIds()?.has('jar-uah-0001')).toBe(true);
    advance(1);
    expect(client.cachedAccountIds()).toBeUndefined();
    expect(client.accountCurrency('acc-usd-black-0003')).toBe(840);
    expect(stub.calls).toHaveLength(1);
  });
});

function unavailable(): Response {
  return textResponse('upstream down', 503);
}

function tooMany(retryAfter: string): Response {
  return textResponse(readFixture('error-429.json', 'statement'), 429, {
    'retry-after': retryAfter,
  });
}

function infoTooMany(retryAfter: string): Response {
  return textResponse(readFixture('error-429.json', 'client-info'), 429, {
    'retry-after': retryAfter,
  });
}

function forbiddenHtml(): Response {
  return textResponse(readFixture('forbidden.html'), 403);
}

function forbiddenJson(): Response {
  return textResponse(readFixture('forbidden-json.json', 'statement'), 403);
}

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected the call to reject');
}

const A = { account: 'acc-1', fromSeconds: FROM, toSeconds: TO };
const B = { account: 'acc-2', fromSeconds: FROM, toSeconds: TO };

describe('limiter', () => {
  it('refuses a different request at 59.999 s locally and allows it at 60 s', async () => {
    const { client, stub } = setup([shuffled(), shuffled()]);
    await client.getStatement(A);
    vi.setSystemTime(T0 + 59_999);
    const err = await failureOf(client.getStatement(B));
    expect(err).toBeInstanceOf(RateLimitedError);
    expect(err).toMatchObject({ origin: 'local', retryAfterSeconds: 1 });
    expect(stub.calls).toHaveLength(1);

    vi.setSystemTime(T0 + 60_000);
    await expect(client.getStatement(B)).resolves.toMatchObject({ stale: false });
    expect(stub.calls).toHaveLength(2);
  });

  it('sends exactly one request when two different requests start together', async () => {
    const { client, stub } = setup([shuffled(), shuffled()]);
    const [sent, refused] = await Promise.allSettled([
      client.getStatement(A),
      client.getStatement(B),
    ]);
    expect(stub.calls).toHaveLength(1);
    expect(sent.status).toBe('fulfilled');
    expect(refused.status).toBe('rejected');
    if (refused.status !== 'rejected') throw new Error('expected a refusal');
    expect(refused.reason).toBeInstanceOf(RateLimitedError);
    expect(refused.reason).toMatchObject({ origin: 'local' });
  });

  it('shares one request between identical concurrent calls', async () => {
    const { client, stub } = setup([shuffled(), shuffled()]);
    const results = await Promise.all([
      client.getStatement(A),
      client.getStatement(A),
      client.getStatement(A),
    ]);
    expect(results.every((result) => !result.stale)).toBe(true);
    expect(stub.calls).toHaveLength(1);
  });

  it('keeps the statement bucket separate from client info', async () => {
    const { client, stub } = setup([clientInfoOk(), shuffled()]);
    await client.getClientInfo();
    await client.getStatement(A);
    expect(stub.calls).toHaveLength(2);
  });

  it('stamps every attempt: a 503 blocks a different request for 60 s with nothing sent', async () => {
    const { client, stub } = setup([unavailable(), shuffled()]);
    await expect(client.getStatement(A)).rejects.toBeInstanceOf(UpstreamError);
    advance(1);
    const err = await failureOf(client.getStatement(B));
    expect(err).toMatchObject({ origin: 'local', retryAfterSeconds: 59 });
    expect(stub.calls).toHaveLength(1);
  });
});

describe('path validation before the limiter (F4)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each<[string, StatementRequest]>([
    ['a malformed account id', { account: 'bad id!', fromSeconds: FROM, toSeconds: TO }],
    [
      'a malformed account id on an open-ended range',
      { account: 'a/b', fromSeconds: FROM, toSeconds: undefined },
    ],
    ['a negative second', { account: 'acc-1', fromSeconds: -1, toSeconds: TO }],
    ['a fractional second', { account: 'acc-1', fromSeconds: 1.5, toSeconds: TO }],
  ])(
    '%s rejects with RangeError before acquire and leaves the slot free',
    async (_name, request) => {
      const acquire = vi.spyOn(RateLimiter.prototype, 'acquire');
      const { client, stub } = setup([shuffled()]);
      await expect(client.getStatement(request)).rejects.toBeInstanceOf(RangeError);
      expect(acquire).not.toHaveBeenCalled();
      expect(stub.calls).toHaveLength(0);

      await expect(client.getStatement(A)).resolves.toMatchObject({ stale: false });
      expect(stub.calls).toHaveLength(1);
      expect(acquire).toHaveBeenCalledTimes(1);
    },
  );
});

describe('cooldowns', () => {
  it('cools both buckets after a statement 429, without shortening the statement window', async () => {
    const { client, stub } = setup([tooMany('45'), clientInfoOk(), shuffled()]);
    const first = await failureOf(client.getStatement(A));
    expect(first).toBeInstanceOf(RateLimitedError);
    expect(first).toMatchObject({ origin: 'upstream', retryAfterSeconds: 45 });

    advance(1);
    const blocked = await failureOf(client.getClientInfo());
    expect(blocked).toMatchObject({ origin: 'local', retryAfterSeconds: 44 });
    expect(stub.calls).toHaveLength(1);

    advance(44);
    await expect(client.getClientInfo()).resolves.toMatchObject({ stale: false });
    expect(stub.calls).toHaveLength(2);

    // The statement bucket keeps its own 60 s window: a Retry-After of 45 never shortens it.
    const stillBlocked = await failureOf(client.getStatement(B));
    expect(stillBlocked).toMatchObject({ origin: 'local', retryAfterSeconds: 15 });
    expect(stub.calls).toHaveLength(2);

    advance(15);
    await expect(client.getStatement(B)).resolves.toMatchObject({ stale: false });
    expect(stub.calls).toHaveLength(3);
  });

  it('cools the statement bucket after a client-info 429', async () => {
    const { client, stub } = setup([infoTooMany('90'), shuffled()]);
    const first = await failureOf(client.getClientInfo());
    expect(first).toMatchObject({ origin: 'upstream', retryAfterSeconds: 90 });

    advance(1);
    const blocked = await failureOf(client.getStatement(A));
    expect(blocked).toBeInstanceOf(RateLimitedError);
    expect(blocked).toMatchObject({ origin: 'local', retryAfterSeconds: 89 });
    expect(stub.calls).toHaveLength(1);

    advance(89);
    await expect(client.getStatement(A)).resolves.toMatchObject({ stale: false });
    expect(stub.calls).toHaveLength(2);
  });

  it('shares an IP block with rates and client info', async () => {
    const { client, stub } = setup([forbiddenHtml(), shuffled()]);
    const err = await failureOf(client.getStatement(A));
    expect(err).toBeInstanceOf(IpBlockedError);
    expect((err as IpBlockedError).retryAfterSeconds).toBe(86_400);
    await expect(client.getRates()).rejects.toBeInstanceOf(IpBlockedError);
    await expect(client.getClientInfo()).rejects.toBeInstanceOf(IpBlockedError);
    advance(3600);
    const later = await failureOf(client.getStatement(B));
    expect((later as IpBlockedError).retryAfterSeconds).toBe(82_800);
    expect(stub.calls).toHaveLength(1);
  });

  it('shares a rejected token with client info and reports it before the local limit', async () => {
    const { client, stub } = setup([forbiddenJson(), clientInfoOk()]);
    await expect(client.getStatement(A)).rejects.toBeInstanceOf(AuthError);
    advance(1);
    await expect(client.getClientInfo()).rejects.toBeInstanceOf(AuthError);
    await expect(client.getStatement(B)).rejects.toBeInstanceOf(AuthError);
    expect(stub.calls).toHaveLength(1);

    advance(59);
    await expect(client.getClientInfo()).resolves.toMatchObject({ stale: false });
    expect(stub.calls).toHaveLength(2);
  });
});

describe('errors and stale', () => {
  it('turns an HTTP 400 into StatementRejectedError, never stale, and keeps the slot spent', async () => {
    const { client, stub, warn } = setup([shuffled(), textResponse('bad', 400), shuffled()]);
    await client.getStatement(A);
    advance(301);
    const err = await failureOf(client.getStatement(A));
    expect(err).toBeInstanceOf(StatementRejectedError);
    expect(toToolError(err)).toBe(STATEMENT_REJECTED_TEXT);
    expect(warn).toHaveBeenCalledWith('Monobank rejected the statement request (HTTP 400)');

    advance(1);
    const next = await failureOf(client.getStatement(B));
    expect(next).toMatchObject({ origin: 'local' });
    expect(stub.calls).toHaveLength(2);
  });

  async function staleAfter(reply: StubReply): Promise<{ client: MonobankClient; h: Harness }> {
    const h = setup([shuffled(), reply]);
    await h.client.getStatement(A);
    advance(301);
    return { client: h.client, h };
  }

  it('serves a labelled stale page for a 503, then for the local window, without a fetch', async () => {
    const { client, h } = await staleAfter(unavailable());
    expect(await client.getStatement(A)).toMatchObject({
      stale: true,
      reason: 'unavailable',
      ageSeconds: 301,
      retryAfterSeconds: undefined,
    });
    expect(h.info).toHaveBeenCalledWith('serving stale statement (reason unavailable, age 301 s)');
    expect(h.stub.calls).toHaveLength(2);

    advance(1);
    expect(await client.getStatement(A)).toMatchObject({
      stale: true,
      reason: 'limited-locally',
      ageSeconds: 302,
      retryAfterSeconds: 59,
    });
    expect(h.stub.calls).toHaveLength(2);
  });

  it.each([
    ['a 429', () => tooMany('30'), { reason: 'rate-limited', retryAfterSeconds: 30 }],
    ['an IP block', forbiddenHtml, { reason: 'ip-blocked', retryAfterSeconds: 86_400 }],
    [
      'a network failure',
      () => new TypeError('fetch failed'),
      { reason: 'unavailable', retryAfterSeconds: undefined },
    ],
  ] as const)('labels %s', async (_name, reply, expected) => {
    const { client } = await staleAfter(reply());
    expect(await client.getStatement(A)).toMatchObject({ stale: true, ...expected });
  });

  it.each([
    ['a malformed body', () => textResponse('<html>not json</html>', 200), MalformedResponseError],
    ['a body that is not a list', () => jsonResponse({ nope: true }), MalformedResponseError],
    ['a rejected token', forbiddenJson, AuthError],
    ['an HTTP 400', () => textResponse('bad', 400), StatementRejectedError],
  ] as const)('never serves stale data for %s', async (_name, reply, errorClass) => {
    const { client } = await staleAfter(reply());
    await expect(client.getStatement(A)).rejects.toBeInstanceOf(errorClass);
  });

  it('stops serving stale data at 900 seconds', async () => {
    const young = setup([shuffled(), unavailable()]);
    await young.client.getStatement(A);
    advance(899);
    expect(await young.client.getStatement(A)).toMatchObject({ stale: true, ageSeconds: 899 });

    vi.setSystemTime(T0);
    const old = setup([shuffled(), unavailable()]);
    await old.client.getStatement(A);
    advance(900);
    await expect(old.client.getStatement(A)).rejects.toBeInstanceOf(UpstreamError);
  });

  it('never writes a stale page back to the cache', async () => {
    const h = setup([shuffled(), unavailable(), shuffled()]);
    await h.client.getStatement(A);
    advance(301);
    expect((await h.client.getStatement(A)).stale).toBe(true);
    advance(60);
    expect(await h.client.getStatement(A)).toMatchObject({ stale: false, ageSeconds: 0 });
    expect(h.stub.calls).toHaveLength(3);
  });
});

describe('logs and token safety', () => {
  const DESCRIPTION = 'DESC-MARKER-for-the-log-test';
  const TX_ID = 'TXID-MARKER-0001';
  const BODY_MARKER = 'BODY-MARKER-ECHO';

  function marked(): Response {
    return jsonResponse([
      buildItem({ id: TX_ID, time: 1794327761, description: DESCRIPTION }),
      buildItem({ id: 'TXID-MARKER-0002', time: 1794327700, description: DESCRIPTION }),
      { broken: DESCRIPTION },
    ]);
  }

  it('keeps the canary, ids, texts and times out of every log line', async () => {
    const echo = (status: number): Response =>
      textResponse(JSON.stringify({ errorDescription: `${CANARY} ${BODY_MARKER}` }), status);
    const replies: StubReply[] = [echo(403), echo(503), echo(429), echo(401), echo(400), echo(200)];
    for (const reply of replies) {
      const { client, info, warn } = setup([marked(), reply]);
      await client.getStatement(A);
      advance(301);
      const outcome = await client.getStatement(A).then(
        (value) => value,
        (err: unknown) => err,
      );
      const text = outcome instanceof Error ? toToolError(outcome) : '';
      const logged = JSON.stringify([...info.mock.calls, ...warn.mock.calls]);
      for (const secret of [CANARY, BODY_MARKER, DESCRIPTION, TX_ID, 'acc-1']) {
        expect(logged).not.toContain(secret);
        expect(text).not.toContain(secret);
      }
      expect(logged).not.toMatch(/\d{10}/);
      for (const call of warn.mock.calls) {
        expect(String(call[0])).toMatch(/^[\w .,;:()-]+$/);
      }
      vi.setSystemTime(T0);
    }
  });

  it('keeps the canary and statement text out of JSON.stringify and util.inspect of the client', async () => {
    const { client } = setup([marked()]);
    await client.getStatement(A);
    for (const shown of [JSON.stringify(client), inspect(client, { depth: 5 })]) {
      expect(shown).not.toContain(CANARY);
      expect(shown).not.toContain(DESCRIPTION);
    }
  });
});
