import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startFakeMonobank, type FakeMonobank } from '../helpers/fake-monobank.js';
import {
  INITIALIZED_NOTIFICATION,
  assertStdoutIsJsonRpc,
  initializeRequest,
  toolsCallRequest,
} from '../helpers/json-rpc.js';
import { runRawSession } from '../helpers/spawn.js';

// D-18, D-19: the built artifact against a local fake Monobank server. Every scenario spawns
// its own process, so cache and cooldown state (later plans) are always fresh.
const entry = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
const okBody = readFileSync(
  fileURLToPath(new URL('../fixtures/currency/rates-ok.json', import.meta.url)),
  'utf8',
);
const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'),
) as { version: string };

interface Connected {
  client: Client;
  stderrText: () => string;
  close: () => Promise<void>;
}

const open: Connected[] = [];
let fake: FakeMonobank;

async function connectClient(env: Record<string, string>): Promise<Connected> {
  // An explicit env object always, so the developer's own MONOBANK_TOKEN never reaches the child.
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env,
    stderr: 'pipe',
  });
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

beforeEach(async () => {
  fake = await startFakeMonobank({ status: 200, body: okBody });
});

afterEach(async () => {
  await Promise.all(open.splice(0).map((c) => c.close()));
  await fake.close();
});

describe('rates over stdio', () => {
  it('returns the default pairs with names and no token', async () => {
    const { client } = await connectClient({ MONOBANK_API_BASE_URL: fake.baseUrl });
    const result = await client.callTool({ name: 'get_currency_rates', arguments: {} });
    expect(result.isError).not.toBe(true);
    const text = textOf(result);
    expect(text).toContain(
      'USD/UAH (US Dollar / Ukrainian Hryvnia): buy 45.04, sell 45.4401, rate time 2026-12-01T22:01:13Z',
    );
    expect(text).toContain('EUR/UAH (Euro / Ukrainian Hryvnia): buy 48.9, sell 49.4951');
    expect(text).toContain('EUR/USD (Euro / US Dollar): buy 1.083, sell 1.093');
    expect(text).toContain('fetched now');
    expect(text).not.toContain('GBP/UAH');
    expect(fake.seen).toHaveLength(1);
    const request = fake.seen[0];
    expect(request?.url).toBe('/bank/currency');
    expect(request?.headers['user-agent']).toBe(`monobank-mcp/${pkg.version}`);
    expect(request?.headers.accept).toContain('application/json');
  });

  it('lists get_currency_rates with readOnlyHint and a described pairs field', async () => {
    const { client } = await connectClient({ MONOBANK_API_BASE_URL: fake.baseUrl });
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'get_currency_rates');
    expect(tool).toBeDefined();
    expect(tool?.annotations?.readOnlyHint).toBe(true);
    const properties = (tool?.inputSchema.properties ?? {}) as Record<
      string,
      { description?: unknown }
    >;
    expect(typeof properties.pairs?.description).toBe('string');
    expect((properties.pairs?.description as string).length).toBeGreaterThan(0);
  });

  it('sends no x-token header even when a canary token is set', async () => {
    const canary = `canary-${randomUUID()}`;
    const { client, stderrText } = await connectClient({
      MONOBANK_API_BASE_URL: fake.baseUrl,
      MONOBANK_TOKEN: canary,
    });
    const result = await client.callTool({ name: 'get_currency_rates', arguments: {} });
    expect(result.isError).not.toBe(true);
    expect(fake.seen.length).toBeGreaterThan(0);
    for (const request of fake.seen) {
      expect(request.headers['x-token']).toBeUndefined();
    }
    expect(JSON.stringify(result)).not.toContain(canary);
    expect(stderrText()).not.toContain(canary);
  });

  it('maps an upstream 503 to a static error without the body', async () => {
    fake.setMode({ status: 503, body: 'UPSTREAM-BODY-MARKER' });
    const { client } = await connectClient({ MONOBANK_API_BASE_URL: fake.baseUrl });
    const result = await client.callTool({ name: 'get_currency_rates', arguments: {} });
    expect(result.isError).toBe(true);
    const text = textOf(result);
    expect(text).toContain('HTTP 503');
    expect(text).not.toContain('UPSTREAM-BODY-MARKER');
  });

  it('maps a non-JSON 200 to the malformed-response text', async () => {
    fake.setMode({ status: 200, body: '<html>not json</html>' });
    const { client } = await connectClient({ MONOBANK_API_BASE_URL: fake.baseUrl });
    const result = await client.callTool({ name: 'get_currency_rates', arguments: {} });
    expect(result.isError).toBe(true);
    const text = textOf(result);
    expect(text).toContain('could not understand');
    expect(text).not.toContain('<html>');
  });

  it('never echoes a canary token in raw stdout or stderr of a rates session', async () => {
    const canary = `canary-${randomUUID()}`;
    const { stdout, stderr } = await runRawSession({
      env: { MONOBANK_API_BASE_URL: fake.baseUrl, MONOBANK_TOKEN: canary },
      messages: [
        initializeRequest(1),
        INITIALIZED_NOTIFICATION,
        toolsCallRequest(2, 'get_currency_rates', { pairs: ['ALL'] }),
      ],
      waitForIds: [1, 2],
    });
    expect(stdout).toContain('"id":2');
    expect(stdout).not.toContain(canary);
    expect(stderr).not.toContain(canary);
  });

  it('keeps stdout JSON-RPC only during a rates call', async () => {
    const { stdout } = await runRawSession({
      env: { MONOBANK_API_BASE_URL: fake.baseUrl },
      messages: [
        initializeRequest(1),
        INITIALIZED_NOTIFICATION,
        toolsCallRequest(2, 'get_currency_rates', {}),
      ],
      waitForIds: [1, 2],
    });
    const messages = assertStdoutIsJsonRpc(stdout, 2);
    expect(messages.map((m) => m.id)).toEqual(expect.arrayContaining([1, 2]));
  });
});

