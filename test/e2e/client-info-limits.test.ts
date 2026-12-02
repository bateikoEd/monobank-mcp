import { Client } from '@modelcontextprotocol/client';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { childEnv } from '../helpers/child-env.js';
import { startFakeMonobank, type FakeMonobank } from '../helpers/fake-monobank.js';
import { readFixture } from '../helpers/fetch-stub.js';
import { createServerTransport } from '../helpers/spawn.js';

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
