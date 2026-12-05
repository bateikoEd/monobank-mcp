import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Plan 06-06 (D-08, D-16, research Pattern 5): release-please owns the version after 0.1.0. This file
// proves the config is the one that was decided, that one version is spelled the same in every file
// release-please touches, and (by simulating release-please's generic and JSON updaters on
// in-memory copies) that a bump reaches every one of them and nothing else. The versions are read
// from the files, never pinned here: npm test runs on every future release commit.
const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

interface ExtraFile {
  type: string;
  path: string;
  jsonpath?: string;
}
interface Config {
  $schema?: string;
  'release-type'?: string;
  'include-component-in-tag'?: boolean;
  'bump-minor-pre-major'?: boolean;
  packages?: Record<string, { 'extra-files'?: ExtraFile[] } | undefined>;
}

const config = JSON.parse(read('release-please-config.json')) as Config;
const manifest = JSON.parse(read('.release-please-manifest.json')) as Record<string, string>;
const pkg = JSON.parse(read('package.json')) as { version: string };
const lock = JSON.parse(read('package-lock.json')) as {
  version: string;
  packages: Record<string, { version?: string } | undefined>;
};
const serverJson = JSON.parse(read('server.json')) as {
  version: string;
  packages: { registryType: string; identifier: string; version?: string }[];
};
const extraFiles = config.packages?.['.']?.['extra-files'] ?? [];

// release-please's generic updater matches a semver-looking token; this is the same shape.
const SEMVER = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?/g;
const VERSION_MARKER = 'x-release-please-version';
const START_MARKER = 'x-release-please-start-version';
const END_MARKER = 'x-release-please-end';

/** Indexes of the lines the generic updater may rewrite: marker lines and block interiors. */
function markerScope(lines: string[]): Set<number> {
  const scope = new Set<number>();
  let inBlock = false;
  lines.forEach((line, index) => {
    if (inBlock) {
      if (line.includes(END_MARKER)) inBlock = false;
      else scope.add(index);
    } else if (line.includes(START_MARKER)) {
      inBlock = true;
    } else if (line.includes(VERSION_MARKER)) {
      scope.add(index);
    }
  });
  return scope;
}

function bumpGeneric(text: string, nextVersion: string): string {
  const lines = text.split('\n');
  const scope = markerScope(lines);
  return lines
    .map((line, index) => (scope.has(index) ? line.replace(SEMVER, nextVersion) : line))
    .join('\n');
}

/** A simple dotted jsonpath with optional indexes: `$.version`, `$.packages[0].version`. */
function pathSegments(jsonpath: string): (string | number)[] {
  expect(jsonpath.startsWith('$.'), jsonpath).toBe(true);
  return jsonpath
    .slice(2)
    .split('.')
    .flatMap((part) => {
      const match = /^([A-Za-z0-9_-]+)((?:\[\d+\])*)$/.exec(part);
      if (match === null) throw new Error(`unsupported jsonpath segment: ${part}`);
      const indexes = [...(match[2] ?? '').matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
      return [match[1] ?? '', ...indexes];
    });
}

function bumpJson(text: string, jsonpath: string, nextVersion: string): string {
  const root = JSON.parse(text) as unknown;
  const segments = pathSegments(jsonpath);
  let node = root as Record<string | number, unknown>;
  for (const segment of segments.slice(0, -1)) {
    node = node[segment] as Record<string | number, unknown>;
  }
  const last = segments.at(-1);
  if (last === undefined) throw new Error('empty jsonpath');
  node[last] = nextVersion;
  return JSON.stringify(root, null, 2) + '\n';
}

/** Applies one extra-files entry to an in-memory copy of the file, as release-please would. */
function simulateBump(text: string, kind: string, jsonpath: string | undefined, next: string) {
  if (kind === 'generic') return bumpGeneric(text, next);
  if (kind === 'json' && jsonpath !== undefined) return bumpJson(text, jsonpath, next);
  throw new Error(`unsupported extra-files type: ${kind}`);
}

function versionsInScope(path: string): string[] {
  const lines = read(path).split('\n');
  const scope = markerScope(lines);
  return lines.flatMap((line, index) => (scope.has(index) ? (line.match(SEMVER) ?? []) : []));
}

describe('release configuration', () => {
  it('is a manifest-mode node config for the root package with plain vX.Y.Z tags', () => {
    expect(config.$schema).toBe(
      'https://raw.githubusercontent.com/googleapis/release-please/main/schemas/config.json',
    );
    expect(config['release-type']).toBe('node');
    expect(config['include-component-in-tag']).toBe(false);
    expect(config['bump-minor-pre-major']).toBe(true);
    expect(Object.keys(config.packages ?? {})).toEqual(['.']);
  });

  it('bumps exactly the source marker, both READMEs and the two plain server.json versions', () => {
    expect(extraFiles).toEqual([
      { type: 'generic', path: 'src/server.ts' },
      { type: 'generic', path: 'README.md' },
      { type: 'generic', path: 'README.uk.md' },
      { type: 'json', path: 'server.json', jsonpath: '$.version' },
      { type: 'json', path: 'server.json', jsonpath: '$.packages[0].version' },
    ]);
  });

  it('keeps the manifest equal to the package.json version', () => {
    expect(manifest).toEqual({ '.': pkg.version });
  });

  it('never touches the Dockerfile or .dockerignore (the image takes its version from the tarball)', () => {
    const paths = extraFiles.map((entry) => entry.path);
    expect(paths).not.toContain('Dockerfile');
    expect(paths).not.toContain('.dockerignore');
  });
});

describe('one version across every file release-please touches', () => {
  it('agrees in package.json, the lockfile root and packages[""]', () => {
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages['']?.version).toBe(pkg.version);
  });

  it('agrees in the SERVER_VERSION marker line and the version marker blocks of both READMEs', () => {
    expect(versionsInScope('src/server.ts')).toEqual([pkg.version]);
    for (const path of ['README.md', 'README.uk.md']) {
      const found = versionsInScope(path);
      expect(found.length, path).toBeGreaterThan(0);
      expect(
        found.filter((version) => version !== pkg.version),
        path,
      ).toEqual([]);
    }
  });

  it('agrees in server.json: the top-level and the npm entry (the OCI tag is synced separately)', () => {
    expect(serverJson.version).toBe(pkg.version);
    expect(serverJson.packages[0]?.registryType).toBe('npm');
    expect(serverJson.packages[0]?.version).toBe(pkg.version);
    expect(serverJson.packages[1]?.registryType).toBe('oci');
    expect(serverJson.packages[1]?.version).toBeUndefined();
  });

  it('agrees with the first CHANGELOG version heading', () => {
    const heading = /^## \[?v?(\d+\.\d+\.\d+)/m.exec(read('CHANGELOG.md'));
    expect(heading?.[1]).toBe(pkg.version);
  });
});

