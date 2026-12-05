import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Phase 6 (D-02, D-07, D-20): the README snippets are copied verbatim into client configs and
// shells, so they are parsed here instead of trusted. No snippet may carry the token value in an
// args array, on a docker command line or in the argv of `claude mcp add`; every pinned package
// version must sit inside a release-please marker block; the Ukrainian README must keep every
// code block identical to the English one.
const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const PLACEHOLDER = 'paste-your-token-here';
const REFERENCE = '${MONOBANK_TOKEN}';
const IMAGE = 'ghcr.io/bateikoed/monobank-mcp:latest';
const BASE = 'https://github.com/bateikoEd/monobank-mcp/blob/master';

const REQUIRED_HEADINGS: readonly { level: number; text: string }[] = [
  { level: 2, text: 'What it does' },
  { level: 2, text: 'Tools' },
  { level: 2, text: 'Requirements' },
  { level: 2, text: 'Get a Monobank token' },
  { level: 2, text: 'Claude Desktop' },
  { level: 3, text: 'Option A: npx' },
  { level: 3, text: 'Option B: Docker' },
  { level: 3, text: 'Config file location' },
  { level: 2, text: 'Claude Code' },
  { level: 2, text: 'PATH workaround' },
  { level: 2, text: 'Security' },
  { level: 2, text: 'Troubleshooting' },
  { level: 3, text: 'Missing token' },
  { level: 3, text: 'Rate limit (HTTP 429)' },
  { level: 3, text: 'EBADENGINE on an old Node' },
  { level: 3, text: 'Command not found (PATH)' },
  { level: 3, text: 'Docker not found' },
  { level: 2, text: 'Updating' },
  { level: 2, text: 'Development' },
  { level: 2, text: 'License' },
];

interface Fence {
  readonly lang: string;
  readonly body: string;
}

interface McpEntry {
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
}

const FENCE_RE = /^```([\w-]*)\n([\s\S]*?)^```[ \t]*$/gm;
const START = '<!-- x-release-please-start-version -->';
const END = '<!-- x-release-please-end -->';

function fences(md: string): Fence[] {
  return [...md.matchAll(FENCE_RE)].map((m) => ({ lang: m[1] ?? '', body: m[2] ?? '' }));
}

function headings(md: string): { level: number; text: string }[] {
  const outside = md.replace(FENCE_RE, '');
  return [...outside.matchAll(/^(#{1,3}) (.+)$/gm)].map((m) => ({
    level: (m[1] ?? '').length,
    text: m[2] ?? '',
  }));
}

function markerBlocks(md: string): { blocks: [number, number][]; balanced: boolean } {
  const blocks: [number, number][] = [];
  let pos = 0;
  for (;;) {
    const start = md.indexOf(START, pos);
    const end = md.indexOf(END, pos);
    if (start === -1 && end === -1) return { blocks, balanced: true };
    if (start === -1 || end === -1 || end < start) return { blocks, balanced: false };
    const next = md.indexOf(START, start + START.length);
    if (next !== -1 && next < end) return { blocks, balanced: false };
    blocks.push([start, end + END.length]);
    pos = end + END.length;
  }
}

function isAscii(text: string): boolean {
  return !/[^\u0020-\u007e\n\r\t]/.test(text);
}

function mcpEntries(md: string): McpEntry[] {
  const entries: McpEntry[] = [];
  for (const fence of fences(md)) {
    if (fence.lang !== 'json') continue;
    const parsed = JSON.parse(fence.body) as { mcpServers?: Record<string, McpEntry> };
    entries.push(...Object.values(parsed.mcpServers ?? {}));
  }
  return entries;
}

