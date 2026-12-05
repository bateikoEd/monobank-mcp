import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runScript } from '../helpers/run-script.js';

// CR-01: pack-check must be able to check the exact tarball a release is about to publish, instead
// of packing a second one. These cases run the real script offline: every failure below happens
// before the clean install (which needs the registry), so they cost no network.
const work = mkdtempSync(join(tmpdir(), 'pack-check-test-'));
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

const REQUIRED_FILES: Record<string, string> = {
  'package.json': '{"name":"fixture","version":"0.0.0"}',
  'dist/index.js': '// fixture\n',
  LICENSE: 'MIT\n',
  'README.md': '# fixture\n',
  'SECURITY.md': '# security\n',
  'CHANGELOG.md': '# changelog\n',
};

/** Builds a gzip tarball with an npm-style package/ prefix from a map of paths to contents. */
function makeTarball(name: string, files: Record<string, string>): string {
  const tree = join(work, `${name}-tree`);
  for (const [path, text] of Object.entries(files)) {
    const target = join(tree, 'package', path);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, text);
  }
  const out = join(work, `${name}.tgz`);
  const result = spawnSync('tar', ['-czf', out, '-C', tree, 'package'], { encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
  return out;
}

describe('pack-check --tarball', () => {
  it('refuses a missing tarball with exit 2 and checks nothing else', () => {
    const result = runScript('scripts/pack-check.mjs', ['--tarball', join(work, 'nope.tgz')]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('does not exist');
  });

  it.each([
    [['--tarball']],
    [['--tarball', '--expected', 'x']],
    [['--tarball', 'a.tgz', '--tarball', 'b.tgz']],
    [['--unknown', 'x']],
  ])('refuses the arguments %j with usage and exit 2', (args) => {
    const result = runScript('scripts/pack-check.mjs', args);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('--tarball <file>');
  });

  it('applies the content policy to the named file and prints that file sha256', () => {
    const tarball = makeTarball('denied', { ...REQUIRED_FILES, '.env': 'SECRET=1\n' });
    const result = runScript('scripts/pack-check.mjs', ['--tarball', tarball]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unexpected tarball content');
    expect(result.stderr).toContain('denied path .env');
    const sha = createHash('sha256').update(readFileSync(tarball)).digest('hex');
    expect(result.stdout).toContain(`tarball sha256 ${sha}`);
  });

  it('reports a missing required path in the named file', () => {
    const rest = Object.fromEntries(
      Object.entries(REQUIRED_FILES).filter(([path]) => path !== 'dist/index.js'),
    );
    const tarball = makeTarball('incomplete', rest);
    const result = runScript('scripts/pack-check.mjs', ['--tarball', tarball]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('missing required path dist/index.js');
  });
});
