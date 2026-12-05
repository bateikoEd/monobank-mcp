import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runScript } from '../helpers/run-script.js';

// WR-07: release-please bumps the two plain version fields of server.json but cannot reach the tag
// inside the OCI identifier, so scripts/sync-server-json.mjs is the only thing that keeps it right.
// These cases run the real script with --file against copies of server.json; the real file is never
// touched. Expected values come from the real package.json, so the cases hold on every release.
const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const pkg = JSON.parse(read('package.json')) as {
  version: string;
  scripts: Record<string, string>;
};
const base = JSON.parse(read('server.json')) as {
  name: string;
  version: string;
  packages: { registryType: string; identifier: string; version?: string }[];
};

const work = mkdtempSync(join(tmpdir(), 'sync-server-json-test-'));
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

let counter = 0;
/** Writes a server.json variant and returns its path. */
function fixture(change: (copy: typeof base) => void): string {
  const copy = JSON.parse(JSON.stringify(base)) as typeof base;
  change(copy);
  counter += 1;
  const file = join(work, `server-${String(counter)}.json`);
  writeFileSync(file, `${JSON.stringify(copy, null, 2)}\n`);
  return file;
}
const oci = (copy: typeof base) => {
  const entry = copy.packages.find((item) => item.registryType === 'oci');
  if (entry === undefined) throw new Error('the real server.json has no OCI entry');
  return entry;
};
const npmPackage = (copy: typeof base) => {
  const entry = copy.packages.find((item) => item.registryType === 'npm');
  if (entry === undefined) throw new Error('the real server.json has no npm entry');
  return entry;
};
const syncedFixture = (): string =>
  fixture((copy) => {
    copy.version = pkg.version;
    npmPackage(copy).version = pkg.version;
    oci(copy).identifier = `ghcr.io/bateikoed/monobank-mcp:${pkg.version}`;
  });
const staleFixture = (): string =>
  fixture((copy) => {
    copy.version = '0.0.1';
    npmPackage(copy).version = '0.0.1';
    oci(copy).identifier = 'ghcr.io/bateikoed/monobank-mcp:0.0.1';
  });

describe('scripts/sync-server-json.mjs', () => {
  it('is wired as npm scripts for the write and the check mode', () => {
    expect(pkg.scripts['sync-server-json']).toBe('node scripts/sync-server-json.mjs');
    expect(pkg.scripts['sync-server-json:check']).toBe('node scripts/sync-server-json.mjs --check');
  });

  it('--check passes on a manifest that matches package.json', () => {
    const result = runScript('scripts/sync-server-json.mjs', [
      '--check',
      '--file',
      syncedFixture(),
    ]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain(`in sync (${pkg.version})`);
  });

  it('--check names every stale field, exits 1 and writes nothing', () => {
    const file = staleFixture();
    const before = readFileSync(file, 'utf8');
    const result = runScript('scripts/sync-server-json.mjs', ['--check', '--file', file]);
    expect(result.status).toBe(1);
    for (const field of ['$.version', 'packages[npm].version', 'packages[oci].identifier']) {
      expect(result.stderr, field).toContain(field);
    }
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('--check fails on the OCI tag alone, the value release-please cannot bump', () => {
    const file = fixture((copy) => {
      copy.version = pkg.version;
      npmPackage(copy).version = pkg.version;
      oci(copy).identifier = 'ghcr.io/bateikoed/monobank-mcp:0.0.1';
    });
    const result = runScript('scripts/sync-server-json.mjs', ['--check', '--file', file]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('packages[oci].identifier');
    expect(result.stderr).not.toContain('$.version');
  });

  it('rewrites the three version values, then --check passes and a second run changes nothing', () => {
    const file = staleFixture();
    const written = runScript('scripts/sync-server-json.mjs', ['--file', file]);
    expect(written.status, written.stderr).toBe(0);
    const fixed = JSON.parse(readFileSync(file, 'utf8')) as typeof base;
    expect(fixed.version).toBe(pkg.version);
    expect(npmPackage(fixed).version).toBe(pkg.version);
    expect(oci(fixed).identifier).toBe(`ghcr.io/bateikoed/monobank-mcp:${pkg.version}`);
    expect(runScript('scripts/sync-server-json.mjs', ['--check', '--file', file]).status).toBe(0);
    const before = readFileSync(file, 'utf8');
    const again = runScript('scripts/sync-server-json.mjs', ['--file', file]);
    expect(again.status).toBe(0);
    expect(again.stdout).toContain('nothing to change');
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('never rewrites an identity mistake: a wrong name or npm identifier stays and exits 1', () => {
    const file = fixture((copy) => {
      copy.name = 'io.github.someone/else';
      copy.version = '0.0.1';
    });
    const result = runScript('scripts/sync-server-json.mjs', ['--file', file]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('not rewritten');
    const after = JSON.parse(readFileSync(file, 'utf8')) as typeof base;
    expect(after.name).toBe('io.github.someone/else');
    expect(after.version).toBe(pkg.version);
  });

  it.each([[['--bogus']], [['--file']], [['--file', join(tmpdir(), 'no-such-server.json')]]])(
    'exits 2 for the unusable arguments %j',
    (args) => {
      expect(runScript('scripts/sync-server-json.mjs', args).status).toBe(2);
    },
  );
});
