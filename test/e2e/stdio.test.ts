import { Client } from '@modelcontextprotocol/client';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { childEnv } from '../helpers/child-env.js';
import { startFakeMonobank } from '../helpers/fake-monobank.js';
import { readFixture } from '../helpers/fetch-stub.js';
import {
  INITIALIZED_NOTIFICATION,
  assertStdoutIsJsonRpc,
  initializeRequest,
  toolsCallRequest,
  toolsListRequest,
} from '../helpers/json-rpc.js';
import { createServerTransport, runNodeScript, runRawSession } from '../helpers/spawn.js';

// D-18: tests run against the built artifact; vitest globalSetup builds dist/ first.
const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'),
) as { version: string };

// Every PII sentinel in the client-info fixture, plus the managedClients TIN and balance.
const LEAKS = /sentinel|9876543210|314159265|3141592\.65/i;

interface ConnectOptions {
  env?: Record<string, string>;
  negotiation?: 'legacy' | 'modern';
}

interface Connected {
  client: Client;
  stderrText: () => string;
  close: () => Promise<void>;
}

const open: Connected[] = [];

async function connectClient(options: ConnectOptions = {}): Promise<Connected> {
  const { env = {}, negotiation = 'legacy' } = options;
  // An explicit env object always, so the developer's own MONOBANK_TOKEN never reaches the child.
  const transport = createServerTransport(env);
  let stderr = '';
  transport.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
  });
  const client =
    negotiation === 'modern'
      ? new Client(
          { name: 'monobank-mcp-e2e', version: '0' },
          { versionNegotiation: { mode: 'auto' } },
        )
      : new Client({ name: 'monobank-mcp-e2e', version: '0' });
  await client.connect(transport);
  const connected: Connected = {
    client,
    stderrText: () => stderr,
    close: () => client.close(),
  };
  open.push(connected);
  return connected;
}

afterEach(async () => {
  await Promise.all(open.splice(0).map((c) => c.close()));
});

describe('handshake', () => {
  it.each(['legacy', 'modern'] as const)(
    'completes the %s era handshake and lists get_client_info',
    async (negotiation) => {
      const { client } = await connectClient({ negotiation });
      const version = client.getServerVersion();
      expect(version?.name).toBe('monobank-mcp');
      expect(version?.version).toBe(pkg.version);
      expect(client.getProtocolEra()).toBe(negotiation);
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toContain('get_client_info');
    },
  );

  it('starts without MONOBANK_TOKEN, warns once on stderr and still serves the handshake', async () => {
    const { client, stderrText } = await connectClient();
    await client.listTools();
    const warnings = stderrText()
      .split('\n')
      .filter((line) => line.includes('MONOBANK_TOKEN is not set'));
    expect(warnings).toHaveLength(1);
  });
});

describe('tools/list', () => {
  it('gives every tool readOnlyHint and an object schema with described properties', async () => {
    const { client } = await connectClient();
    const { tools } = await client.listTools();
    expect(tools.length).toBeGreaterThan(0);
    let propertyCount = 0;
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint, `${tool.name} readOnlyHint`).toBe(true);
      expect(tool.inputSchema.type, `${tool.name} schema type`).toBe('object');
      const properties = (tool.inputSchema.properties ?? {}) as Record<
        string,
        { description?: unknown }
      >;
      for (const [name, schema] of Object.entries(properties)) {
        propertyCount += 1;
        expect(typeof schema.description, `${tool.name}.${name} description`).toBe('string');
        expect(
          (schema.description as string).length,
          `${tool.name}.${name} description`,
        ).toBeGreaterThan(0);
      }
    }
    expect(propertyCount).toBeGreaterThanOrEqual(1);
  });
});

describe('instructions', () => {
  it('states read-only access, the token prerequisite and the documented limits', async () => {
    const { client } = await connectClient();
    const instructions = client.getInstructions() ?? '';
    for (const fragment of [
      'Read-only',
      'MONOBANK_TOKEN',
      '1 request per 60 seconds',
      'Documented',
      'retryAfterSeconds',
      'get_currency_rates',
      'without MONOBANK_TOKEN',
      'at most every 5 minutes',
      '300 seconds',
      'get_statement',
      'get_client_info',
      '31 days',
      '500',
      'nextTo',
    ]) {
      expect(instructions).toContain(fragment);
    }
    // Research Pitfall 1: the rates cadence is not a documented request limit.
    expect(instructions).not.toContain('1 request per 300');
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'get_client_info');
    expect(tool?.description).toContain('MONOBANK_TOKEN');
    expect(tool?.description).toContain('60 seconds');
    const rates = tools.find((t) => t.name === 'get_currency_rates');
    expect(rates?.description).toContain('without MONOBANK_TOKEN');
    const statement = tools.find((t) => t.name === 'get_statement');
    expect(statement?.description).toContain('MONOBANK_TOKEN');
    expect(statement?.description).toContain('60 seconds');
  });
});

