import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Phase 6 (D-01 to D-04, D-18): text invariants of the container image definition. They need no
// Docker, so they run in `npm test`; scripts/container-check.mjs asserts the same properties
// against a real image. The token must never be a build argument, an ENV or a COPY (D-02).
const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const pkg = JSON.parse(read('package.json')) as {
  name: string;
  mcpName: string;
  bin: Record<string, string>;
};

const raw = read('Dockerfile');

/** Logical instructions: comments dropped, backslash continuations joined. */
function instructions(text: string): string[] {
  const result: string[] = [];
  let current = '';
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (current === '' && (trimmed === '' || trimmed.startsWith('#'))) continue;
    if (current !== '' && trimmed.startsWith('#')) continue;
    if (trimmed.endsWith('\\')) {
      current += `${trimmed.slice(0, -1).trim()} `;
    } else {
      current += trimmed;
      result.push(current.trim());
      current = '';
    }
  }
  if (current !== '') result.push(current.trim());
  return result;
}

const all = instructions(raw);
const keyword = (line: string): string => line.split(/\s+/)[0]?.toUpperCase() ?? '';
const froms = all.filter((line) => keyword(line) === 'FROM');
const finalStageStart = all.lastIndexOf(froms[froms.length - 1] ?? '');
const finalStage = all.slice(finalStageStart);
const buildStage = all.slice(0, finalStageStart);

describe('Dockerfile and .dockerignore', () => {
  it('has exactly two FROM lines, both node:22-alpine, the first a build stage on the host platform', () => {
    expect(froms).toHaveLength(2);
    expect(froms[0]).toBe('FROM --platform=$BUILDPLATFORM node:22-alpine AS build');
    expect(froms[1]).toBe('FROM node:22-alpine');
  });

  it('declares no build argument, no syntax directive and never names the token', () => {
    expect(all.filter((line) => keyword(line) === 'ARG')).toEqual([]);
    expect(raw).not.toMatch(/^\s*#\s*syntax\s*=/im);
    for (const line of raw.split('\n')) expect(line).not.toContain('MONOBANK');
  });

  it('packs the npm tarball in the build stage', () => {
    expect(buildStage.some((line) => /\bnpm pack\b/.test(line))).toBe(true);
  });

  it('installs the tarball in the final stage from a bind mount of the build stage, production only', () => {
    const install = finalStage.find(
      (line) => keyword(line) === 'RUN' && /\bnpm install\b/.test(line),
    );
    expect(install).toBeDefined();
    expect(install).toContain('--omit=dev');
    expect(install).toMatch(/--mount=type=bind,from=build,source=\/out,target=\/out/);
    expect(
      all.some((line) => ['COPY', 'ADD'].includes(keyword(line)) && /\.tgz\b/.test(line)),
    ).toBe(false);
  });

  it('switches to USER node after the install and before ENTRYPOINT', () => {
    const indexOf = (predicate: (line: string) => boolean): number =>
      finalStage.findIndex(predicate);
    const install = indexOf((line) => keyword(line) === 'RUN' && /\bnpm install\b/.test(line));
    const user = indexOf((line) => line === 'USER node');
    const entrypoint = indexOf((line) => keyword(line) === 'ENTRYPOINT');
    expect(install).toBeGreaterThanOrEqual(0);
    expect(user).toBeGreaterThan(install);
    expect(entrypoint).toBeGreaterThan(user);
  });

  it('uses an exec-form node ENTRYPOINT on the installed bin and no CMD', () => {
    const entrypoints = all.filter((line) => keyword(line) === 'ENTRYPOINT');
    expect(entrypoints).toHaveLength(1);
    const parsed: unknown = JSON.parse((entrypoints[0] ?? '').replace(/^ENTRYPOINT\s+/i, ''));
    const bin = pkg.bin['monobank-mcp'] ?? '';
    expect(parsed).toEqual(['node', `/app/node_modules/${pkg.name}/${bin}`]);
    expect(all.filter((line) => keyword(line) === 'CMD')).toEqual([]);
  });

  it('labels the image with the registry name equal to mcpName', () => {
    const labels = all.filter((line) => keyword(line) === 'LABEL').join(' ');
    const match = /io\.modelcontextprotocol\.server\.name="([^"]*)"/.exec(labels);
    expect(match?.[1]).toBe(pkg.mcpName);
  });

  it('keeps .dockerignore an allowlist: * first, then exactly the ten build inputs', () => {
    const effective = read('.dockerignore')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'));
    expect(effective[0]).toBe('*');
    const rest = effective.slice(1);
    for (const line of rest) expect(line.startsWith('!')).toBe(true);
    expect(rest.map((line) => line.slice(1)).sort()).toEqual(
      [
        'CHANGELOG.md',
        'LICENSE',
        'README.md',
        'README.uk.md',
        'SECURITY.md',
        'package-lock.json',
        'package.json',
        'src',
        'tsconfig.build.json',
        'tsconfig.json',
      ].sort(),
    );
  });
});
