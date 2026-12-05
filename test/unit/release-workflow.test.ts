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
  // A job condition on the release-please output (written without the delimiters in this file).
  { expr: /^needs\.release-please\.outputs\.release_created$/, keys: ['if'] },
  // The login-action reads the actor and the built-in token; nothing else may see either.
  { expr: /^github\.actor$/, keys: ['username'] },
  { expr: /^secrets\.GITHUB_TOKEN$/, keys: ['password'] },
  // The tag and label values computed in the meta step reach only the build step's inputs.
  { expr: /^steps\.meta\.outputs\.(?:tags|version)$/, keys: ['tags', 'labels'] },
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
  verify: { contents: 'read' },
  'publish-npm': { contents: 'read', 'id-token': 'write' },
  'publish-image': { contents: 'read', packages: 'write' },
};

// The verify job reruns the CI gate in this order, then packs and uploads the tarball to publish.
const VERIFY_STEPS = [
  'uses: actions/checkout',
  'uses: actions/setup-node',
  'run: npm ci',
  'run: npm run typecheck',
  'run: npm run lint',
  'run: npm run format:check',
  'run: npm test',
  'run: npm run build',
  'run: npx --yes publint@^0.3.25',
  'run: npm run smoke',
  'run: npm run pack-check',
  'run: node scripts/container-check.mjs monobank-mcp:ci',
  'run: node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci',
  'run: |',
  'uses: actions/upload-artifact',
];

const PUBLISH_NPM_STEPS = [
  'uses: actions/setup-node',
  'uses: actions/download-artifact',
  'run: |',
  'run: npm publish --provenance --access public ./release-artifact/*.tgz',
];

const PUBLISH_IMAGE_STEPS = [
  'uses: actions/checkout',
  'uses: docker/setup-qemu-action',
  'uses: docker/setup-buildx-action',
  'uses: docker/login-action',
  'run: |',
  'uses: docker/build-push-action',
];

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

// A job's lines without comment lines (the scanner's slice also holds the comment above the next job).
function jobText(id: string): string {
  return (scan.jobs[id]?.lines ?? []).filter((line) => !line.trim().startsWith('#')).join('\n');
}

