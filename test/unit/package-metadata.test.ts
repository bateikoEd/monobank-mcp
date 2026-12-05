import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Phase 6 (D-12, D-16, D-17): the identifiers and legal files that npm, the MCP Registry and the
// container image all compare against. The tarball policy itself lives in
// scripts/package-policy.mjs and is exercised by `npm run pack-check`, because that module has no
// type declarations to import from TypeScript.
const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const pkg = JSON.parse(read('package.json')) as {
  name?: string;
  version?: string;
  private?: boolean;
  keywords?: string[];
  homepage?: string;
  bugs?: { url?: string };
  repository?: { type?: string; url?: string };
  publishConfig?: { access?: string };
  scripts?: Record<string, string>;
  license?: string;
  mcpName?: string;
  files?: string[];
  bin?: Record<string, string>;
  engines?: Record<string, string>;
};

// A non-space run, an at sign, then a domain with a dot.
const EMAIL = /\S+@\S+\.\S+/;
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const lock = JSON.parse(read('package-lock.json')) as {
  version?: string;
  packages?: Record<string, { version?: string }>;
};

describe('package metadata', () => {
  it('declares the MIT license', () => {
    expect(pkg.license).toBe('MIT');
  });

  it('declares the exact mcpName casing the MCP Registry compares', () => {
    expect(pkg.mcpName).toBe('io.github.bateikoEd/monobank-mcp');
  });

  it('lists the files that ship in the tarball', () => {
    expect(pkg.files).toEqual(['dist', 'LICENSE', 'README.md', 'SECURITY.md', 'CHANGELOG.md']);
  });

  it('keeps the bin entry and the engines range', () => {
    expect(pkg.bin).toEqual({ 'monobank-mcp': 'dist/index.js' });
    expect(pkg.engines).toEqual({ node: '>=22' });
  });

  // Phase 6 (D-08, D-09, research Pattern 1, A10): the metadata the manual first publish and the
  // later OIDC provenance publish read. No assertion pins the literal version, because
  // release-please bumps it on every release and the release workflow runs npm test on that commit.
  describe('publish metadata', () => {
    it('is publishable: no private flag and a scoped public package', () => {
      expect('private' in pkg).toBe(false);
      expect(pkg.name).toBe('@bateikoed/monobank-mcp');
      expect(pkg.publishConfig).toEqual({ access: 'public' });
    });

    it('has a semver version that package-lock.json repeats in both places', () => {
      expect(pkg.version).toMatch(SEMVER);
      expect(lock.version).toBe(pkg.version);
      expect(lock.packages?.['']?.version).toBe(pkg.version);
    });

    it('points repository, homepage and bugs at the exact GitHub casing provenance compares', () => {
      expect(pkg.repository).toEqual({
        type: 'git',
        url: 'git+https://github.com/bateikoEd/monobank-mcp.git',
      });
      expect(pkg.homepage).toBe('https://github.com/bateikoEd/monobank-mcp#readme');
      expect(pkg.bugs).toEqual({ url: 'https://github.com/bateikoEd/monobank-mcp/issues' });
    });

    it('carries the discovery keywords', () => {
      expect(pkg.keywords).toEqual(
        expect.arrayContaining(['mcp', 'model-context-protocol', 'monobank', 'claude']),
      );
    });

    it('rebuilds dist before a manual publish and keeps the scripts the workflow guard asserts', () => {
      expect(pkg.scripts?.prepublishOnly).toBe('npm run build');
      expect(pkg.scripts?.smoke).toBe('node scripts/smoke.mjs');
      expect(pkg.scripts?.['pack-check']).toBe('node scripts/pack-check.mjs');
    });
  });

  describe('LICENSE', () => {
    const license = read('LICENSE');
    const lines = license.split('\n');

    it('starts with the MIT License heading', () => {
      expect(lines[0]).toBe('MIT License');
    });

    it('has exactly one copyright line with a 2026 year and a holder that is not an email', () => {
      const copyright = lines.filter((line) => line.startsWith('Copyright (c) 2026 '));
      expect(copyright).toHaveLength(1);
      const holder = (copyright[0] ?? '').slice('Copyright (c) 2026 '.length).trim();
      expect(holder.length).toBeGreaterThan(0);
      expect(holder).not.toContain('@');
    });

    it('contains the MIT permission sentence and the AS IS disclaimer', () => {
      expect(license).toContain(
        'Permission is hereby granted, free of charge, to any person obtaining a copy',
      );
      expect(license).toContain('THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND');
    });
  });

  describe('SECURITY.md', () => {
    const security = read('SECURITY.md');

    it('points to GitHub private vulnerability reporting', () => {
      expect(security).toContain(
        'https://github.com/bateikoEd/monobank-mcp/security/advisories/new',
      );
    });

    it('publishes no email address', () => {
      expect(security).not.toMatch(EMAIL);
    });

    it('states the token model by naming MONOBANK_TOKEN', () => {
      expect(security).toContain('MONOBANK_TOKEN');
    });

    it('makes no provenance claim about 0.1.0 (the manual first publish has none)', () => {
      const offending = security
        .split('\n')
        .filter((line) => /provenance/i.test(line) && line.includes('0.1.0'));
      expect(offending).toEqual([]);
    });
  });

  describe('CHANGELOG.md', () => {
    const changelog = read('CHANGELOG.md');
    const versionHeadings = changelog.split('\n').filter((line) => /^##\s+v?[\d[]/.test(line));

    it('starts with the Changelog title', () => {
      expect(changelog.split('\n')[0]).toBe('# Changelog');
    });

    it('keeps the 0.1.0 seed as the oldest version section, which release-please prepends to', () => {
      expect(versionHeadings.at(-1)).toBe('## 0.1.0');
    });
  });

  describe('.prettierignore', () => {
    it('leaves CHANGELOG.md to release-please', () => {
      expect(read('.prettierignore').split('\n')).toContain('CHANGELOG.md');
    });
  });
});
