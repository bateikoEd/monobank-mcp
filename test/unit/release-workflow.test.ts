import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { scanWorkflow, type ExpressionUse } from '../helpers/workflow-guard.js';
import {
  findStep,
  runScript,
  sha256sumShim,
  stepEnv,
  stepScript,
  stepsOfJobLines,
} from '../helpers/workflow-steps.js';

// Static guard over .github/workflows/release.yml (D-10, plan 06-06). The workflow holds write,
// id-token and packages permissions, so a silent edit that widens a scope, unpins an action or
// interpolates an expression into shell code must fail npm test. It reads the workflow as text
// through the shared scanner, so no YAML parser is needed.
const workflow = readFileSync(
  new URL('../../.github/workflows/release.yml', import.meta.url),
  'utf8',
);
const scan = scanWorkflow(workflow);
const smokeScript = readFileSync(new URL('../../scripts/smoke.mjs', import.meta.url), 'utf8');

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
  // The release-please step outputs are only handed on as job outputs, under their own names.
  {
    expr: /^steps\.rp\.outputs\.(?:release_created|tag_name|sha)$/,
    keys: ['release_created', 'tag_name', 'sha'],
    parents: ['outputs'],
  },
  // WR-03: the release commit and tag reach a checkout ref and env variables, never run code.
  { expr: /^needs\.release-please\.outputs\.sha$/, keys: ['ref', 'RELEASE_SHA'] },
  { expr: /^needs\.release-please\.outputs\.tag_name$/, keys: ['TAG'], parents: ['env'] },
  // CR-01: the digest of the packed tarball travels from verify to publish-npm as an env value.
  { expr: /^steps\.pack\.outputs\.sha256$/, keys: ['tarball_sha256'], parents: ['outputs'] },
  // WR-05: the digest of the pushed image travels from publish-image to the checks and the promotion.
  { expr: /^steps\.push\.outputs\.digest$/, keys: ['digest'], parents: ['outputs'] },
  { expr: /^needs\.publish-image\.outputs\.digest$/, keys: ['DIGEST'], parents: ['env'] },
  { expr: /^needs\.verify\.outputs\.tarball_sha256$/, keys: ['EXPECTED_SHA256'], parents: ['env'] },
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
  'verify-image': { contents: 'read' },
  'promote-image': { contents: 'read', packages: 'write' },
};

// The tarball to publish: packed once, right after the build, and every later step names this path.
const TARBALL_PATH = './release-artifact/*.tgz';

// The verify job reruns the CI gate in this order. The tarball is packed straight after the build,
// before any tool that npx fetches at release time, and every later check looks at that file.
const VERIFY_STEPS = [
  'uses: actions/checkout',
  'uses: actions/setup-node',
  'run: |',
  'run: npm ci --ignore-scripts',
  'run: npm run typecheck',
  'run: npm run lint',
  'run: npm run format:check',
  'run: npm test',
  'run: npm run build',
  'run: |',
  'run: npx --yes publint@0.3.25',
  'run: npm run smoke',
  `run: node scripts/pack-check.mjs --tarball ${TARBALL_PATH}`,
  `run: npm publish --dry-run --access public ${TARBALL_PATH}`,
  'run: node scripts/container-check.mjs monobank-mcp:ci',
  'run: node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci',
  'uses: actions/upload-artifact',
];

const PUBLISH_NPM_STEPS = [
  'uses: actions/setup-node',
  'uses: actions/download-artifact',
  'run: |',
  'run: |',
  `run: npm publish --provenance --access public ${TARBALL_PATH}`,
];

const VERIFY_IMAGE_STEPS = [
  'uses: actions/checkout',
  'uses: actions/setup-node',
  'uses: docker/setup-qemu-action',
  'run: |',
  'run: node scripts/container-check.mjs "ghcr.io/bateikoed/monobank-mcp@$DIGEST" --no-build',
  'run: node scripts/smoke.mjs -- docker run -i --rm "ghcr.io/bateikoed/monobank-mcp@$DIGEST"',
  'run: |',
];

const PROMOTE_IMAGE_STEPS = ['uses: docker/login-action', 'run: |'];

