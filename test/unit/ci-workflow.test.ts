import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scanWorkflow, type ExpressionUse } from '../helpers/workflow-guard.js';

// Static guard over .github/workflows/ci.yml (D-09, D-10, D-11). It reads the workflow as text, so no
// YAML parser is needed; test/helpers/workflow-guard.ts scans it, and the same scanner backs the
// release.yml guard (plan 06-06). A silent edit that weakens the workflow fails npm test instead.
const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const scan = scanWorkflow(workflow);
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  scripts: Record<string, string>;
};

const STEP_ORDER = [
  'run: npm ci',
  'run: npm run typecheck',
  'run: npm run lint',
  'run: npm run format:check',
  'run: npm test',
  'run: npm run build',
  'run: npx --yes publint@0.3.25',
  'run: npm run smoke',
  'run: npm run pack-check',
  'run: npm run sync-server-json:check',
];

// WR-04: an expression is allowed only where its key makes it safe. Nothing is ever allowed in run
// code (a run line or a run block scalar): shell code reads values through env.
interface ExpressionRule {
  expr: RegExp;
  /** The expression's own line key must be one of these. */
  keys?: string[];
  /** The expression's parent key must be one of these. */
  parents?: string[];
}

const EXPRESSION_RULES: ExpressionRule[] = [
  // github.ref carries the branch name (attacker-controlled), so it is only safe in the group id.
  { expr: /^github\.(workflow|ref)$/, keys: ['group'], parents: ['concurrency'] },
  { expr: /^matrix\.node$/, keys: ['name', 'node-version'] },
  { expr: /^needs\.[A-Za-z0-9_-]+\.result$/, parents: ['env'] },
  { expr: /^always\(\)$/, keys: ['if'] },
];

function matchesRule(use: ExpressionUse, rule: ExpressionRule): boolean {
  return (
    rule.expr.test(use.expr) &&
    (rule.keys === undefined || rule.keys.includes(use.key)) &&
    (rule.parents === undefined || rule.parents.includes(use.parentKey))
  );
}

// Built from parts so this file does not itself spell the forbidden literals as one token.
const FORBIDDEN = [
  'pull_request' + '_target',
  'workflow' + '_run',
  'registry' + '-url',
  'MONOBANK' + '_TOKEN',
];

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

