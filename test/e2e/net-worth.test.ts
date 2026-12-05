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

// D-27: the built artifact against a local fake Monobank server. Every scenario spawns its own
// process, so the 60 s cache is always fresh. The token is a made-up canary and every env goes
// through childEnv, so it can only ever reach the fake.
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

// Every PII sentinel in the fixture, plus the managedClients TIN and balance.
const LEAKS = /sentinel|9876543210|314159265|3141592\.65/i;

const canary = (): string => `canary-${randomUUID()}`;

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

describe('net worth over stdio', () => {
  it('totals the fixture to 94923.27 UAH from one client-info request and one rates request (TOOL-05, NORM-01)', async () => {
    const token = canary();
    const { client } = await connectClient(childEnv({ token, baseUrl: fake.baseUrl }));
    const info = await client.callTool({ name: 'get_client_info', arguments: {} });
    expect(info.isError).not.toBe(true);
    const result = await client.callTool({ name: 'get_net_worth', arguments: {} });
    expect(result.isError).not.toBe(true);
    const text = textOf(result);
    for (const line of [
      '- UAH 14846.17 (minor 1484617): already UAH; includes credit used',
      '- USD 1235.06 (minor 123506) -> 55627.10 UAH (minor 5562710) at buy rate 45.04, rate time 2026-12-01T22:01:13Z',
      '- EUR 500.00 (minor 50000) -> 24450.00 UAH (minor 2445000) at buy rate 48.9, rate time 2026-12-02T10:10:06Z',
      'TOTAL: 94923.27 UAH (minor 9492327)',
    ]) {
      expect(text).toContain(line);
    }
    // One shared client-info request even after get_client_info, one public rates request, and
    // never a statement.
    const infoRequests = fake.requestsTo('/personal/client-info');
    expect(infoRequests).toHaveLength(1);
    expect(infoRequests[0]?.headers['x-token']).toBe(token);
    const rateRequests = fake.requestsTo('/bank/currency');
    expect(rateRequests).toHaveLength(1);
    expect(rateRequests[0]?.headers['x-token']).toBeUndefined();
    expect(fake.seen.filter((request) => request.url.includes('/personal/statement'))).toEqual([]);
  });

  it('lists get_net_worth with readOnlyHint, a described includeJars and an instructions line (D-06, D-25)', async () => {
    const { client } = await connectClient(childEnv({ baseUrl: fake.baseUrl }));
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'get_net_worth');
    expect(tool).toBeDefined();
    expect(tool?.annotations?.readOnlyHint).toBe(true);
    expect(tool?.description).toContain('MONOBANK_TOKEN');
    expect(tool?.description).toContain('60 seconds');
    expect(tool?.description).toContain('never requests a statement');
    const properties = (tool?.inputSchema.properties ?? {}) as Record<
      string,
      { description?: unknown }
    >;
    expect(typeof properties.includeJars?.description).toBe('string');
    const instructions = client.getInstructions() ?? '';
    expect(instructions).toContain('get_net_worth');
    expect(instructions).toContain('never requests a statement');
  });

  it('still returns subtotals and "TOTAL: not computed" when rates answer 503 (D-14)', async () => {
    fake.setRoute('/bank/currency', { status: 503, body: '{}' });
    const { client } = await connectClient(childEnv({ token: canary(), baseUrl: fake.baseUrl }));
    const result = await client.callTool({ name: 'get_net_worth', arguments: {} });
    expect(result.isError).not.toBe(true);
    const text = textOf(result);
    expect(text).toContain('- UAH 14846.17 (minor 1484617)');
    expect(text).toContain('TOTAL: not computed');
    expect(text).toContain('Rates: unavailable (Monobank could not be reached).');
  });

  it('returns the static error when client info answers 503 (D-14)', async () => {
    fake.setRoute('/personal/client-info', { status: 503, body: '{}' });
    const { client } = await connectClient(childEnv({ token: canary(), baseUrl: fake.baseUrl }));
    const result = await client.callTool({ name: 'get_net_worth', arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('HTTP 503');
    expect(fake.requestsTo('/bank/currency')).toHaveLength(0);
  });

  it('returns the configuration error without a token and sends nothing (D-06, FOUND-03)', async () => {
    const { client } = await connectClient(childEnv({ baseUrl: fake.baseUrl }));
    const result = await client.callTool({ name: 'get_net_worth', arguments: {} });
    expect(result.isError).toBe(true);
    const text = textOf(result);
    expect(text).toContain('MONOBANK_TOKEN');
    expect(text).toContain('claude mcp add');
    expect(fake.seen).toHaveLength(0);
  });

  it('keeps stdout JSON-RPC only and the canary and PII off every channel (SEC-02, FOUND-02)', async () => {
    const token = canary();
    const raw = await runRawSession({
      env: childEnv({ token, baseUrl: fake.baseUrl }),
      messages: [
        initializeRequest(1),
        INITIALIZED_NOTIFICATION,
        toolsCallRequest(2, 'get_net_worth', {}),
        toolsCallRequest(3, 'get_net_worth', { includeJars: false }),
      ],
      waitForIds: [1, 2, 3],
    });
    assertStdoutIsJsonRpc(raw.stdout, 3);
    expect(raw.stdout).toContain('TOTAL: 94923.27 UAH (minor 9492327)');
    expect(raw.stdout).toContain('TOTAL: 84900.75 UAH (minor 8490075)');
    expect(raw.stdout).not.toContain(token);
    expect(raw.stderr).not.toContain(token);
    expect(raw.stdout).not.toMatch(LEAKS);
    expect(raw.stderr).not.toMatch(LEAKS);
  });

  it('keeps the canary and PII off every channel when rates are unavailable', async () => {
    fake.setRoute('/bank/currency', { status: 503, body: '{}' });
    const token = canary();
    const raw = await runRawSession({
      env: childEnv({ token, baseUrl: fake.baseUrl }),
      messages: [
        initializeRequest(1),
        INITIALIZED_NOTIFICATION,
        toolsCallRequest(2, 'get_net_worth', {}),
      ],
      waitForIds: [1, 2],
    });
    assertStdoutIsJsonRpc(raw.stdout, 2);
    expect(raw.stdout).toContain('TOTAL: not computed');
    expect(raw.stdout).not.toContain(token);
    expect(raw.stderr).not.toContain(token);
    expect(raw.stdout).not.toMatch(LEAKS);
    expect(raw.stderr).not.toMatch(LEAKS);
  });
});