const PUBLISH_IMAGE_STEPS = [
  'uses: actions/checkout',
  'run: |',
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

const verifySteps = stepsOfJobLines(scan.jobs.verify?.lines ?? []);
const publishNpmSteps = stepsOfJobLines(scan.jobs['publish-npm']?.lines ?? []);
const publishImageSteps = stepsOfJobLines(scan.jobs['publish-image']?.lines ?? []);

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
    expect(holders('packages')).toEqual(['publish-image', 'promote-image']);
    expect(occurrences(workflow, 'id-token: write')).toBe(1);
    expect(occurrences(workflow, 'packages: write')).toBe(2);
  });

  it('has exactly the release-please, verify, publish-npm, publish-image, verify-image and promote-image jobs, each with a timeout', () => {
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
    expect(jobText('publish-image')).toMatch(
      /^ {4}needs: \[release-please, verify, publish-npm\]$/m,
    );
    expect(jobText('verify-image')).toMatch(/^ {4}needs: \[release-please, publish-image\]$/m);
    expect(jobText('promote-image')).toMatch(
      /^ {4}needs: \[release-please, publish-image, verify-image\]$/m,
    );
    for (const id of ['publish-npm', 'publish-image', 'verify-image', 'promote-image']) {
      expect(jobText(id), id).not.toMatch(/^ {4}if:/m);
    }
  });

  it('verify reruns the full gate in order, packs straight after the build and uploads that file', () => {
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
      'retention-days: 7',
    ]) {
      expect(text, needle).toContain(needle);
    }
    expect(occurrences(workflow, 'npm pack')).toBe(1);
  });

  it('packs the tarball before any tool fetched at release time or any repository script runs', () => {
    const steps = stepsOf('verify');
    const pack = steps.indexOf('run: |', steps.indexOf('run: npm run build'));
    expect(pack).toBe(steps.indexOf('run: npm run build') + 1);
    const later = steps.slice(pack + 1);
    expect(later.some((step) => step.includes('npx'))).toBe(true);
    for (const [index, step] of steps.entries()) {
      if (/\bnpx\b|scripts\/|npm run smoke|npm run pack-check/.test(step)) {
        expect(index, step).toBeGreaterThan(pack);
      }
    }
    // No other step may repack: the file that is checked is the file that is uploaded.
    const upload = findStep(verifySteps, 'Upload the tarball');
    expect(upload.lines.join('\n')).toContain('path: release-artifact/*.tgz');
  });

  it('installs without lifecycle scripts and pins every tool that is fetched at release time', () => {
    expect(stepsOf('verify')).toContain('run: npm ci --ignore-scripts');
    expect(workflow).not.toMatch(/npm ci(?! --ignore-scripts)/);
    const fetched = workflow.match(/npx --yes \S+/g) ?? [];
    expect(fetched.length).toBeGreaterThan(0);
    for (const call of fetched) expect(call, call).toMatch(/@\d+\.\d+\.\d+$/);
    expect(workflow).not.toMatch(/@[\^~]\d/);
    // The Inspector runs through scripts/smoke.mjs, which must pin it exactly as well.
    expect(smokeScript).toMatch(
      /INSPECTOR_SPEC = '@modelcontextprotocol\/inspector@\d+\.\d+\.\d+'/,
    );
  });

  it('checks, dry-runs and publishes the same tarball path expression', () => {
    const publish = /npm publish (?:\S+ )*(\S+)$/;
    const expressionOf = (step: string): string | undefined => publish.exec(step)?.[1];
    const dryRun = stepsOf('verify').filter((step) => step.includes('npm publish --dry-run'));
    const real = stepsOf('publish-npm').filter((step) => step.includes('npm publish'));
    expect(dryRun).toHaveLength(1);
    expect(real).toHaveLength(1);
    expect(expressionOf(dryRun[0] ?? '')).toBe(TARBALL_PATH);
    expect(expressionOf(real[0] ?? '')).toBe(TARBALL_PATH);
    expect(real[0]).not.toContain('--dry-run');
    expect(dryRun[0]).not.toContain('--provenance');
    expect(stepsOf('verify')).toContain(
      `run: node scripts/pack-check.mjs --tarball ${TARBALL_PATH}`,
    );
    // The path starts with ./ so npm reads it as a file, not as a GitHub shorthand (0.1.1 to 0.1.3).
    expect(TARBALL_PATH.startsWith('./')).toBe(true);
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
    expect(occurrences(workflow, 'npm publish --provenance')).toBe(1);
    expect(occurrences(workflow, 'npm publish')).toBe(2);
    expect(occurrences(workflow, 'npm publish --dry-run')).toBe(1);
  });

  it('publish-image pushes the version tag only, for both platforms, through the built-in token', () => {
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
      'id: push',
      'digest: ${{ steps.push.outputs.digest }}',
      'org.opencontainers.image.version=',
      'echo "tags=ghcr.io/bateikoed/monobank-mcp:$VERSION"',
      '>> "$GITHUB_OUTPUT"',
    ]) {
      expect(text, needle).toContain(needle);
    }
    // WR-05: a broken image must never move latest or the minor tag, so this job pushes neither.
    expect(text).not.toContain(':latest');
    expect(text).not.toContain('MINOR');
    // Every image reference is the lowercase literal, never an expression.
    const references = workflow.match(/ghcr\.io\/[^\s"]+/g) ?? [];
    expect(references.length).toBeGreaterThan(0);
    for (const reference of references) {
      expect(reference, reference).toMatch(/^ghcr\.io\/bateikoed\/monobank-mcp[:@]|^ghcr\.io$/);
    }
  });

  it('verify-image checks the pushed digest with no write permission and no registry login', () => {
    expect(stepsOf('verify-image')).toEqual(VERIFY_IMAGE_STEPS);
    const text = jobText('verify-image');
    expect(jobText('verify-image')).toMatch(
      /^ {6}DIGEST: \$\{\{ needs\.publish-image\.outputs\.digest \}\}$/m,
    );
    expect(text).not.toContain('login-action');
    expect(text).not.toContain('secrets.');
    expect(text).not.toContain(':latest');
    for (const step of stepsOf('verify-image').filter((line) => line.startsWith('run: node'))) {
      expect(step).toContain('"ghcr.io/bateikoed/monobank-mcp@$DIGEST"');
    }
    expect(text).toContain('--no-build');
    expect(text).toContain('linux/arm64');
  });

  it('promote-image only retags the verified digest: no checkout, no script, no build', () => {
    expect(stepsOf('promote-image')).toEqual(PROMOTE_IMAGE_STEPS);
    const text = jobText('promote-image');
    for (const forbidden of ['checkout', 'npx', 'npm ', 'scripts/', 'build-push', 'setup-node']) {
      expect(text, forbidden).not.toContain(forbidden);
    }
    expect(text).toContain('docker buildx imagetools create');
    expect(text).toContain('"ghcr.io/bateikoed/monobank-mcp@$DIGEST"');
  });

  it('runs repository scripts and npx tools only in jobs that hold no write permission', () => {
    for (const [id, job] of Object.entries(scan.jobs)) {
      const runsCode = /\bnpx\b|scripts\/|npm run|npm ci|npm test/.test(jobText(id));
      if (runsCode) {
        expect(Object.values(job.permissions), `job ${id}`).not.toContain('write');
      }
    }
  });

  it('calls the Inspector (npm run smoke, scripts/smoke.mjs) and publint only in the verifying jobs', () => {
    for (const id of ['release-please', 'publish-npm', 'publish-image', 'promote-image']) {
      const text = jobText(id);
      expect(text, id).not.toContain('npm run smoke');
      expect(text, id).not.toContain('scripts/smoke.mjs');
      expect(text, id).not.toContain('publint');
      expect(text, id).not.toContain('npm ci');
    }
    expect(occurrences(workflow, 'npm run smoke')).toBe(1);
    expect(occurrences(workflow, 'scripts/smoke.mjs')).toBe(2);
    expect(jobText('verify')).toContain('scripts/smoke.mjs');
    expect(jobText('verify-image')).toContain('scripts/smoke.mjs');
  });

  it('checks out with persist-credentials false, in verify, publish-image and verify-image only', () => {
    expect(occurrences(workflow, 'persist-credentials: false')).toBe(3);
    expect(occurrences(workflow, 'actions/checkout@')).toBe(3);
    expect(occurrences(workflow, 'package-manager-cache: false')).toBe(3);
    expect(occurrences(workflow, 'actions/setup-node@')).toBe(3);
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
      'promote-image: secrets.GITHUB_TOKEN',
    ]);
    expect(occurrences(workflow, 'secrets.')).toBe(2);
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

