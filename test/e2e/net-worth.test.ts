import { Client } from '@modelcontextprotocol/client';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { childEnv } from '../helpers/child-env.js';
import { startFakeMonobank, type FakeMonobank } from '../helpers/fake-monobank.js';
import { readFixture } from '../helpers/fetch-stub.js';
import { createServerTransport } from '../helpers/spawn.js';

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
});
