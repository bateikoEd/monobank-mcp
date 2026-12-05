import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Phase 6 (D-17, D-18, research Pattern 3): server.json is the MCP Registry manifest. The registry
// compares its name with mcpName in the published tarball and with the OCI image label, and clients
// prompt for the declared environment variables. The OCI tag cannot be required to equal the package
// version in this file: release-please bumps package.json in the release commit but cannot reach the
// tag, and npm test runs on that commit before the sync can happen, so an equality test would burn
// every release. Instead it may never be ahead of the package version (an image that does not exist
// yet), and the exact match is enforced where a lag is harmless: `npm run sync-server-json:check`
// fails every pull request until scripts/sync-server-json.mjs has run (see ci.yml and
// sync-server-json.test.ts).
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

/** True when version `a` is strictly newer than `b` (major.minor.patch only; a pre-release counts as equal). */
function isNewer(a: string, b: string): boolean {
  const parts = (version: string): number[] => version.split('-')[0]?.split('.').map(Number) ?? [];
  const [left, right] = [parts(a), parts(b)];
  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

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
    const tag = (ociEntry?.identifier ?? '').split(':').at(-1) ?? '';
    // Never an image that is newer than the package: it would not have been published yet.
    if (tag !== 'latest') expect(isNewer(tag, pkg.version), `${tag} vs ${pkg.version}`).toBe(false);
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

  it('orders versions as the OCI tag guard needs (the guard can fail)', () => {
    expect(isNewer('0.2.0', '0.1.9')).toBe(true);
    expect(isNewer('1.0.0', '0.9.9')).toBe(true);
    expect(isNewer('0.1.4', '0.1.3')).toBe(true);
    expect(isNewer('0.1.3', '0.1.3')).toBe(false);
    expect(isNewer('0.1.2', '0.1.3')).toBe(false);
  });

  it('is not shipped in the npm tarball', () => {
    expect(pkg.files).not.toContain('server.json');
  });
});
