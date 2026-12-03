import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Static guard over .github/workflows/ci.yml (D-09, D-10, D-11). It reads the workflow as text, so no
// YAML parser is needed. Phase 6 will add a publish job with its own job-level permission and must
// update this test on purpose; a silent edit that weakens the workflow fails npm test instead.
const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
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
  'run: npx --yes publint@^0.3.25',
  'run: npm run smoke',
  'run: npm run pack-check',
];

const ALLOWED_EXPRESSIONS = ['matrix.node', 'github.workflow', 'github.ref', 'needs.test.result'];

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
    expect(workflow).not.toContain(': write');
  });

  it('only interpolates allowlisted expressions', () => {
    const bodies = [...workflow.matchAll(/\$\{\{([\s\S]*?)\}\}/g)].map((m) => (m[1] ?? '').trim());
    expect(bodies.length).toBeGreaterThan(0);
    for (const body of bodies) expect(ALLOWED_EXPRESSIONS, body).toContain(body);
  });

  it('passes the aggregate result to the shell only through env', () => {
    expect(workflow).toContain('RESULT: ${{ needs.test.result }}');
    expect(workflow).toContain('test "$RESULT" = success');
    const runLines = workflow.split('\n').filter((line) => line.trim().startsWith('run:'));
    for (const line of runLines) expect(line).not.toContain('${{');
  });

  it('keeps the hardening settings, the pinned action majors and the aggregate job', () => {
    for (const needle of [
      'persist-credentials: false',
      'check-latest: true',
      'cache: npm',
      'fail-fast: false',
      'cancel-in-progress: true',
      'actions/checkout@v7',
      'actions/setup-node@v7',
      'if: always()',
      'needs: [test]',
      'name: ci',
    ]) {
      expect(workflow, needle).toContain(needle);
    }
    expect(occurrences(workflow, 'timeout-minutes:')).toBeGreaterThanOrEqual(2);
  });

  it('uses only the plain push and pull_request triggers and carries no token or registry config', () => {
    expect(workflow).toMatch(/^on:\n {2}push:\n {2}pull_request:\n/m);
    for (const literal of FORBIDDEN) expect(workflow, literal).not.toContain(literal);
  });

  it('wires the script entries the workflow calls', () => {
    expect(pkg.scripts.smoke).toBe('node scripts/smoke.mjs');
    expect(pkg.scripts['pack-check']).toBe('node scripts/pack-check.mjs');
  });
});