describe('bump simulation (release-please generic and JSON updaters)', () => {
  const NEXT = '9.9.9';

  it('changes every extra-file and leaves no stale version behind', () => {
    for (const entry of extraFiles) {
      const before = read(entry.path);
      const after = simulateBump(before, entry.type, entry.jsonpath, NEXT);
      expect(after, `${entry.path} ${entry.jsonpath ?? ''}`).not.toBe(before);
    }
  });

  it('rewrites the SERVER_VERSION line and nothing else in src/server.ts', () => {
    const before = read('src/server.ts');
    const after = simulateBump(before, 'generic', undefined, NEXT);
    const changed = before
      .split('\n')
      .map((line, index) => [line, after.split('\n')[index] ?? ''] as const)
      .filter(([a, b]) => a !== b);
    expect(changed).toEqual([
      [
        `export const SERVER_VERSION = '${pkg.version}'; // ${VERSION_MARKER}`,
        `export const SERVER_VERSION = '${NEXT}'; // ${VERSION_MARKER}`,
      ],
    ]);
  });

  it.each(['README.md', 'README.uk.md'])(
    'rewrites every pin in %s and no line outside a marker block',
    (path) => {
      const before = read(path);
      const after = simulateBump(before, 'generic', undefined, NEXT);
      const beforeLines = before.split('\n');
      const afterLines = after.split('\n');
      const scope = markerScope(beforeLines);
      expect(afterLines).toHaveLength(beforeLines.length);
      beforeLines.forEach((line, index) => {
        if (!scope.has(index)) expect(afterLines[index], `${path}:${String(index + 1)}`).toBe(line);
      });
      const pins = afterLines.filter((line) => line.includes(`@bateikoed/monobank-mcp@${NEXT}`));
      expect(pins.length).toBeGreaterThan(0);
      expect(after).not.toContain(`@bateikoed/monobank-mcp@${pkg.version}`);
      expect(after).not.toContain(`monobank-mcp@${pkg.version}`);
    },
  );

  it('sets server.json $.version and $.packages[0].version and leaves the OCI identifier alone', () => {
    let text = read('server.json');
    text = simulateBump(text, 'json', '$.version', NEXT);
    text = simulateBump(text, 'json', '$.packages[0].version', NEXT);
    const after = JSON.parse(text) as typeof serverJson;
    expect(after.version).toBe(NEXT);
    expect(after.packages[0]?.version).toBe(NEXT);
    expect(after.packages[1]).toEqual(serverJson.packages[1]);
    expect({ ...after, version: serverJson.version, packages: [] }).toEqual({
      ...serverJson,
      packages: [],
    });
  });

  it('keeps server.json byte-stable under re-serialisation, so a bump changes only the version values', () => {
    const text = read('server.json');
    expect(JSON.stringify(JSON.parse(text), null, 2) + '\n').toBe(text);
  });

  it('refuses an updater type it does not simulate (the simulation cannot pass vacuously)', () => {
    expect(() => simulateBump('{}', 'xml', undefined, NEXT)).toThrow(/unsupported/);
  });
});
