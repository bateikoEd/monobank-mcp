import { Client } from '@modelcontextprotocol/client';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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

// D-22, D-27, D-28: the built artifact against a local fake Monobank server. Every scenario
// spawns its own process, so the 60 s cache is always fresh. The token is a made-up canary and
// every env goes through childEnv, so it can only ever reach the fake.
const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'),
) as { version: string };

// Every PII sentinel in the fixture, plus the managedClients TIN and balance.
const LEAKS = /sentinel|9876543210|314159265|3141592\.65/i;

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

describe('client info over stdio', () => {
  it('returns accounts and jars grouped per currency with a token (TOOL-02, NORM-01, NORM-04)', async () => {
    const token = canary();
    const { client } = await connectClient(childEnv({ token, baseUrl: fake.baseUrl }));
    const result = await client.callTool({ name: 'get_client_info', arguments: {} });
    expect(result.isError).not.toBe(true);
    const text = textOf(result);
    for (const line of [
      'ACCOUNTS (4)',
      '- id acc-uah-black-0001 | black | UAH | cashback UAH | balance 12345.67 (minor 1234567)',
      '- id acc-uah-white-0002 | white | UAH | cashback None | balance 42500.50 (minor 4250050) | creditLimit 50000.00 (minor 5000000) | ownFunds -7499.50 (minor -749950) [credit used]',
      '- id acc-usd-black-0003 | black | USD | cashback None | balance 1234.56 (minor 123456)',
      '- id acc-eur-fop-0004 | fop | EUR | cashback Miles | balance 500.00 (minor 50000)',
      'JARS (2)',
      '- id jar-uah-0001 | UAH | balance 10000.00 (minor 1000000) | goal 50000.00 (minor 5000000) | title "На тепловізор" | description "Monthly saving"',
      '- id jar-usd-0002 | USD | balance 0.50 (minor 50) | title "Travel"',
      '- UAH 14846.17 (minor 1484617)',
      '- USD 1235.06 (minor 123506)',
      '- EUR 500.00 (minor 50000)',
    ]) {
      expect(text).toContain(line);
    }
    // NORM-04: nothing is summed across currencies.
    expect(text.split('\n').filter((line) => /^total/i.test(line))).toEqual([]);
    const requests = fake.requestsTo('/personal/client-info');
    expect(requests).toHaveLength(1);
    expect(requests[0]?.headers['x-token']).toBe(token);
    expect(requests[0]?.headers['user-agent']).toBe(`monobank-mcp/${pkg.version}`);
  });

  it('sends the token only to /personal/client-info (D-01)', async () => {
    const token = canary();
    const { client } = await connectClient(childEnv({ token, baseUrl: fake.baseUrl }));
    expect((await client.callTool({ name: 'get_currency_rates', arguments: {} })).isError).not.toBe(
      true,
    );
    expect((await client.callTool({ name: 'get_client_info', arguments: {} })).isError).not.toBe(
      true,
    );
    const rates = fake.requestsTo('/bank/currency');
    expect(rates).toHaveLength(1);
    expect(rates[0]?.headers['x-token']).toBeUndefined();
    const info = fake.requestsTo('/personal/client-info');
    expect(info).toHaveLength(1);
    expect(info[0]?.headers['x-token']).toBe(token);
  });

  it('serves a second call within 60 seconds from the cache (D-19)', async () => {
    const { client } = await connectClient(childEnv({ token: canary(), baseUrl: fake.baseUrl }));
    const first = await client.callTool({ name: 'get_client_info', arguments: {} });
    const second = await client.callTool({ name: 'get_client_info', arguments: { refresh: true } });
    expect(first.isError).not.toBe(true);
    expect(second.isError).not.toBe(true);
    // The age text may round to 0 s, so the request count is the proof.
    expect(fake.requestsTo('/personal/client-info')).toHaveLength(1);
  });

  it('returns the configuration error without a token and sends nothing (D-06, FOUND-03)', async () => {
    const { client } = await connectClient(childEnv({ baseUrl: fake.baseUrl }));
    const result = await client.callTool({ name: 'get_client_info', arguments: {} });
    expect(result.isError).toBe(true);
    const text = textOf(result);
    expect(text).toContain('MONOBANK_TOKEN');
    expect(text).toContain('claude mcp add');
    expect(fake.seen).toHaveLength(0);
  });

  it('warns once that the base URL is overridden, naming only the host (D-03)', async () => {
    const token = canary();
    const { client, stderrText } = await connectClient(childEnv({ token, baseUrl: fake.baseUrl }));
    await client.callTool({ name: 'get_client_info', arguments: {} });
    const warnings = stderrText()
      .split('\n')
      .filter((line) => line.includes('MONOBANK_API_BASE_URL'));
    expect(warnings).toHaveLength(1);
    const host = new URL(fake.baseUrl).host;
    expect(warnings[0]).toContain(host);
    expect(warnings[0]).not.toContain(token);
    expect(stderrText()).not.toContain(token);
  });

  it('keeps PII and the canary off every channel (SEC-02, D-22, FOUND-02)', async () => {
    const token = canary();
    const raw = await runRawSession({
      env: childEnv({ token, baseUrl: fake.baseUrl }),
      messages: [
        initializeRequest(1),
        INITIALIZED_NOTIFICATION,
        toolsCallRequest(2, 'get_client_info', {}),
        toolsCallRequest(3, 'get_client_info', { refresh: true }),
      ],
      waitForIds: [1, 2, 3],
    });
    assertStdoutIsJsonRpc(raw.stdout, 3);
    expect(raw.stdout).toContain('ACCOUNTS (4)');
    expect(raw.stdout).not.toContain(token);
    expect(raw.stderr).not.toContain(token);
    expect(raw.stdout).not.toMatch(LEAKS);
    expect(raw.stderr).not.toMatch(LEAKS);
  });
});