describe('ci workflow', () => {
  it('runs the steps in the D-09 order, each exactly once', () => {
    const indexes = STEP_ORDER.map((step) => {
      expect(occurrences(workflow, step), step).toBe(1);
      return workflow.indexOf(step);
    });
    for (let i = 1; i < indexes.length; i++) {
      expect(indexes[i], STEP_ORDER[i]).toBeGreaterThan(indexes[i - 1] ?? Infinity);
    }
  });

  it('is least privilege: contents read at the top and no write permission anywhere', () => {
    expect(workflow).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(scan.topPermissions).toEqual({ contents: 'read' });
    for (const [id, job] of Object.entries(scan.jobs)) {
      expect(Object.values(job.permissions), `job ${id}`).not.toContain('write');
    }
    expect(workflow).not.toContain(': write');
  });

  it('finds the workflow expressions (the scan cannot pass on an empty list)', () => {
    expect(scan.expressions.length).toBeGreaterThanOrEqual(4);
  });

  it('never puts an expression in shell code, a run line or a run block', () => {
    const inRunCode = scan.expressions.filter((use) => use.key === 'run' || use.inRunBlock);
    expect(inRunCode.map((use) => `line ${String(use.line)}: ${use.text.trim()}`)).toEqual([]);
  });

  it('only uses an allowlisted expression under the key where it is safe (EXPRESSION_RULES)', () => {
    for (const use of scan.expressions) {
      const allowed = EXPRESSION_RULES.some((rule) => matchesRule(use, rule));
      expect(
        allowed,
        `line ${String(use.line)}: ${use.expr} under key ${use.key} (parent ${use.parentKey})`,
      ).toBe(true);
    }
  });

  it('has exactly the test, container and ci jobs', () => {
    expect(Object.keys(scan.jobs).sort()).toEqual(['ci', 'container', 'test']);
  });

  it('builds and checks the image in a container job that never pushes (D-05, D-06)', () => {
    const job = scan.jobs.container;
    expect(job, 'the container job').toBeDefined();
    const lines = job?.lines ?? [];
    const text = lines.join('\n');
    expect(lines).toContain('    runs-on: ubuntu-latest');
    expect(lines).toContain('    timeout-minutes: 20');
    expect(lines.some((line) => /^ {4}permissions:/.test(line))).toBe(false);
    const steps = lines
      .map((line) => line.trim().replace(/^- /, ''))
      .filter((line) => /^(uses|run):/.test(line))
      .map((line) => (line.startsWith('uses:') ? line.replace(/@.*$/, '') : line));
    expect(steps).toEqual([
      'uses: actions/checkout',
      'uses: actions/setup-node',
      'run: node scripts/container-check.mjs monobank-mcp:ci',
      'run: node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci',
    ]);
    for (const needle of ['persist-credentials: false', 'node-version: 24', 'check-latest: true']) {
      expect(text, needle).toContain(needle);
    }
    for (const forbidden of [
      'npm ci',
      ': write',
      'docker login',
      'docker push',
      'docker/',
      'buildx',
      'qemu',
      'push: true',
    ]) {
      expect(text, forbidden).not.toContain(forbidden);
    }
  });

  it('checks every needed job through env in the aggregate ci job', () => {
    const ci = scan.jobs.ci;
    expect(ci, 'the aggregate ci job').toBeDefined();
    const jobLines = ci?.lines ?? [];
    expect(jobLines).toContain('    if: always()');

    const others = Object.keys(scan.jobs)
      .filter((id) => id !== 'ci')
      .sort();
    expect(others).toEqual(['container', 'test']);
    const needsLine = jobLines.find((line) => /^ {4}needs:/.test(line)) ?? '';
    const needs = [...(/\[(.*)\]/.exec(needsLine)?.[1] ?? '').split(',')]
      .map((id) => id.trim())
      .filter((id) => id !== '')
      .sort();
    expect(needs).toEqual(others);

    const runLines = jobLines.filter((line) => line.trim().startsWith('run:'));
    expect(runLines).toHaveLength(1);
    for (const id of needs) {
      const bound = scan.expressions.filter(
        (use) => use.job === 'ci' && use.parentKey === 'env' && use.expr === `needs.${id}.result`,
      );
      expect(bound, `needs.${id}.result bound to an env variable`).toHaveLength(1);
      expect(runLines[0], id).toContain(`"$${bound[0]?.key ?? '?'}" = success`);
    }
  });

  it('keeps the hardening settings, the pinned action majors and the aggregate job', () => {
    for (const needle of [
      'persist-credentials: false',
      'check-latest: true',
      'cache: npm',
      'fail-fast: false',
      'cancel-in-progress: true',
      'actions/checkout@',
      'actions/setup-node@',
      'if: always()',
      'name: ci',
    ]) {
      expect(workflow, needle).toContain(needle);
    }
    expect(occurrences(workflow, 'timeout-minutes:')).toBeGreaterThanOrEqual(2);
  });

  it('uses only the plain push and pull_request triggers and carries no token or registry config', () => {
    expect(workflow).toMatch(/^on:\n {2}push:\n {2}pull_request:\n/m);
    expect(scan.triggers).toEqual(['push', 'pull_request']);
    for (const literal of FORBIDDEN) expect(workflow, literal).not.toContain(literal);
  });

  it('pins every action to a full commit SHA with a version comment, as release.yml does (WR-09)', () => {
    expect(scan.uses.length).toBeGreaterThanOrEqual(4);
    for (const use of scan.uses) {
      expect(use.ref, `line ${String(use.line)}`).toMatch(
        /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/,
      );
    }
    // The same action must carry the same SHA in both workflows, so one bot PR moves both.
    const shaOf = (text: string): Map<string, string> =>
      new Map(
        scanWorkflow(text).uses.map((use) => {
          const [name = '', sha = ''] = use.ref.split(' ')[0]?.split('@') ?? [];
          return [name, sha] as const;
        }),
      );
    const release = shaOf(
      readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8'),
    );
    for (const [name, sha] of shaOf(workflow)) {
      expect(release.get(name) ?? sha, name).toBe(sha);
    }
  });

  it('pins the tools npx fetches to the same exact version as release.yml', () => {
    const releaseText = readFileSync(
      new URL('../../.github/workflows/release.yml', import.meta.url),
      'utf8',
    );
    const publint = (text: string): string[] => text.match(/npx --yes publint@\S+/g) ?? [];
    expect(publint(workflow)).toHaveLength(1);
    expect(publint(workflow)).toEqual(publint(releaseText));
    expect(publint(workflow)[0]).toMatch(/@\d+\.\d+\.\d+$/);
  });

  it('wires the script entries the workflow calls', () => {
    expect(pkg.scripts.smoke).toBe('node scripts/smoke.mjs');
    expect(pkg.scripts['pack-check']).toBe('node scripts/pack-check.mjs');
    expect(pkg.scripts['sync-server-json']).toBe('node scripts/sync-server-json.mjs');
    expect(pkg.scripts['sync-server-json:check']).toBe('node scripts/sync-server-json.mjs --check');
  });

  it('checks the registry manifest on pull requests only, never on a push to master (WR-07)', () => {
    // After a release merge master legitimately lags until the sync commit; a push check would be
    // red on every release, while a pull request check makes the next change sync it first.
    const step = (scan.jobs.test?.lines ?? []).join('\n');
    expect(step).toContain(
      "      - name: Registry manifest in sync\n        if: github.event_name == 'pull_request'\n        run: npm run sync-server-json:check",
    );
    expect(occurrences(workflow, 'npm run sync-server-json:check')).toBe(1);
  });
});