// These cases take the real `run` script of a step out of release.yml and execute it in a scratch
// directory (bash -e, like a runner), because the release bugs that burned 0.1.1 to 0.1.3 were all
// in code that was only matched as text. Nothing here touches the network or a real registry.
describe('release workflow scripts, executed', () => {
  const work = mkdtempSync(join(tmpdir(), 'release-workflow-test-'));
  afterAll(() => {
    rmSync(work, { recursive: true, force: true });
  });
  const shim = sha256sumShim(work);
  const sha256 = (file: string): string =>
    createHash('sha256').update(readFileSync(file)).digest('hex');
  const only = (dir: string): string[] => readdirSync(dir).filter((name) => name.endsWith('.tgz'));

  /** A tiny package with no dependencies, so npm can pack and install it offline. */
  function fixturePackage(name: string): string {
    const dir = join(work, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: '@fixture/pack', version: '1.2.3', files: ['index.js'] }),
    );
    writeFileSync(join(dir, 'index.js'), 'module.exports = 1;\n');
    return dir;
  }

  const npmEnv = (): Record<string, string> => ({ npm_config_cache: join(work, 'npm-cache') });

  it('the pack step produces exactly one tarball and reports its real sha256', () => {
    const dir = fixturePackage('pack-step');
    const output = join(dir, 'github-output');
    writeFileSync(output, '');
    const script = stepScript(findStep(verifySteps, 'Pack the tarball to publish'));
    const result = runScript(script, {
      cwd: dir,
      env: { ...npmEnv(), GITHUB_OUTPUT: output },
      extraPath: shim,
    });
    expect(result.status, result.stderr).toBe(0);
    const files = only(join(dir, 'release-artifact'));
    expect(files).toHaveLength(1);
    const digest = sha256(join(dir, 'release-artifact', files[0] ?? ''));
    expect(readFileSync(output, 'utf8')).toContain(`sha256=${digest}\n`);
  });

  it('the pack step fails when the artifact directory already holds a file', () => {
    const dir = fixturePackage('pack-twice');
    const output = join(dir, 'github-output');
    writeFileSync(output, '');
    const script = stepScript(findStep(verifySteps, 'Pack the tarball to publish'));
    const env = { ...npmEnv(), GITHUB_OUTPUT: output };
    expect(runScript(script, { cwd: dir, env, extraPath: shim }).status).toBe(0);
    expect(runScript(script, { cwd: dir, env, extraPath: shim }).status).not.toBe(0);
  });

  describe('the digest check in publish-npm', () => {
    const script = stepScript(
      findStep(publishNpmSteps, 'Check the tarball is the one verify packed'),
    );
    function artifact(name: string): { dir: string; digest: string } {
      const source = fixturePackage(name);
      const output = join(source, 'github-output');
      writeFileSync(output, '');
      const packed = runScript(stepScript(findStep(verifySteps, 'Pack the tarball to publish')), {
        cwd: source,
        env: { ...npmEnv(), GITHUB_OUTPUT: output },
        extraPath: shim,
      });
      expect(packed.status, packed.stderr).toBe(0);
      const file = only(join(source, 'release-artifact'))[0] ?? '';
      return { dir: source, digest: sha256(join(source, 'release-artifact', file)) };
    }

    it('passes for the digest verify reported', () => {
      const { dir, digest } = artifact('digest-ok');
      const result = runScript(script, {
        cwd: dir,
        env: { EXPECTED_SHA256: digest },
        extraPath: shim,
      });
      expect(result.status, result.stderr).toBe(0);
    });

    it('fails for a different digest, an empty digest, a changed file and a second tarball', () => {
      const { dir, digest } = artifact('digest-bad');
      const run = (expected: string): number | null =>
        runScript(script, { cwd: dir, env: { EXPECTED_SHA256: expected }, extraPath: shim }).status;
      expect(run('0'.repeat(64))).not.toBe(0);
      expect(run('')).not.toBe(0);
      const file = join(dir, 'release-artifact', only(join(dir, 'release-artifact'))[0] ?? '');
      writeFileSync(`${join(dir, 'release-artifact', 'second')}.tgz`, readFileSync(file));
      expect(run(digest)).not.toBe(0);
      rmSync(`${join(dir, 'release-artifact', 'second')}.tgz`);
      appendFileSync(file, 'tampered');
      expect(run(digest)).not.toBe(0);
    });
  });

  describe('the tarball path expression', () => {
    /** A project directory holding release-artifact/<one tarball>, and the npm command to try. */
    function consumer(name: string): string {
      const source = fixturePackage(`${name}-source`);
      const output = join(source, 'github-output');
      writeFileSync(output, '');
      runScript(stepScript(findStep(verifySteps, 'Pack the tarball to publish')), {
        cwd: source,
        env: { ...npmEnv(), GITHUB_OUTPUT: output },
        extraPath: shim,
      });
      const dir = join(work, `${name}-consumer`);
      mkdirSync(join(dir, 'release-artifact'), { recursive: true });
      const file = only(join(source, 'release-artifact'))[0] ?? '';
      writeFileSync(
        join(dir, 'release-artifact', file),
        readFileSync(join(source, 'release-artifact', file)),
      );
      writeFileSync(join(dir, 'package.json'), '{"name":"consumer","version":"0.0.0"}');
      return dir;
    }
    const install = (expression: string): string =>
      `npm install --dry-run --offline --no-audit --no-fund --ignore-scripts ${expression}`;

    it('resolves to a local file with the ./ form the workflow uses', () => {
      const result = runScript(install(TARBALL_PATH), { cwd: consumer('good'), env: npmEnv() });
      expect(result.status, result.stderr).toBe(0);
    });

    it('would not resolve without the ./ prefix (control: the check can fail)', () => {
      const result = runScript(install(TARBALL_PATH.replace(/^\.\//, '')), {
        cwd: consumer('bad'),
        env: npmEnv(),
      });
      expect(result.status).not.toBe(0);
    });
  });

  describe('the release commit check', () => {
    const scripts = [verifySteps, publishImageSteps].map((steps) =>
      stepScript(findStep(steps, 'Check the release commit')),
    );

    function repository(version: string): { dir: string; head: string } {
      const dir = mkdtempSync(join(work, 'repo-'));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'x', version }));
      const git = (...args: string[]): string => {
        const result = spawnSync('git', args, {
          cwd: dir,
          encoding: 'utf8',
          env: { PATH: process.env.PATH ?? '', HOME: work },
        });
        expect(result.status, result.stderr).toBe(0);
        return result.stdout.trim();
      };
      git('init', '-q');
      git('add', 'package.json');
      git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'release');
      return { dir, head: git('rev-parse', 'HEAD') };
    }

    it('is the same script in verify and publish-image and reads only TAG and RELEASE_SHA', () => {
      expect(scripts[0]).toBe(scripts[1]);
      for (const steps of [verifySteps, publishImageSteps]) {
        expect(Object.keys(stepEnv(findStep(steps, 'Check the release commit'))).sort()).toEqual([
          'RELEASE_SHA',
          'TAG',
        ]);
      }
    });

    it.each(scripts.map((script, index) => [index === 0 ? 'verify' : 'publish-image', script]))(
      '%s passes only when the tag, package.json and the checked-out commit all agree',
      (_job, script) => {
        const { dir, head } = repository('1.2.3');
        const run = (TAG: string, RELEASE_SHA: string): number | null =>
          runScript(script, { cwd: dir, env: { TAG, RELEASE_SHA } }).status;
        expect(run('v1.2.3', head)).toBe(0);
        expect(run('v1.2.4', head)).not.toBe(0);
        expect(run('1.2.3', head)).not.toBe(0);
        expect(run('', head)).not.toBe(0);
        expect(run('v1.2.3', '')).not.toBe(0);
        expect(run('v1.2.3', '0'.repeat(40))).not.toBe(0);
      },
    );

    it('checks out the release commit, not the pushed one, in both jobs that build from source', () => {
      for (const steps of [verifySteps, publishImageSteps]) {
        const checkout = findStep(steps, 'Check out the release commit').lines.join('\n');
        expect(checkout).toContain('ref: ${{ needs.release-please.outputs.sha }}');
      }
      expect(jobText('release-please')).toMatch(
        /^ {6}tag_name: \$\{\{ steps\.rp\.outputs\.tag_name \}\}$/m,
      );
      expect(jobText('release-please')).toMatch(/^ {6}sha: \$\{\{ steps\.rp\.outputs\.sha \}\}$/m);
    });
  });

  describe('the image jobs, executed against a fake docker', () => {
    // A docker stand-in that logs every call and answers the few commands the scripts use.
    function fakeDocker(): { bin: string; log: string } {
      const bin = mkdtempSync(join(work, 'docker-bin-'));
      const log = join(bin, 'calls.log');
      writeFileSync(log, '');
      const file = join(bin, 'docker');
      writeFileSync(
        file,
        [
          '#!/bin/sh',
          'echo "$*" >> "$FAKE_DOCKER_LOG"',
          'case "$1 $2 $3" in',
          '  "buildx imagetools inspect") printf "%s\\n" "$FAKE_PLATFORMS" ;;',
          '  "run --rm --platform") printf "%s\\n" "$FAKE_ARCH" ;;',
          'esac',
          '',
        ].join('\n'),
      );
      chmodSync(file, 0o755);
      return { bin, log };
    }
    const DIGEST = `sha256:${'a'.repeat(64)}`;

    describe('verify-image', () => {
      const imageSteps = stepsOfJobLines(scan.jobs['verify-image']?.lines ?? []);
      const pull = stepScript(findStep(imageSteps, 'Pull the pushed image and list its platforms'));
      const arm = stepScript(findStep(imageSteps, 'Start the arm64 image'));

      it('pulls and inspects the digest, and needs both platforms in the manifest list', () => {
        const { bin, log } = fakeDocker();
        const env = { DIGEST, FAKE_DOCKER_LOG: log };
        const both = runScript(pull, {
          cwd: work,
          env: { ...env, FAKE_PLATFORMS: 'Platform: linux/amd64\nPlatform: linux/arm64' },
          extraPath: [bin],
        });
        expect(both.status, both.stderr).toBe(0);
        const calls = readFileSync(log, 'utf8');
        expect(calls).toContain(`pull ghcr.io/bateikoed/monobank-mcp@${DIGEST}`);
        expect(calls).toContain(
          `buildx imagetools inspect ghcr.io/bateikoed/monobank-mcp@${DIGEST}`,
        );
        const onlyAmd = runScript(pull, {
          cwd: work,
          env: { ...env, FAKE_PLATFORMS: 'Platform: linux/amd64' },
          extraPath: [bin],
        });
        expect(onlyAmd.status).not.toBe(0);
        const noDigest = runScript(pull, {
          cwd: work,
          env: { ...env, DIGEST: '', FAKE_PLATFORMS: 'linux/amd64 linux/arm64' },
          extraPath: [bin],
        });
        expect(noDigest.status).not.toBe(0);
      });

      it('passes only when the arm64 image reports an arm64 node', () => {
        const { bin, log } = fakeDocker();
        const env = { DIGEST, FAKE_DOCKER_LOG: log };
        const ok = runScript(arm, {
          cwd: work,
          env: { ...env, FAKE_ARCH: 'arm64' },
          extraPath: [bin],
        });
        expect(ok.status, ok.stderr).toBe(0);
        expect(readFileSync(log, 'utf8')).toContain('--platform linux/arm64');
        const wrong = runScript(arm, {
          cwd: work,
          env: { ...env, FAKE_ARCH: 'x64' },
          extraPath: [bin],
        });
        expect(wrong.status).not.toBe(0);
      });
    });

    describe('promote-image', () => {
      const promote = stepScript(
        findStep(
          stepsOfJobLines(scan.jobs['promote-image']?.lines ?? []),
          'Tag the verified digest as minor and latest',
        ),
      );

      it('points the minor and latest tags at the verified digest, never at a rebuilt image', () => {
        const { bin, log } = fakeDocker();
        const result = runScript(promote, {
          cwd: work,
          env: { TAG: 'v1.2.3', DIGEST, FAKE_DOCKER_LOG: log },
          extraPath: [bin],
        });
        expect(result.status, result.stderr).toBe(0);
        const calls = readFileSync(log, 'utf8').trim().split('\n');
        expect(calls).toHaveLength(1);
        const call = calls[0] ?? '';
        expect(call).toContain('buildx imagetools create');
        expect(call).toContain('--tag ghcr.io/bateikoed/monobank-mcp:1.2');
        expect(call).toContain('--tag ghcr.io/bateikoed/monobank-mcp:latest');
        expect(call.endsWith(`ghcr.io/bateikoed/monobank-mcp@${DIGEST}`)).toBe(true);
        expect(call).not.toContain('build ');
      });

      it('does nothing without a tag or a digest', () => {
        for (const env of [
          { TAG: '', DIGEST },
          { TAG: 'v1.2.3', DIGEST: '' },
        ]) {
          const { bin, log } = fakeDocker();
          const result = runScript(promote, {
            cwd: work,
            env: { ...env, FAKE_DOCKER_LOG: log },
            extraPath: [bin],
          });
          expect(result.status).not.toBe(0);
          expect(readFileSync(log, 'utf8')).toBe('');
        }
      });
    });
  });
});