describe('stdout', () => {
  it('carries only JSON-RPC lines on the no-token startup path (FOUND-02, D-18)', async () => {
    const { stdout } = await runRawSession({
      env: {},
      messages: [
        initializeRequest(1),
        INITIALIZED_NOTIFICATION,
        toolsListRequest(2),
        toolsCallRequest(3, 'get_client_info', {}),
      ],
      waitForIds: [1, 2, 3],
    });
    const messages = assertStdoutIsJsonRpc(stdout, 3);
    const ids = messages.map((m) => m.id);
    expect(ids).toEqual(expect.arrayContaining([1, 2, 3]));
  });

  it('negative control: the checker throws on a script that prints a non-JSON line', async () => {
    const fixture = fileURLToPath(new URL('../fixtures/not-json.mjs', import.meta.url));
    const { stdout, exitCode } = await runNodeScript(fixture);
    expect(exitCode).toBe(0);
    expect(() => assertStdoutIsJsonRpc(stdout, 1)).toThrow(/not JSON/);
  });
});

describe('stdin close', () => {
  it('exits 0 within 2 seconds after stdin closes (D-09)', async () => {
    const { exitCode, exitMs } = await runRawSession({
      env: {},
      messages: [initializeRequest(1)],
      waitForIds: [1],
    });
    expect(exitCode).toBe(0);
    expect(exitMs).toBeGreaterThanOrEqual(0);
    expect(exitMs).toBeLessThan(2000);
  });
});

describe('no token', () => {
  it('returns an actionable isError result and warns on stderr (FOUND-03, D-06)', async () => {
    const { client, stderrText } = await connectClient({ env: {} });
    const result = await client.callTool({ name: 'get_client_info', arguments: {} });
    expect(result.isError).toBe(true);
    const text = JSON.stringify(result.content);
    for (const fragment of [
      'MONOBANK_TOKEN',
      'claude_desktop_config.json',
      '\\"env\\"',
      'claude mcp add',
      "-e 'MONOBANK_TOKEN=${MONOBANK_TOKEN}'",
    ]) {
      expect(text).toContain(fragment);
    }
    expect(text).not.toContain('<your token>');
    await vi.waitFor(() => {
      expect(stderrText()).toContain('[monobank-mcp] warn:');
      expect(stderrText()).toContain('MONOBANK_TOKEN is not set');
    });
  });
});

describe('canary', () => {
  it('never appears on any output channel (SEC-01, D-12)', async () => {
    const CANARY = `canary-${randomUUID()}`;
    // F-9: the token only ever reaches a local fake, through the guarded env builder.
    const fake = await startFakeMonobank({
      status: 200,
      body: readFixture('ok-multi-currency.json', 'client-info'),
    });
    try {
      const env = childEnv({ token: CANARY, baseUrl: fake.baseUrl });
      const collected = new Map<string, string>();

      // (a) SDK client session.
      const { client, stderrText } = await connectClient({ env });
      collected.set('instructions', client.getInstructions() ?? '');
      collected.set('tool list', JSON.stringify(await client.listTools()));

      const withToken = await client.callTool({ name: 'get_client_info', arguments: {} });
      expect(withToken.isError).not.toBe(true);
      // Proves the token-present path actually ran, against the local fake.
      const withTokenText = JSON.stringify(withToken.content);
      expect(withTokenText).toContain('ACCOUNTS (4)');
      expect(withTokenText).toContain('- UAH 14846.17 (minor 1484617)');
      collected.set('token-present result', JSON.stringify(withToken));

      const invalid = await client.callTool({
        name: 'get_client_info',
        arguments: { refresh: 'yes' },
      });
      expect(invalid.isError).toBe(true);
      collected.set('invalid-arguments result', JSON.stringify(invalid));

      // Research Pitfall 7: an unknown tool is a protocol error, so the call rejects.
      let rejection = '';
      await expect(
        client.callTool({ name: 'no_such_tool', arguments: {} }).catch((error: unknown) => {
          rejection = error instanceof Error ? error.message : String(error);
          throw error;
        }),
      ).rejects.toBeDefined();
      collected.set('unknown-tool rejection', rejection);
      collected.set('client stderr', stderrText());

      // (b) Raw session: stdout and stderr bytes exactly as the server wrote them.
      const raw = await runRawSession({
        env,
        messages: [
          initializeRequest(1),
          INITIALIZED_NOTIFICATION,
          toolsListRequest(2),
          toolsCallRequest(3, 'get_client_info', {}),
          toolsCallRequest(4, 'get_client_info', { refresh: 'yes' }),
          toolsCallRequest(5, 'no_such_tool', {}),
        ],
        waitForIds: [1, 2, 3, 4, 5],
      });
      assertStdoutIsJsonRpc(raw.stdout, 5);
      collected.set('raw stdout', raw.stdout);
      collected.set('raw stderr', raw.stderr);

      // The token reached only the fake, once per session, and only on the client-info path.
      expect(fake.seen).toHaveLength(2);
      for (const request of fake.seen) {
        expect(request.url).toBe('/personal/client-info');
        expect(request.headers['x-token']).toBe(CANARY);
      }

      // Guard against a vacuous pass: every channel must have produced something.
      expect(rejection.length).toBeGreaterThan(0);
      for (const [channel, value] of collected) {
        expect(value, `${channel} must be inspected, not empty`).not.toBe('');
        expect(value, `${channel} must not contain the canary`).not.toContain(CANARY);
        expect(value, `${channel} must not contain PII`).not.toMatch(LEAKS);
      }
    } finally {
      await fake.close();
    }
  });
});
