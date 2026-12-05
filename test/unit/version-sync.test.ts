import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SERVER_VERSION } from '../../src/server.js';

// Research Pitfall 7: serverInfo and the User-Agent report SERVER_VERSION, so it must equal the
// package.json version, and the release-please generic updater must be able to find and rewrite it.
// The updater replaces every semver-looking substring on a marker line, so that line may hold
// exactly one version literal.
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version: string;
};
const serverSource = readFileSync(new URL('../../src/server.ts', import.meta.url), 'utf8');
const declarationLines = serverSource
  .split('\n')
  .filter((line) => line.includes('SERVER_VERSION ='));
const SEMVER = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/g;

describe('version sync', () => {
  it('SERVER_VERSION equals the package.json version', () => {
    expect(SERVER_VERSION).toBe(pkg.version);
  });

  it('src/server.ts declares SERVER_VERSION on exactly one line', () => {
    expect(declarationLines).toHaveLength(1);
  });

  it('that line carries the release-please marker', () => {
    expect(declarationLines[0]).toContain('x-release-please-version');
  });

  it('that line holds exactly one version literal and it equals SERVER_VERSION', () => {
    expect(declarationLines[0]?.match(SEMVER)).toEqual([SERVER_VERSION]);
  });
});
