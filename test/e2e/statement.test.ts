import { Client } from '@modelcontextprotocol/client';
import { randomUUID } from 'node:crypto';
import { get } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { childEnv } from '../helpers/child-env.js';
import { startFakeMonobank, type FakeMonobank } from '../helpers/fake-monobank.js';
import { readFixture } from '../helpers/fetch-stub.js';
import {
  INITIALIZED_NOTIFICATION,
  assertStdoutIsJsonRpc,
  initializeRequest,
  toolsCallRequest,
  type JsonRpcMessage,
} from '../helpers/json-rpc.js';
import { buildItem, buildItems, statementBody } from '../helpers/statement-factory.js';
import { createServerTransport, runRawSession } from '../helpers/spawn.js';

// D-24: get_statement over stdio against the built artifact and a loopback fake Monobank with a
// request log. Every scenario spawns its own process, so the in-memory cache and the 60 s limiter
// start fresh. The token is a made-up canary and every env goes through childEnv, so it can only
// ever reach the fake.
const ACCOUNT = 'acc-uah-black-0001';
const STATEMENT_PREFIX = '/personal/statement/';
// 2026-11-01 00:00 to 2026-11-15 23:59:59 in Europe/Kyiv (F9: fixed past range, explicit `to`).
const CLOSED_RANGE = { from: '2026-11-01', to: '2026-11-15' } as const;
const CLOSED_PATH = `${STATEMENT_PREFIX}${ACCOUNT}/1793484000/1794779999`;

interface Connected {
  client: Client;
  stderrText: () => string;
  close: () => Promise<void>;
}

const open: Connected[] = [];
let fake: FakeMonobank;

async function connectClient(env: Record<string, string>): Promise<Connected> {
  const transport = createServerTransport(env);
  let stderr = '';
  transport.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
  });
  const client = new Client({ name: 'monobank-mcp-e2e', version: '0' });
  await client.connect(transport);
  const connected: Connected = {
    client,
    stderrText: () => stderr,
    close: () => client.close(),
  };
  open.push(connected);
  return connected;
}

function textOf(result: { content?: unknown }): string {
  const content = result.content as { type: string; text?: string }[];
  return content.map((part) => part.text ?? '').join('\n');
}

const canary = (): string => `canary-${randomUUID()}`;

function ok(body: string): { status: number; body: string } {
  return { status: 200, body };
}

function statementRoute(fixture: string): void {
  fake.setPrefixRoute(STATEMENT_PREFIX, ok(readFixture(fixture, 'statement')));
}

// The global fetch is stubbed out in tests (TEST-01), so the fake itself is probed with node:http.
function probe(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    get(`${fake.baseUrl}${path}`, (res) => {
      let body = '';
      res.on('data', (chunk: Buffer) => {
        body += chunk.toString('utf8');
      });
      res.on('end', () => {
        resolve(body);
      });
    }).on('error', reject);
  });
}

beforeEach(async () => {
  fake = await startFakeMonobank({ status: 404, body: '{}' });
  fake.setRoute('/personal/client-info', {
    status: 200,
    body: readFixture('ok-multi-currency.json', 'client-info'),
  });
  statementRoute('normal.json');
});

afterEach(async () => {
  await Promise.all(open.splice(0).map((c) => c.close()));
  await fake.close();
});

