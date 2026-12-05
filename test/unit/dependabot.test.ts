import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseYaml, type YamlValue } from '../helpers/mini-yaml.js';

// WR-09: every action is pinned to a full SHA, which nothing refreshes unless Dependabot does, and
// the dev dependencies would otherwise each open their own PR. This test reads the real
// .github/dependabot.yml as data and checks the policy against the real package.json.
const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

interface Group {
  'dependency-type'?: string;
  patterns?: string[];
  'exclude-patterns'?: string[];
}
interface Update {
  'package-ecosystem'?: string;
  directory?: string;
  schedule?: { interval?: string };
  'commit-message'?: { prefix?: string };
  groups?: Record<string, Group>;
}

const parsed = parseYaml(read('.github/dependabot.yml')) as unknown as {
  version?: string;
  updates?: Update[];
};
const updates = parsed.updates ?? [];
const pkg = JSON.parse(read('package.json')) as {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};

const byEcosystem = (name: string): Update | undefined =>
  updates.find((update) => update['package-ecosystem'] === name);

/** Dependabot pattern matching for the cases used here: `*`, `prefix*` and exact names. */
function matches(pattern: string, name: string): boolean {
  if (pattern === '*') return true;
  if (pattern.endsWith('*')) return name.startsWith(pattern.slice(0, -1));
  return pattern === name;
}

function groupOf(update: Update, name: string, development: boolean): string | undefined {
  return Object.entries(update.groups ?? {}).find(([, group]) => {
    if (group['dependency-type'] === 'development' && !development) return false;
    if (group['dependency-type'] === 'production' && development) return false;
    const included = (group.patterns ?? []).some((pattern) => matches(pattern, name));
    const excluded = (group['exclude-patterns'] ?? []).some((pattern) => matches(pattern, name));
    return included && !excluded;
  })?.[0];
}

describe('.github/dependabot.yml', () => {
  it('is version 2 and covers exactly the github-actions and npm ecosystems at the root', () => {
    expect(parsed.version).toBe('2');
    expect(updates.map((update) => update['package-ecosystem']).sort()).toEqual([
      'github-actions',
      'npm',
    ]);
    for (const update of updates) {
      expect(update.directory, update['package-ecosystem']).toBe('/');
      expect(update.schedule?.interval, update['package-ecosystem']).toMatch(
        /^(?:daily|weekly|monthly)$/,
      );
    }
  });

  it('uses conventional commit prefixes so release-please reads the bot commits', () => {
    for (const update of updates) {
      expect(update['commit-message']?.prefix, update['package-ecosystem']).toMatch(
        /^(?:chore|build|ci|fix)\(.+\)$/,
      );
    }
  });

  it('groups the development dependencies', () => {
    const npm = byEcosystem('npm');
    expect(npm).toBeDefined();
    const dev = Object.entries(pkg.devDependencies).filter(
      ([name]) => !name.startsWith('@modelcontextprotocol/'),
    );
    expect(dev.length).toBeGreaterThan(0);
    for (const [name] of dev) {
      expect(groupOf(npm ?? {}, name, true), name).toBe('dev-dependencies');
    }
  });

  it('keeps @modelcontextprotocol/* and zod ungrouped, whichever section lists them', () => {
    const npm = byEcosystem('npm');
    const protocol = [
      ...Object.keys(pkg.dependencies).map((name) => [name, false] as const),
      ...Object.keys(pkg.devDependencies).map((name) => [name, true] as const),
    ].filter(([name]) => name.startsWith('@modelcontextprotocol/') || name === 'zod');
    expect(protocol.map(([name]) => name)).toEqual(
      expect.arrayContaining([
        '@modelcontextprotocol/server',
        '@modelcontextprotocol/client',
        'zod',
      ]),
    );
    for (const [name, development] of protocol) {
      expect(groupOf(npm ?? {}, name, development), name).toBeUndefined();
    }
  });

  it('puts the github-actions updates in one group', () => {
    const actions = byEcosystem('github-actions');
    expect(Object.keys(actions?.groups ?? {})).toEqual(['github-actions']);
    expect(groupOf(actions ?? {}, 'actions/checkout', false)).toBe('github-actions');
  });

  it('the grouping helper tells grouped from ungrouped (the checks can fail)', () => {
    const update: Update = {
      groups: {
        g: { 'dependency-type': 'development', patterns: ['*'], 'exclude-patterns': ['zod'] },
      },
    };
    expect(groupOf(update, 'eslint', true)).toBe('g');
    expect(groupOf(update, 'zod', true)).toBeUndefined();
    expect(groupOf(update, 'eslint', false)).toBeUndefined();
  });

  it('parses as the expected shape (the YAML subset parser did not skip content)', () => {
    const value: YamlValue = parseYaml(read('.github/dependabot.yml'));
    expect(JSON.stringify(value)).toContain('exclude-patterns');
  });
});
