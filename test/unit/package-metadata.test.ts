import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Phase 6 (D-12, D-16, D-17): the identifiers and legal files that npm, the MCP Registry and the
// container image all compare against. The tarball policy itself lives in
// scripts/package-policy.mjs and is exercised by `npm run pack-check`, because that module has no
// type declarations to import from TypeScript.
const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const pkg = JSON.parse(read('package.json')) as {
  license?: string;
  mcpName?: string;
  files?: string[];
  bin?: Record<string, string>;
  engines?: Record<string, string>;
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
});