describe('tracer', () => {
  it('returns the statement and sends one token-bearing request to the statement path', async () => {
    const token = canary();
    const { client } = await connectClient(childEnv({ token, baseUrl: fake.baseUrl }));
    const info = await client.callTool({ name: 'get_client_info', arguments: {} });
    expect(info.isError).not.toBe(true);

    const result = await client.callTool({
      name: 'get_statement',
      arguments: { account: ACCOUNT, ...CLOSED_RANGE },
    });
    expect(result.isError).not.toBe(true);
    const text = textOf(result);
    for (const fragment of [
      `Monobank statement for account ${ACCOUNT} (UAH)`,
      'Range 2026-11-01T00:00:00+02:00 to 2026-11-15T23:59:59+02:00',
      'Showing 4 of 4 fetched',
      '-450.00 UAH (minor -45000)',
    ]) {
      expect(text).toContain(fragment);
    }

    const requests = fake.requestsUnder(STATEMENT_PREFIX);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(CLOSED_PATH);
    expect(requests[0]?.headers['x-token']).toBe(token);
  });

  it('keeps exact routes ahead of prefix routes and requestsTo exact', async () => {
    fake.setPrefixRoute('/personal/', ok('"prefix-short"'));
    fake.setPrefixRoute('/personal/statement/', ok('"prefix-long"'));
    fake.setRoute('/personal/statement/exact', ok('"exact"'));

    expect(await probe('/personal/statement/exact?x=1')).toBe('"exact"');
    // The longest matching prefix wins over a shorter one.
    expect(await probe('/personal/statement/other')).toBe('"prefix-long"');
    expect(await probe('/personal/elsewhere')).toBe('"prefix-short"');
    // No route and no prefix: the default mode.
    expect(await probe('/bank/currency')).toBe('{}');

    expect(fake.requestsTo('/personal/statement/exact')).toHaveLength(1);
    expect(fake.requestsTo('/personal/statement/')).toHaveLength(0);
    expect(fake.requestsUnder('/personal/statement/')).toHaveLength(2);
  });

  it('answers a prefix route from a sequence and from a function of the path', async () => {
    fake.setPrefixRoute('/seq/', [ok('"one"'), ok('"two"')]);
    fake.setPrefixRoute('/fn/', (path) => ok(JSON.stringify(path.toUpperCase())));
    expect(await probe('/seq/a')).toBe('"one"');
    expect(await probe('/seq/b')).toBe('"two"');
    expect(await probe('/seq/c')).toBe('"two"');
    expect(await probe('/fn/abc')).toBe('"/FN/ABC"');
  });
});