describe('cache', () => {
  it('serves a second sequential call from the cache with one upstream request', async () => {
    const { client } = await connectClient({ MONOBANK_API_BASE_URL: fake.baseUrl });
    const first = await client.callTool({ name: 'get_currency_rates', arguments: {} });
    const second = await client.callTool({ name: 'get_currency_rates', arguments: {} });
    expect(first.isError).not.toBe(true);
    expect(second.isError).not.toBe(true);
    expect(textOf(first)).toContain('fetched now');
    expect(textOf(second)).toContain('USD/UAH');
    expect(fake.seen).toHaveLength(1);
  });

  it('shares one upstream request between concurrent calls in a fresh session', async () => {
    const { client } = await connectClient({ MONOBANK_API_BASE_URL: fake.baseUrl });
    const results = await Promise.all([
      client.callTool({ name: 'get_currency_rates', arguments: {} }),
      client.callTool({ name: 'get_currency_rates', arguments: {} }),
    ]);
    for (const result of results) expect(result.isError).not.toBe(true);
    expect(fake.seen).toHaveLength(1);
  });
});

describe('403', () => {
  it('starts a local cooldown: the second call fails fast without reaching Monobank', async () => {
    const forbiddenBody = readFileSync(
      fileURLToPath(new URL('../fixtures/currency/forbidden.html', import.meta.url)),
      'utf8',
    );
    fake.setMode({ status: 403, body: forbiddenBody });
    const { client } = await connectClient({ MONOBANK_API_BASE_URL: fake.baseUrl });
    const first = await client.callTool({ name: 'get_currency_rates', arguments: {} });
    expect(first.isError).toBe(true);
    expect(textOf(first)).toContain('HTTP 403');
    expect(textOf(first)).toContain('retryAfterSeconds');
    expect(textOf(first)).not.toContain('<html');
    const second = await client.callTool({ name: 'get_currency_rates', arguments: {} });
    expect(second.isError).toBe(true);
    expect(textOf(second)).toContain('retryAfterSeconds');
    expect(fake.seen).toHaveLength(1);
  });
});

describe('429', () => {
  it('starts a local cooldown from Retry-After: the second call fails fast', async () => {
    fake.setMode({ status: 429, body: '', headers: { 'retry-after': '42' } });
    const { client } = await connectClient({ MONOBANK_API_BASE_URL: fake.baseUrl });
    const first = await client.callTool({ name: 'get_currency_rates', arguments: {} });
    expect(first.isError).toBe(true);
    expect(textOf(first)).toContain('retryAfterSeconds: 42');
    const second = await client.callTool({ name: 'get_currency_rates', arguments: {} });
    expect(second.isError).toBe(true);
    expect(textOf(second)).toContain('HTTP 429');
    expect(fake.seen).toHaveLength(1);
  });
});
