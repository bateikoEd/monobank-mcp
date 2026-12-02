import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// D-18: tests run against the built artifact; vitest globalSetup builds dist/ first.
const entry = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'),
) as { version: string };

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
    ]) {
      expect(instructions).toContain(fragment);
    }
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'get_client_info');
    expect(tool?.description).toContain('MONOBANK_TOKEN');
    expect(tool?.description).toContain('60 seconds');
  });
});