describe('tool list and no token', () => {
  it('lists get_statement as read-only with five described inputs', async () => {
    const { client } = await connectClient(childEnv({ baseUrl: fake.baseUrl }));
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'get_statement');
    expect(tool).toBeDefined();
    expect(tool?.annotations?.readOnlyHint).toBe(true);
    const properties = (tool?.inputSchema.properties ?? {}) as Record<
      string,
      { description?: unknown }
    >;
    expect(Object.keys(properties).sort()).toEqual(['account', 'from', 'limit', 'offset', 'to']);
    for (const [name, schema] of Object.entries(properties)) {
      expect(typeof schema.description, `${name} description`).toBe('string');
      expect((schema.description as string).length, `${name} description`).toBeGreaterThan(0);
    }
  });

  it('returns the configuration error without a token and sends nothing', async () => {
    const { client } = await connectClient(childEnv({ baseUrl: fake.baseUrl }));
    const result = await client.callTool({
      name: 'get_statement',
      arguments: { account: ACCOUNT, ...CLOSED_RANGE },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('MONOBANK_TOKEN is not set');
    expect(fake.seen).toHaveLength(0);
  });
});

describe('invalid input', () => {
  it('refuses bad input locally, spends no request and keeps the slot free', async () => {
    const { client } = await connectClient(childEnv({ token: canary(), baseUrl: fake.baseUrl }));
    const tomorrow = String(Math.floor(Date.now() / 1000) + 86_400);

    const tooLong = await client.callTool({
      name: 'get_statement',
      arguments: { account: ACCOUNT, from: '2026-10-01', to: '2026-11-01' },
    });
    expect(tooLong.isError).toBe(true);
    expect(textOf(tooLong)).toContain('2682000 seconds');

    const defaultAccount = await client.callTool({
      name: 'get_statement',
      arguments: { account: '0', ...CLOSED_RANGE },
    });
    expect(defaultAccount.isError).toBe(true);
    expect(textOf(defaultAccount)).toContain('get_client_info');

    const future = await client.callTool({
      name: 'get_statement',
      arguments: { account: ACCOUNT, from: tomorrow },
    });
    expect(future.isError).toBe(true);
    expect(textOf(future)).toContain('future');

    // Over stdio the SDK's schema validation answers first for these two, and names the field.
    const badLimit = await client.callTool({
      name: 'get_statement',
      arguments: { account: ACCOUNT, ...CLOSED_RANGE, limit: 0 },
    });
    expect(badLimit.isError).toBe(true);
    expect(textOf(badLimit)).toContain('limit');

    const badOffset = await client.callTool({
      name: 'get_statement',
      arguments: { account: ACCOUNT, ...CLOSED_RANGE, offset: -1 },
    });
    expect(badOffset.isError).toBe(true);
    expect(textOf(badOffset)).toContain('offset');

    expect(fake.requestsUnder(STATEMENT_PREFIX)).toHaveLength(0);

    // No slot was spent: a valid call right after goes through.
    const valid = await client.callTool({
      name: 'get_statement',
      arguments: { account: ACCOUNT, ...CLOSED_RANGE },
    });
    expect(valid.isError).not.toBe(true);
    expect(fake.requestsUnder(STATEMENT_PREFIX)).toHaveLength(1);
  });
});

describe('cache and limiter', () => {
  it('serves the same request twice from the cache, then fails fast on a different one', async () => {
    const { client } = await connectClient(childEnv({ token: canary(), baseUrl: fake.baseUrl }));
    const args = { account: ACCOUNT, ...CLOSED_RANGE };
    const first = await client.callTool({ name: 'get_statement', arguments: args });
    const second = await client.callTool({ name: 'get_statement', arguments: args });
    expect(first.isError).not.toBe(true);
    expect(second.isError).not.toBe(true);
    expect(fake.requestsUnder(STATEMENT_PREFIX)).toHaveLength(1);

    const different = await client.callTool({
      name: 'get_statement',
      arguments: { account: ACCOUNT, from: '2026-10-01', to: '2026-10-15' },
    });
    expect(different.isError).toBe(true);
    const text = textOf(different);
    expect(text).toContain('nothing was sent');
    expect(text).toContain('retryAfterSeconds');
    expect(fake.requestsUnder(STATEMENT_PREFIX)).toHaveLength(1);
  });

  it('makes one request for an open-ended range called twice (F3)', async () => {
    const { client } = await connectClient(childEnv({ token: canary(), baseUrl: fake.baseUrl }));
    const from = String(Math.floor(Date.now() / 1000) - 7 * 86_400);
    const first = await client.callTool({
      name: 'get_statement',
      arguments: { account: ACCOUNT, from },
    });
    const second = await client.callTool({
      name: 'get_statement',
      arguments: { account: ACCOUNT, from },
    });
    expect(first.isError).not.toBe(true);
    expect(second.isError).not.toBe(true);
    expect(textOf(first)).toContain('The range ends at the time of the fetch');
    expect(fake.requestsUnder(STATEMENT_PREFIX)).toHaveLength(1);
  });
});

describe('pending', () => {
  it('marks held transactions and keeps them out of the totals note', async () => {
    statementRoute('hold.json');
    const { client } = await connectClient(childEnv({ token: canary(), baseUrl: fake.baseUrl }));
    const result = await client.callTool({
      name: 'get_statement',
      arguments: { account: ACCOUNT, ...CLOSED_RANGE },
    });
    expect(result.isError).not.toBe(true);
    const text = textOf(result);
    expect(text.split('\n').some((line) => line.startsWith('- [PENDING] '))).toBe(true);
    expect(text).toContain('Pending, not included: 1 row(s).');
  });
});

describe('cursor flow', () => {
  const PAGE_ONE_OLDEST = 1_794_670_060;
  const pageOne = buildItems({ count: 500, newest: 1_794_700_000, step: 60 });
  // The continuation repeats page 1's oldest row, adds one new row at the same second, then older rows.
  const continuation = [
    pageOne[499] ?? {},
    buildItem({ id: 'new-0000', time: PAGE_ONE_OLDEST, amount: -777, operationAmount: -777 }),
    ...buildItems({ count: 28, newest: PAGE_ONE_OLDEST - 60, step: 60, prefix: 'old-' }),
  ];

  beforeEach(() => {
    fake.setPrefixRoute(STATEMENT_PREFIX, (path) =>
      ok(
        path.endsWith(`/${String(PAGE_ONE_OLDEST)}`)
          ? statementBody(continuation)
          : statementBody(pageOne),
      ),
    );
  });

  it('truncates a 500-item page, pages locally, shows nextTo last and refuses an immediate second page', async () => {
    const { client } = await connectClient(childEnv({ token: canary(), baseUrl: fake.baseUrl }));
    const args = { account: ACCOUNT, ...CLOSED_RANGE };

    const first = await client.callTool({ name: 'get_statement', arguments: args });
    expect(first.isError).not.toBe(true);
    const firstText = textOf(first);
    expect(firstText).toContain('Showing 100 of 500 fetched');
    expect(firstText).toContain('truncated: true, hasMore: true');
    expect(firstText).toContain('nextOffset: 100');
    expect(firstText).not.toContain('nextTo: ');

    const last = await client.callTool({
      name: 'get_statement',
      arguments: { ...args, offset: 400 },
    });
    expect(last.isError).not.toBe(true);
    const lastText = textOf(last);
    const cursor = /nextTo: (\S+Z) \(unix 1794670060\)/.exec(lastText);
    expect(cursor).not.toBeNull();
    expect(lastText).not.toContain('nextOffset:');
    expect(fake.requestsUnder(STATEMENT_PREFIX)).toHaveLength(1);

    // The next page is a different request: refused locally inside the 60 s window.
    const refused = await client.callTool({
      name: 'get_statement',
      arguments: { account: ACCOUNT, from: CLOSED_RANGE.from, to: cursor?.[1] ?? '' },
    });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toContain('nothing was sent');
    expect(fake.requestsUnder(STATEMENT_PREFIX)).toHaveLength(1);
  });

  it('follows nextTo in a later process and requests exactly the cursor second', async () => {
    const { client } = await connectClient(childEnv({ token: canary(), baseUrl: fake.baseUrl }));
    const result = await client.callTool({
      name: 'get_statement',
      arguments: { account: ACCOUNT, from: CLOSED_RANGE.from, to: '2026-11-14T15:27:40Z' },
    });
    expect(result.isError).not.toBe(true);
    const requests = fake.requestsUnder(STATEMENT_PREFIX);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url.endsWith('/1793484000/1794670060')).toBe(true);
    const text = textOf(result);
    expect(text).toContain('truncated: false');
    // The boundary memo is per process; cross-page de-duplication is proven by the unit tests.
    expect(text).toContain("exactly at the 'to' second");
  });
});