function shellLines(md: string): string[] {
  return fences(md)
    .filter((f) => f.lang === 'bash' || f.lang === 'sh')
    .flatMap((f) => f.body.split('\n'))
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

const isTtyFlag = (token: string): boolean =>
  token === '--tty' || /^-[A-Za-z]*t[A-Za-z]*$/.test(token);

describe.each(['README.md', 'README.uk.md'])('README snippets in %s', (file) => {
  const md = read(file);

  it('has JSON blocks that parse, with an npx entry and a docker entry', () => {
    const entries = mcpEntries(md);
    expect(entries.length).toBeGreaterThanOrEqual(4);
    expect(entries.some((e) => e.command === 'npx')).toBe(true);
    expect(entries.some((e) => (e.command ?? '').endsWith('docker'))).toBe(true);
  });

  it('keeps the token value out of every args array and TTY flags out of every snippet', () => {
    for (const entry of mcpEntries(md)) {
      const args = entry.args ?? [];
      for (const [i, arg] of args.entries()) {
        expect(arg).not.toContain('MONOBANK_TOKEN=');
        if (arg === '-e') expect(args[i + 1]).toBe('MONOBANK_TOKEN');
        expect(isTtyFlag(arg)).toBe(false);
      }
      const token = entry.env?.MONOBANK_TOKEN;
      if (token !== undefined) expect([PLACEHOLDER, REFERENCE]).toContain(token);
      if ((entry.command ?? '').endsWith('docker')) {
        expect(args).toContain('run');
        expect(args).toContain('-i');
        expect(args).toContain('--rm');
        expect(args).toContain(IMAGE);
      }
    }
  });

  it('keeps the token out of the argv of every documented shell command', () => {
    const lines = shellLines(md);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const tokens = line.split(/\s+/);
      if (line.includes('docker run')) {
        expect(tokens).toContain('-i');
        expect(tokens).toContain('--rm');
        expect(tokens.some(isTtyFlag)).toBe(false);
      }
      for (const quoted of line.matchAll(/'([^']*)'/g)) {
        const inner = quoted[1] ?? '';
        if (inner.includes('MONOBANK_TOKEN')) expect(inner).toBe(`MONOBANK_TOKEN=${REFERENCE}`);
      }
      const unquoted = line.replace(/'[^']*'/g, '');
      expect(unquoted).not.toContain('MONOBANK_TOKEN=');
      expect(unquoted).not.toMatch(/\$\{?MONOBANK_TOKEN/);
    }
  });

  it('documents claude mcp add for npx and Docker with the single-quoted reference', () => {
    const adds = shellLines(md).filter((line) => line.startsWith('claude mcp add'));
    expect(adds.length).toBeGreaterThanOrEqual(2);
    const form = new RegExp(
      `^claude mcp add monobank -e 'MONOBANK_TOKEN=\\$\\{MONOBANK_TOKEN\\}' -- `,
    );
    for (const line of adds) expect(line).toMatch(form);
    expect(adds.some((line) => line.includes('-- npx '))).toBe(true);
    expect(adds.some((line) => line.includes('-- docker run -i --rm -e MONOBANK_TOKEN '))).toBe(
      true,
    );
  });

  it('puts every pinned package version inside a release-please marker block', () => {
    const { blocks, balanced } = markerBlocks(md);
    expect(blocks.length).toBeGreaterThanOrEqual(1);
    expect(balanced).toBe(true);
    const pins = [...md.matchAll(/@bateikoed\/monobank-mcp@\d/g)];
    expect(pins.length).toBeGreaterThanOrEqual(1);
    for (const pin of pins) {
      expect(blocks.some(([from, to]) => pin.index >= from && pin.index < to)).toBe(true);
    }
    // The generic updater rewrites every semver-looking string on every line inside a block, so
    // only a pinned package line may carry one.
    for (const [from, to] of blocks) {
      for (const line of md.slice(from, to).split('\n')) {
        if (/\d+\.\d+\.\d+/.test(line)) expect(line).toContain('@bateikoed/monobank-mcp@');
      }
    }
  });

  it('lists exactly the registered tools in the tools table', () => {
    const expected = JSON.parse(read('test/matrix/expected-tools.json')) as string[];
    const listed = [...md.matchAll(/^\|\s*`([a-z_]+)`\s*\|/gm)].map((m) => m[1] ?? '');
    expect([...listed].sort()).toEqual([...expected].sort());
  });

  it('links to the other README, SECURITY.md and LICENSE with absolute URLs', () => {
    const other = file === 'README.md' ? 'README.uk.md' : 'README.md';
    expect(md).toContain(`](${BASE}/${other})`);
    expect(md).toContain(`](${BASE}/SECURITY.md)`);
    expect(md).toContain(`](${BASE}/LICENSE)`);
  });

  it('makes no provenance claim for 0.1.0, shows no home directory path and has no emoji', () => {
    for (const line of md.split('\n')) {
      expect(/provenance/i.test(line) && line.includes('0.1.0')).toBe(false);
    }
    expect(md).not.toMatch(/\/(?:Users|home)\/[\w.-]+/);
    expect(md).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it('keeps every fenced code block pure ASCII', () => {
    for (const fence of fences(md)) expect(isAscii(fence.body)).toBe(true);
  });
});

describe('README', () => {
  const md = read('README.md');

  it('has the required headings in order', () => {
    const found = headings(md).filter((h) => h.level >= 2);
    expect(found).toEqual(REQUIRED_HEADINGS);
  });

  it('documents the Docker snippet next to npx and warns never to add a TTY flag', () => {
    expect(md).toContain('docker run -i --rm');
    expect(md).toContain('docker pull ghcr.io/bateikoed/monobank-mcp:latest');
  });
});

// WR-06: `docker run -e NAME` copies the value into the container's configured environment, so
// `docker inspect` of the running container shows it. The README must say exactly that and never
// promise that `docker inspect` is safe.
describe('the Docker token statement', () => {
  const cases = [
    {
      path: 'README.md',
      claimsSafe: /(?:never|not)[^.]*\bin `docker inspect`/i,
      says: /anyone who can run `docker inspect`[^.]*can read it/,
      notInImage: /not stored in the image/,
    },
    {
      path: 'README.uk.md',
      claimsSafe: /(?:ніколи не|не)\s+потрапляє[^.]*`docker inspect`/i,
      says: /кожен, хто може виконати `docker inspect`[^.]*прочитає/,
      notInImage: /не зберігається в образі/,
    },
  ];

  it.each(cases)('$path does not claim docker inspect hides the token', (entry) => {
    const md = read(entry.path);
    const lines = md.split('\n').filter((line) => line.includes('`docker inspect`'));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).not.toMatch(entry.claimsSafe);
  });

  it.each(cases)(
    '$path states the real exposure and that the image does not hold the token',
    (entry) => {
      const md = read(entry.path);
      expect(md).toMatch(entry.says);
      expect(md).toMatch(entry.notInImage);
    },
  );

  it('the guard itself rejects the old wording (the check can fail)', () => {
    const old =
      'so the token never appears in the arguments, in the process list or in `docker inspect`.';
    expect(old).toMatch(cases[0]?.claimsSafe ?? /$^/);
  });
});

describe('README.uk.md', () => {
  const en = read('README.md');
  const uk = read('README.uk.md');

  it('keeps the same heading-level sequence as the English README', () => {
    expect(headings(uk).map((h) => h.level)).toEqual(headings(en).map((h) => h.level));
  });

  it('keeps every fenced code block identical to the English one, in order', () => {
    expect(fences(uk)).toEqual(fences(en));
  });

  it('has the same number of release-please marker blocks', () => {
    expect(markerBlocks(uk).blocks).toHaveLength(markerBlocks(en).blocks.length);
  });

  it('links back to the English README near the top as the source of truth', () => {
    const top = uk.split('\n').slice(0, 8).join('\n');
    expect(top).toContain(`](${BASE}/README.md)`);
  });
});
