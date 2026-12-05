import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Phase 6 (D-17, D-18, research Pattern 3): server.json is the MCP Registry manifest. The registry
// compares its name with mcpName in the published tarball and with the OCI image label, and clients
// prompt for the declared environment variables. The OCI tag is deliberately not required to equal
// the package version here: release-please cannot bump it, and scripts/sync-server-json.mjs
// brings it in line right before each manual registry publish.
const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

interface EnvVar {
  name?: string;
  description?: string;
  isRequired?: boolean;
  isSecret?: boolean;
  format?: string;
}
interface Pkg {
  registryType?: string;
  identifier?: string;
  version?: string;
  runtimeHint?: string;
  registryBaseUrl?: string;
  fileSha256?: string;
  transport?: { type?: string };
  environmentVariables?: EnvVar[];
}
interface ServerJson {
  $schema?: string;
  name?: string;
  title?: string;
  description?: string;
  version?: string;
  repository?: { url?: string; source?: string };
  packages?: Pkg[];
}

const server = JSON.parse(read('server.json')) as ServerJson;
const pkg = JSON.parse(read('package.json')) as {
  name: string;
  version: string;
  mcpName: string;
  files: string[];
};

const NAME_PATTERN = /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/;
const OCI_IDENTIFIER =
  /^ghcr\.io\/bateikoed\/monobank-mcp:(?:\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?|latest)$/;

const npmEntry = server.packages?.[0];
const ociEntry = server.packages?.[1];

describe('server.json', () => {
  it('uses the 2025-12-11 registry schema', () => {
    expect(server.$schema).toBe(
      'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
    );
  });

  it('names the server exactly as mcpName, in the registry name pattern', () => {
    expect(server.name).toBe(pkg.mcpName);
    expect(server.name).toMatch(NAME_PATTERN);
  });

  it('has a title, a description of 1 to 100 characters, a repository and the package version', () => {
    expect(server.title).toBe('Monobank');
    const description = server.description ?? '';
    expect(description.length).toBeGreaterThanOrEqual(1);
    expect(description.length).toBeLessThanOrEqual(100);
    expect(server.repository).toEqual({
      url: 'https://github.com/bateikoEd/monobank-mcp',
      source: 'github',
    });
    expect(server.version).toBe(pkg.version);
  });

  it('lists exactly two packages, npm first (release-please bumps packages[0].version)', () => {
    expect(server.packages).toHaveLength(2);
    expect(npmEntry?.registryType).toBe('npm');
    expect(ociEntry?.registryType).toBe('oci');
  });

  it('describes the npm package with the published name and an exact version', () => {
    expect(npmEntry?.identifier).toBe(pkg.name);
    expect(npmEntry?.version).toBe(pkg.version);
    expect(npmEntry?.runtimeHint).toBe('npx');
    expect(npmEntry?.transport).toEqual({ type: 'stdio' });
  });

  it('describes the OCI image with the tag in the identifier and no version-like keys', () => {
    expect(ociEntry?.identifier).toMatch(OCI_IDENTIFIER);
    expect(ociEntry?.runtimeHint).toBe('docker');
    expect(ociEntry?.transport).toEqual({ type: 'stdio' });
    expect(ociEntry).not.toHaveProperty('version');
    expect(ociEntry).not.toHaveProperty('registryBaseUrl');
    expect(ociEntry).not.toHaveProperty('fileSha256');
  });

  it('declares MONOBANK_TOKEN as the only variable of each package, secret and required', () => {
    for (const entry of server.packages ?? []) {
      const variables = entry.environmentVariables ?? [];
      expect(variables).toHaveLength(1);
      const [token] = variables;
      expect(token?.name).toBe('MONOBANK_TOKEN');
      expect(token?.isSecret).toBe(true);
      expect(token?.isRequired).toBe(true);
      expect(token?.format).toBe('string');
      expect((token?.description ?? '').length).toBeGreaterThan(0);
    }
  });

  it('never exposes the test-only base-URL override', () => {
    expect(JSON.stringify(server)).not.toContain('MONOBANK_API_BASE_URL');
  });

  it('is not shipped in the npm tarball', () => {
    expect(pkg.files).not.toContain('server.json');
  });
});
