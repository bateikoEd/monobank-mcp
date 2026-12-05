import { describe, expect, it } from 'vitest';
import { parseYaml } from '../helpers/mini-yaml.js';

describe('mini-yaml (the subset the configuration tests rely on)', () => {
  it('parses maps, sequences of maps, flow lists, quotes and comments', () => {
    const parsed = parseYaml(
      [
        '# comment',
        'version: 2',
        'updates:',
        '  - package-ecosystem: npm # trailing',
        '    directory: /',
        '    groups:',
        '      dev:',
        '        patterns: ["*"]',
        '        exclude-patterns:',
        '          - "@scope/*"',
        '          - zod',
        '  - package-ecosystem: github-actions',
        '    directory: "/"',
      ].join('\n'),
    );
    expect(parsed).toEqual({
      version: '2',
      updates: [
        {
          'package-ecosystem': 'npm',
          directory: '/',
          groups: { dev: { patterns: ['*'], 'exclude-patterns': ['@scope/*', 'zod'] } },
        },
        { 'package-ecosystem': 'github-actions', directory: '/' },
      ],
    });
  });

  it('refuses what it does not understand instead of guessing', () => {
    expect(() => parseYaml('a: &anchor 1')).toThrow(/unsupported/);
    expect(() => parseYaml('a: 1\na: 2')).toThrow(/duplicate/);
    expect(() => parseYaml('a: 1\n   b: 2')).toThrow(/unexpected indent/);
  });
});