/** The uses and run lines of a job in order, with an action reduced to its name (no SHA). */
function stepsOf(id: string): string[] {
  return (scan.jobs[id]?.lines ?? [])
    .map((line) => line.trim().replace(/^- /, ''))
    .filter((line) => /^(?:uses|run):/.test(line))
    .map((line) => (line.startsWith('uses:') ? line.replace(/@.*$/, '') : line));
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

  it('confines each write scope to the one job that needs it', () => {
    const holders = (scope: string): string[] =>
      Object.entries(scan.jobs)
        .filter(([, job]) => job.permissions[scope] === 'write')
        .map(([id]) => id);
    expect(holders('contents')).toEqual(['release-please']);
    expect(holders('pull-requests')).toEqual(['release-please']);
    expect(holders('issues')).toEqual(['release-please']);
    expect(holders('id-token')).toEqual(['publish-npm']);
    expect(holders('packages')).toEqual(['publish-image']);
    expect(occurrences(workflow, 'id-token: write')).toBe(1);
    expect(occurrences(workflow, 'packages: write')).toBe(1);
  });

  it('has exactly the release-please, verify, publish-npm and publish-image jobs, each with a timeout', () => {
    expect(Object.keys(scan.jobs)).toEqual(Object.keys(JOB_PERMISSIONS));
    for (const id of Object.keys(scan.jobs)) {
      expect(jobText(id), `job ${id}`).toMatch(/^ {4}runs-on: ubuntu-latest$/m);
    }
  });

  it('gates verify on a created release and both publish jobs on verify', () => {
    expect(jobText('verify')).toMatch(/^ {4}needs: release-please$/m);
    expect(jobText('verify')).toContain(
      "    if: needs.release-please.outputs.release_created == 'true'",
    );
    expect(jobText('publish-npm')).toMatch(/^ {4}needs: verify$/m);
    expect(jobText('publish-image')).toMatch(/^ {4}needs: \[verify, publish-npm\]$/m);
    expect(jobText('publish-npm')).not.toMatch(/^ {4}if:/m);
    expect(jobText('publish-image')).not.toMatch(/^ {4}if:/m);
  });

  it('verify reruns the full gate in order, then packs and uploads the tarball', () => {
    expect(stepsOf('verify')).toEqual(VERIFY_STEPS);
    const text = jobText('verify');
    for (const needle of [
      'persist-credentials: false',
      'node-version: 24',
      'check-latest: true',
      'package-manager-cache: false',
      'mkdir release-artifact',
      'npm pack --pack-destination release-artifact',
      'name: npm-tarball',
      'path: release-artifact/*.tgz',
      'if-no-files-found: error',
      'retention-days: 1',
    ]) {
      expect(text, needle).toContain(needle);
    }
  });

  it('publish-npm runs only npm: no checkout, install, script run or npx, and no registry input', () => {
    expect(stepsOf('publish-npm')).toEqual(PUBLISH_NPM_STEPS);
    const text = jobText('publish-npm');
    for (const needle of [
      'node-version: 24',
      'check-latest: true',
      'package-manager-cache: false',
      'name: npm-tarball',
      'path: release-artifact',
      'npm --version',
      'patch >= 1',
    ]) {
      expect(text, needle).toContain(needle);
    }
    for (const forbidden of ['checkout', 'npm ci', 'npm run', 'npx', 'cache:', 'registry']) {
      expect(text.replaceAll('package-manager-cache', ''), forbidden).not.toContain(forbidden);
    }
    expect(occurrences(workflow, 'npm publish')).toBe(1);
    expect(
      occurrences(workflow, 'npm publish --provenance --access public ./release-artifact/*.tgz'),
    ).toBe(1);
  });

  it('publish-image pushes the lowercase image for both platforms through the built-in token', () => {
    expect(stepsOf('publish-image')).toEqual(PUBLISH_IMAGE_STEPS);
    const text = jobText('publish-image');
    for (const needle of [
      'persist-credentials: false',
      'registry: ghcr.io',
      'context: .',
      'platforms: linux/amd64,linux/arm64',
      'push: true',
      'provenance: false',
      'sbom: false',
      'org.opencontainers.image.version=',
      'echo "ghcr.io/bateikoed/monobank-mcp:$VERSION"',
      'echo "ghcr.io/bateikoed/monobank-mcp:$MINOR"',
      'echo "ghcr.io/bateikoed/monobank-mcp:latest"',
      'MINOR=${VERSION%.*}',
      '>> "$GITHUB_OUTPUT"',
    ]) {
      expect(text, needle).toContain(needle);
    }
    // Every image reference is the lowercase literal, never an expression.
    const references = workflow.match(/ghcr\.io\/[^\s"]+/g) ?? [];
    expect(references.length).toBeGreaterThan(0);
    for (const reference of references) {
      expect(reference, reference).toMatch(/^ghcr\.io\/bateikoed\/monobank-mcp:|^ghcr\.io$/);
    }
  });

  it('calls the Inspector (npm run smoke, scripts/smoke.mjs) and publint only in verify', () => {
    for (const id of ['release-please', 'publish-npm', 'publish-image']) {
      const text = jobText(id);
      expect(text, id).not.toContain('npm run smoke');
      expect(text, id).not.toContain('scripts/smoke.mjs');
      expect(text, id).not.toContain('publint');
      expect(text, id).not.toContain('npm ci');
    }
    expect(occurrences(workflow, 'npm run smoke')).toBe(1);
    expect(occurrences(workflow, 'scripts/smoke.mjs')).toBe(1);
  });

  it('checks out with persist-credentials false, once in verify and once in publish-image', () => {
    expect(occurrences(workflow, 'persist-credentials: false')).toBe(2);
    expect(occurrences(workflow, 'actions/checkout@')).toBe(2);
    expect(occurrences(workflow, 'package-manager-cache: false')).toBe(2);
    expect(occurrences(workflow, 'actions/setup-node@')).toBe(2);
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
    expect(workflow).not.toContain('vars.');
    const secrets = scan.expressions.filter((use) => use.expr.includes('secrets.'));
    expect(secrets.map((use) => `${use.job}: ${use.expr}`)).toEqual([
      'publish-image: secrets.GITHUB_TOKEN',
    ]);
    expect(occurrences(workflow, 'secrets.')).toBe(1);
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
