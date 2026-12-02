import { Client } from '@modelcontextprotocol/client';
import { randomUUID } from 'node:crypto';
import { get } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { childEnv } from '../helpers/child-env.js';
import { startFakeMonobank, type FakeMonobank } from '../helpers/fake-monobank.js';
import { readFixture } from '../helpers/fetch-stub.js';
import { createServerTransport } from '../helpers/spawn.js';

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
