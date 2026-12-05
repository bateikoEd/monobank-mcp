import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../helpers/run-script.js';

// WR-08: this repository exists to handle a financial-data token, and developers keep it in .env
// style files. git decides what is ignored, so the test asks git (check-ignore) instead of reading
// .gitignore as text. The paths need not exist.
function ignored(path: string): boolean {
  const result = spawnSync('git', ['check-ignore', '-q', '--no-index', path], {
    cwd: ROOT,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
  });
  expect(result.status === 0 || result.status === 1, `git check-ignore failed for ${path}`).toBe(
    true,
  );
  return result.status === 0;
}

describe('.gitignore', () => {
  it.each([
    '.env',
    '.env.local',
    '.env.test',
    '.env.development',
    '.env.production.local',
    '.envrc',
    'sub/dir/.env.local',
  ])('ignores the token-bearing file %s', (path) => {
    expect(ignored(path)).toBe(true);
  });

  it('keeps a committed .env.example possible', () => {
    expect(ignored('.env.example')).toBe(false);
  });

  it('does not ignore ordinary source files (the check can answer no)', () => {
    expect(ignored('src/index.ts')).toBe(false);
    expect(ignored('package.json')).toBe(false);
  });
});