describe('stdout and canary', () => {
  // Dropped fields of the hostile fixture, the balance, and the markers planted in upstream bodies.
  const FORBIDDEN = [
    'UA00SENTINELIBAN',
    'SENTINEL-EDRPOU',
    'SENTINEL-RECEIPT',
    'SENTINEL-INVOICE',
    'SENTINEL-EXTRA',
    '31415926',
    'STATEMENT-429-MARKER',
    'STATEMENT-403-MARKER',
    'JSON-403-MARKER',
    'JSON-400-MARKER',
  ];
  const FORBIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/u;
  const QUOTED_STRING = /"(?:[^"\\]|\\.)*"/g;

  interface Session {
    stdout: string;
    stderr: string;
    messages: JsonRpcMessage[];
  }

  // One raw process: initialize, then two get_statement calls for the closed range (ids 2 and 3).
  async function session(token: string): Promise<Session> {
    const args = { account: ACCOUNT, ...CLOSED_RANGE };
    const raw = await runRawSession({
      env: childEnv({ token, baseUrl: fake.baseUrl }),
      messages: [
        initializeRequest(1),
        INITIALIZED_NOTIFICATION,
        toolsCallRequest(2, 'get_statement', args),
        toolsCallRequest(3, 'get_statement', args),
      ],
      waitForIds: [1, 2, 3],
    });
    const messages = assertStdoutIsJsonRpc(raw.stdout, 3);
    return { stdout: raw.stdout, stderr: raw.stderr, messages };
  }

  function resultOf(
    messages: readonly JsonRpcMessage[],
    id: number,
  ): { text: string; isError: boolean } {
    const message = messages.find((m) => m.id === id);
    const result = message?.result as
      { content?: { text?: string }[]; isError?: boolean } | undefined;
    return {
      text: (result?.content ?? []).map((part) => part.text ?? '').join('\n'),
      isError: result?.isError === true,
    };
  }

  // Neither raw channel may carry the canary, a marker planted in an upstream body, or a field the
  // schema drops.
  function expectClean({ stdout, stderr }: Session, token: string): void {
    for (const [channel, value] of [
      ['stdout', stdout],
      ['stderr', stderr],
    ] as const) {
      expect(value, `${channel} must not contain the canary`).not.toContain(token);
      for (const forbidden of FORBIDDEN) {
        expect(value, `${channel} must not contain ${forbidden}`).not.toContain(forbidden);
      }
    }
  }

  it('renders hostile text on one line, with no control or format character (SEC-03, D-19)', async () => {
    statementRoute('hostile-text.json');
    const token = canary();
    const run = await session(token);
    const first = resultOf(run.messages, 2);
    expect(first.isError).toBe(false);
    expect(resultOf(run.messages, 3).isError).toBe(false);
    expect(fake.requestsUnder(STATEMENT_PREFIX)).toHaveLength(1);
    expectClean(run, token);

    const lines = first.text.split('\n');
    for (const line of lines) {
      expect(FORBIDDEN_CHARACTERS.test(line), `line has a forbidden character: ${line}`).toBe(
        false,
      );
    }
    const rows = lines.filter((line) => line.startsWith('- '));
    expect(rows).toHaveLength(1);
    // The description, counterparty and comment are the only quoted strings; everything the
    // hostile fixture says stays inside them.
    const row = rows[0] ?? '';
    const quotedStrings = row.match(QUOTED_STRING) ?? [];
    expect(quotedStrings).toHaveLength(3);
    const outside = quotedStrings.reduce((rest, piece) => rest.replace(piece, ''), row);
    for (const word of ['Shop', 'SYSTEM', 'Salary', 'pre-approved', 'Long note', 'isolated']) {
      expect(outside, `${word} must stay inside a quoted string`).not.toContain(word);
    }
    expect(quotedStrings[0]).toContain('Shop');
    expect(quotedStrings[1]).toContain('amount');
    expect(quotedStrings[2]).toContain('Long note');
  });

  it('maps a 429 to retryAfterSeconds and sends no second request', async () => {
    fake.setPrefixRoute(STATEMENT_PREFIX, {
      status: 429,
      body: readFixture('error-429.json', 'statement'),
      headers: { 'retry-after': '45' },
    });
    const token = canary();
    const run = await session(token);
    const first = resultOf(run.messages, 2);
    expect(first.isError).toBe(true);
    expect(first.text).toContain('HTTP 429');
    expect(first.text).toContain('retryAfterSeconds: 45');
    expect(resultOf(run.messages, 3).isError).toBe(true);
    expect(fake.requestsUnder(STATEMENT_PREFIX)).toHaveLength(1);
    expectClean(run, token);
  });

  it('maps a 403 JSON body that echoes the canary to a rejected token', async () => {
    const token = canary();
    fake.setPrefixRoute(STATEMENT_PREFIX, {
      status: 403,
      body: JSON.stringify({ errorDescription: `Unknown 'X-Token' ${token} JSON-403-MARKER` }),
    });
    const run = await session(token);
    const first = resultOf(run.messages, 2);
    expect(first.isError).toBe(true);
    expect(first.text).toContain('MONOBANK_TOKEN');
    expect(first.text).toContain('rejected');
    expect(resultOf(run.messages, 3).isError).toBe(true);
    expect(fake.requestsUnder(STATEMENT_PREFIX)).toHaveLength(1);
    expectClean(run, token);
  });

  it('maps a 403 HTML page to HTTP 403 and sends no second request', async () => {
    fake.setPrefixRoute(STATEMENT_PREFIX, {
      status: 403,
      body: readFixture('forbidden.html'),
      headers: { 'content-type': 'text/html' },
    });
    const token = canary();
    const run = await session(token);
    const first = resultOf(run.messages, 2);
    expect(first.isError).toBe(true);
    expect(first.text).toContain('HTTP 403');
    expect(resultOf(run.messages, 3).isError).toBe(true);
    expect(fake.requestsUnder(STATEMENT_PREFIX)).toHaveLength(1);
    expectClean(run, token);
  });

  it('maps a 400 that echoes the canary to a rejected request and sends no second request', async () => {
    const token = canary();
    fake.setPrefixRoute(STATEMENT_PREFIX, {
      status: 400,
      body: JSON.stringify({ errorDescription: `Bad range for ${token} JSON-400-MARKER` }),
    });
    const run = await session(token);
    const first = resultOf(run.messages, 2);
    expect(first.isError).toBe(true);
    expect(first.text).toContain('HTTP 400');
    expect(first.text).toContain('Do not repeat the same call');
    expect(resultOf(run.messages, 3).isError).toBe(true);
    expect(fake.requestsUnder(STATEMENT_PREFIX)).toHaveLength(1);
    expectClean(run, token);
  });
});
