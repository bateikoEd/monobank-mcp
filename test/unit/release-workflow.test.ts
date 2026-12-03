import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scanWorkflow, type ExpressionUse } from '../helpers/workflow-guard.js';

// Static guard over .github/workflows/release.yml (D-10, plan 06-06). The workflow holds write,
// id-token and packages permissions, so a silent edit that widens a scope, unpins an action or
// interpolates an expression into shell code must fail npm test. It reads the workflow as text
// through the shared scanner, so no YAML parser is needed.
const workflow = readFileSync(
  new URL('../../.github/workflows/release.yml', import.meta.url),
  'utf8',
);
const scan = scanWorkflow(workflow);

// An expression is allowed only where its key makes it safe. Nothing is ever allowed in run code
// (a run line or a run block scalar): shell code reads values through env or the file system.
interface ExpressionRule {
  expr: RegExp;
  /** The expression's own line key must be one of these. */
  keys?: string[];
  /** The expression's parent key must be one of these. */
  parents?: string[];
}

const EXPRESSION_RULES: ExpressionRule[] = [
  // The release-please step output is only handed on as a job output.
  {
    expr: /^steps\.rp\.outputs\.release_created$/,
    keys: ['release_created'],
    parents: ['outputs'],
  },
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
  'workflow' + '_dispatch',
  'workflow' + '_call',
  'registry' + '-url',
  'NPM' + '_TOKEN',
  'NODE_AUTH' + '_TOKEN',
  'MONOBANK' + '_TOKEN',
  'actions/' + 'cache',
  'cache-dependency' + '-path',
  'github.' + 'repository',
];

const JOB_PERMISSIONS: Record<string, Record<string, string>> = {
  'release-please': { contents: 'write', 'pull-requests': 'write', issues: 'write' },
};

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

function jobText(id: string): string {
  return (scan.jobs[id]?.lines ?? []).join('\n');
}

describe('release workflow', () => {
  it('triggers only on a push to master and never on a pull request, manual or reusable call', () => {
    expect(workflow).toMatch(/^on:\n {2}push:\n {4}branches: \[master\]\n/m);
    expect(scan.triggers).toEqual(['push']);
    for (const literal of FORBIDDEN) expect(workflow, literal).not.toContain(literal);
  });

  it('is least privilege at the top: contents read only', () => {
    expect(workflow).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(scan.topPermissions).toEqual({ contents: 'read' });
  });

  it('never cancels a running release', () => {
    expect(workflow).toMatch(/^concurrency:\n {2}group: release\n {2}cancel-in-progress: false$/m);
  });

  it('gives every job a timeout and exactly the permissions of JOB_PERMISSIONS', () => {
    for (const [id, expected] of Object.entries(JOB_PERMISSIONS)) {
      expect(scan.jobs[id], `job ${id}`).toBeDefined();
      expect(scan.jobs[id]?.permissions, `job ${id} permissions`).toEqual(expected);
      expect(jobText(id), `job ${id} timeout`).toMatch(/^ {4}timeout-minutes: \d+$/m);
    }
  });

  it('confines contents write to the release-please job', () => {
    for (const [id, job] of Object.entries(scan.jobs)) {
      const writes = Object.entries(job.permissions)
        .filter(([, level]) => level === 'write')
        .map(([scope]) => scope)
        .sort();
      if (id === 'release-please') expect(writes).toEqual(['contents', 'issues', 'pull-requests']);
      else expect(writes, `job ${id}`).toEqual([]);
    }
  });

  it('runs release-please from the pinned action with the config and manifest files', () => {
    const text = jobText('release-please');
    expect(text).toContain('id: rp');
    expect(text).toContain(
      'uses: googleapis/release-please-action@45996ed1f6d02564a971a2fa1b5860e934307cf7 # v5.0.0',
    );
    expect(text).toContain('config-file: release-please-config.json');
    expect(text).toContain('manifest-file: .release-please-manifest.json');
    expect(text).toMatch(/^ {6}release_created: \$\{\{ steps\.rp\.outputs\.release_created \}\}$/m);
  });

  it('uses the default GITHUB_TOKEN for release-please: no token input and no repository secret', () => {
    // Release-PR CI option: admin-merge (06-06 Task 1). Release PRs are merged by the repository
    // admin; the verify job gates publishing. A token input would mean one more long-lived secret.
    expect(jobText('release-please')).not.toMatch(/^\s*(?:- )?token:/m);
    expect(jobText('release-please')).not.toMatch(/^\s*(?:- )?(?:app-id|private-key):/m);
    expect(workflow).not.toContain('secrets.');
    expect(workflow).not.toContain('vars.');
  });

  it('pins every action to a full commit SHA followed by a version comment', () => {
    expect(scan.uses.length).toBeGreaterThanOrEqual(1);
    for (const use of scan.uses) {
      expect(use.ref, `line ${String(use.line)}`).toMatch(
        /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/,
      );
    }
  });

  it('finds the workflow expressions (the scan cannot pass on an empty list)', () => {
    expect(scan.expressions.length).toBeGreaterThanOrEqual(1);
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

  it('keeps the file free of caches', () => {
    expect(workflow).not.toMatch(/^\s*(?:- )?cache:/m);
    expect(occurrences(workflow, 'package-manager-cache: true')).toBe(0);
  });
});
