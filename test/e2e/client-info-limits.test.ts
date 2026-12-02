import { Client } from '@modelcontextprotocol/client';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { childEnv } from '../helpers/child-env.js';
import { startFakeMonobank, type FakeMonobank } from '../helpers/fake-monobank.js';
import { readFixture } from '../helpers/fetch-stub.js';
import {
  INITIALIZED_NOTIFICATION,
  assertStdoutIsJsonRpc,
  initializeRequest,
  toolsCallRequest,
} from '../helpers/json-rpc.js';
import { createServerTransport, runRawSession } from '../helpers/spawn.js';

// D-18 to D-22: the limiter and the failure signals against a local fake Monobank server. Every
// scenario spawns its own process, so the in-memory cache and limiter are always fresh. The token
// is a made-up canary and every env goes through childEnv, so it can only ever reach the fake.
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

// Every PII sentinel in the success fixture, plus the managedClients TIN and balance.
const LEAKS = /sentinel|9876543210|314159265|3141592\.65/i;

// A 403 JSON body that echoes the token and a marker, as a hostile or careless upstream might.
function echoBody(token: string): string {
  return JSON.stringify({ errorDescription: `Unknown 'X-Token' ${token} ECHO-BODY-MARKER` });
}

beforeEach(async () => {
  fake = await startFakeMonobank({ status: 404, body: '{}' });
  fake.setRoute('/personal/client-info', {
    status: 200,
    body: readFixture('ok-multi-currency.json', 'client-info'),
  });
  fake.setRoute('/bank/currency', { status: 200, body: readFixture('rates-ok.json') });
});

afterEach(async () => {
  await Promise.all(open.splice(0).map((c) => c.close()));
  await fake.close();
});

describe('fail fast', () => {
  it('blocks the second call locally after a 503 and sends nothing (RELI-01, D-20)', async () => {
    fake.setRoute('/personal/client-info', { status: 503, body: 'upstream down' });
    const { client } = await connectClient(childEnv({ token: canary(), baseUrl: fake.baseUrl }));

    const first = await client.callTool({ name: 'get_client_info', arguments: {} });
    expect(first.isError).toBe(true);
    expect(textOf(first)).toContain('HTTP 503');

    const second = await client.callTool({ name: 'get_client_info', arguments: {} });
    expect(second.isError).toBe(true);
    const text = textOf(second);
    expect(text).toContain('retryAfterSeconds');
    expect(text).toContain('nothing was sent');
    expect(fake.requestsTo('/personal/client-info')).toHaveLength(1);
  });
});

describe('auth and block signals', () => {
  it('reports a rejected token consistently and sends one request (F-10)', async () => {
    const token = canary();
    fake.setRoute('/personal/client-info', { status: 403, body: echoBody(token) });
    const { client } = await connectClient(childEnv({ token, baseUrl: fake.baseUrl }));

    const first = await client.callTool({ name: 'get_client_info', arguments: {} });
    expect(first.isError).toBe(true);
    const text = textOf(first);
    expect(text).toContain('MONOBANK_TOKEN');
    expect(text).toContain('rejected');
    expect(text).not.toContain('ECHO-BODY-MARKER');
    expect(text).not.toContain(token);

    const second = await client.callTool({ name: 'get_client_info', arguments: {} });
    expect(second.isError).toBe(true);
    expect(textOf(second)).toContain('rejected');
    expect(fake.requestsTo('/personal/client-info')).toHaveLength(1);
  });

  it('treats a 403 HTML page as an IP block shared with get_currency_rates (F-4)', async () => {
    fake.setRoute('/personal/client-info', {
      status: 403,
      body: readFixture('forbidden.html'),
      headers: { 'content-type': 'text/html' },
    });
    const { client } = await connectClient(childEnv({ token: canary(), baseUrl: fake.baseUrl }));

    const info = await client.callTool({ name: 'get_client_info', arguments: {} });
    expect(info.isError).toBe(true);
    const text = textOf(info);
    expect(text).toContain('HTTP 403');
    expect(text).toContain('usually');

    const rates = await client.callTool({ name: 'get_currency_rates', arguments: {} });
    expect(rates.isError).toBe(true);
    expect(fake.requestsTo('/bank/currency')).toHaveLength(0);
    expect(fake.requestsTo('/personal/client-info')).toHaveLength(1);
  });

  it('passes a 429 Retry-After through and then fails fast (D-20)', async () => {
    fake.setRoute('/personal/client-info', {
      status: 429,
      body: readFixture('error-429.json', 'client-info'),
      headers: { 'retry-after': '42' },
    });
    const { client } = await connectClient(childEnv({ token: canary(), baseUrl: fake.baseUrl }));

    const first = await client.callTool({ name: 'get_client_info', arguments: {} });
    expect(first.isError).toBe(true);
    expect(textOf(first)).toContain('retryAfterSeconds: 42');
    expect(textOf(first)).not.toContain('TOO-MANY-BODY-MARKER');

    const second = await client.callTool({ name: 'get_client_info', arguments: {} });
    expect(second.isError).toBe(true);
    expect(fake.requestsTo('/personal/client-info')).toHaveLength(1);
  });
});

describe('canary on failure paths', () => {
  const routes: [
    string,
    (token: string) => { status: number; body: string; headers?: Record<string, string> },
  ][] = [
    ['503', () => ({ status: 503, body: 'upstream down ECHO-BODY-MARKER' })],
    ['403 JSON echoing the token', (token) => ({ status: 403, body: echoBody(token) })],
    ['403 HTML', () => ({ status: 403, body: readFixture('forbidden.html') })],
    [
      '429',
      () => ({
        status: 429,
        body: readFixture('error-429.json', 'client-info'),
        headers: { 'retry-after': '42' },
      }),
    ],
  ];

  it.each(routes)(
    'keeps the token, bodies and PII off stdout and stderr on a %s',
    async (_name, route) => {
      const token = canary();
      fake.setRoute('/personal/client-info', route(token));
      const raw = await runRawSession({
        env: childEnv({ token, baseUrl: fake.baseUrl }),
        messages: [
          initializeRequest(1),
          INITIALIZED_NOTIFICATION,
          toolsCallRequest(2, 'get_client_info', {}),
          toolsCallRequest(3, 'get_client_info', {}),
        ],
        waitForIds: [1, 2, 3],
      });
      assertStdoutIsJsonRpc(raw.stdout, 3);
      for (const channel of [raw.stdout, raw.stderr]) {
        expect(channel).not.toContain(token);
        expect(channel).not.toContain('ECHO-BODY-MARKER');
        expect(channel).not.toContain('TOO-MANY-BODY-MARKER');
        expect(channel).not.toMatch(LEAKS);
      }
      expect(fake.requestsTo('/personal/client-info')).toHaveLength(1);
    },
  );
});
