import { describe, expect, it } from 'vitest';
import { scanWorkflow } from '../helpers/workflow-guard.js';

// Self-tests of the workflow scanner on inline YAML fixtures. Expression text is written in plain
// strings (not template literals), so the dollar-brace opener stays literal.
function yaml(...lines: string[]): string {
  return `${lines.join('\n')}\n`;
}

describe('scanWorkflow', () => {
  describe('expressions', () => {
    it('records an expression on a run line with key run', () => {
      const scan = scanWorkflow(
        yaml(
          'jobs:',
          '  build:',
          '    steps:',
          '      - name: echo',
          '        run: echo ${{ github.ref }}',
        ),
      );
      expect(scan.expressions).toHaveLength(1);
      expect(scan.expressions[0]).toMatchObject({
        expr: 'github.ref',
        key: 'run',
        parentKey: 'steps',
        job: 'build',
        inRunBlock: false,
        line: 5,
      });
    });

    it('records an expression on a "- run:" list-item line with key run', () => {
      const scan = scanWorkflow(
        yaml('jobs:', '  build:', '    steps:', '      - run: echo ${{ github.ref }}'),
      );
      expect(scan.expressions[0]).toMatchObject({ expr: 'github.ref', key: 'run' });
    });

    it('records an expression inside a run block scalar and ends the block at the next step', () => {
      const scan = scanWorkflow(
        yaml(
          'jobs:',
          '  build:',
          '    steps:',
          '      - run: |',
          '          echo start',
          '          echo ${{ github.ref }}',
          '',
          '          echo end',
          '      - name: after',
          '        with:',
          '          ref: ${{ github.sha }}',
        ),
      );
      expect(scan.expressions).toHaveLength(2);
      expect(scan.expressions[0]).toMatchObject({
        expr: 'github.ref',
        key: 'run',
        inRunBlock: true,
        line: 6,
      });
      expect(scan.expressions[1]).toMatchObject({
        expr: 'github.sha',
        key: 'ref',
        parentKey: 'with',
        inRunBlock: false,
      });
    });

    it('treats a folded scalar (run: >-) like a literal block', () => {
      const scan = scanWorkflow(
        yaml(
          'jobs:',
          '  build:',
          '    steps:',
          '      - name: folded',
          '        run: >-',
          '          echo one',
          '          ${{ github.ref }}',
          '      - name: next',
          '        run: echo ok',
        ),
      );
      expect(scan.expressions).toHaveLength(1);
      expect(scan.expressions[0]).toMatchObject({ key: 'run', inRunBlock: true });
    });

    it('treats a continuation line of a plain run value as run code', () => {
      const scan = scanWorkflow(
        yaml(
          'jobs:',
          '  build:',
          '    steps:',
          '      - name: plain',
          '        run: echo one',
          '          ${{ github.ref }}',
        ),
      );
      expect(scan.expressions[0]).toMatchObject({ key: 'run', inRunBlock: true });
    });

    it('ignores an expression in a comment outside a run block', () => {
      const scan = scanWorkflow(
        yaml(
          'jobs:',
          '  build:',
          '    steps:',
          '      # note: ${{ github.ref }} would be unsafe in a shell',
          '      - run: echo ok',
        ),
      );
      expect(scan.expressions).toEqual([]);
    });

    it('records an expression in a comment inside a run block (GitHub substitutes the whole string)', () => {
      const scan = scanWorkflow(
        yaml(
          'jobs:',
          '  build:',
          '    steps:',
          '      - run: |',
          '          # ${{ github.ref }}',
          '          echo ok',
        ),
      );
      expect(scan.expressions).toHaveLength(1);
      expect(scan.expressions[0]).toMatchObject({ key: 'run', inRunBlock: true });
    });

    it('records an env value with its key and parent env', () => {
      const scan = scanWorkflow(
        yaml(
          'jobs:',
          '  ci:',
          '    steps:',
          '      - name: check',
          '        env:',
          '          X: ${{ needs.a.result }}',
          '        run: test "$X" = success',
        ),
      );
      expect(scan.expressions).toHaveLength(1);
      expect(scan.expressions[0]).toMatchObject({
        expr: 'needs.a.result',
        key: 'X',
        parentKey: 'env',
        job: 'ci',
        inRunBlock: false,
      });
    });

    it('records two expressions on a concurrency group line, both with key group', () => {
      const scan = scanWorkflow(
        yaml(
          'concurrency:',
          '  group: ci-${{ github.workflow }}-${{ github.ref }}',
          '  cancel-in-progress: true',
        ),
      );
      expect(scan.expressions.map((e) => [e.expr, e.key, e.parentKey, e.job])).toEqual([
        ['github.workflow', 'group', 'concurrency', ''],
        ['github.ref', 'group', 'concurrency', ''],
      ]);
    });

    it('records a name and an if expression with their keys', () => {
      const scan = scanWorkflow(
        yaml(
          'jobs:',
          '  test:',
          '    name: test (node ${{ matrix.node }})',
          '    if: ${{ always() }}',
        ),
      );
      expect(scan.expressions.map((e) => [e.expr, e.key])).toEqual([
        ['matrix.node', 'name'],
        ['always()', 'if'],
      ]);
    });

    it('records an unterminated expression instead of dropping it', () => {
      const scan = scanWorkflow(yaml('jobs:', '  a:', '    if: ${{ github.ref'));
      expect(scan.expressions).toHaveLength(1);
      expect(scan.expressions[0]?.expr).toBe('github.ref');
    });
  });

  describe('structure', () => {
    const doc = yaml(
      'name: sample',
      'on:',
      '  push:',
      '    branches: [master]',
      '  pull_request:',
      'permissions:',
      '  contents: read',
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      '    permissions:',
      '      contents: read',
      '      id-token: write',
      '    steps:',
      '      - uses: actions/checkout@v7',
      '        with:',
      '          ref: ${{ github.sha }}',
      '  deploy:',
      '    permissions: { contents: read, packages: write }',
      '    steps:',
      '      - name: pinned',
      '        uses: some/action@0123456789abcdef0123456789abcdef01234567 # v1.2.3',
      '        with:',
      '          password: ${{ secrets.GITHUB_TOKEN }}',
    );
    const scan = scanWorkflow(doc);

    it('attributes expressions to their job', () => {
      expect(scan.expressions.map((e) => [e.expr, e.job])).toEqual([
        ['github.sha', 'build'],
        ['secrets.GITHUB_TOKEN', 'deploy'],
      ]);
    });

    it('returns the top-level and the per-job permissions maps', () => {
      expect(scan.topPermissions).toEqual({ contents: 'read' });
      expect(scan.jobs.build?.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
      expect(scan.jobs.deploy?.permissions).toEqual({ contents: 'read', packages: 'write' });
    });

    it('returns the triggers under on', () => {
      expect(scan.triggers).toEqual(['push', 'pull_request']);
    });

    it('returns uses lines with their job and the raw reference', () => {
      expect(scan.uses).toEqual([
        { job: 'build', ref: 'actions/checkout@v7', line: 15 },
        {
          job: 'deploy',
          ref: 'some/action@0123456789abcdef0123456789abcdef01234567 # v1.2.3',
          line: 21,
        },
      ]);
    });

    it('returns each job as its own slice of lines', () => {
      expect(Object.keys(scan.jobs)).toEqual(['build', 'deploy']);
      expect(scan.jobs.build?.lines.join('\n')).toContain('id-token: write');
      expect(scan.jobs.build?.lines.join('\n')).not.toContain('packages: write');
      expect(scan.jobs.deploy?.lines.join('\n')).toContain('packages: write');
      expect(scan.jobs.deploy?.lines.join('\n')).not.toContain('id-token: write');
    });

    it('reads inline trigger forms', () => {
      expect(scanWorkflow(yaml('on: push', 'jobs:')).triggers).toEqual(['push']);
      expect(scanWorkflow(yaml('on: [push, pull_request]', 'jobs:')).triggers).toEqual([
        'push',
        'pull_request',
      ]);
    });

    it('reads a scalar top-level permissions value', () => {
      expect(scanWorkflow(yaml('permissions: read-all', 'jobs:')).topPermissions).toEqual({
        '*': 'read-all',
      });
    });
  });
});
