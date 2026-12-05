import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Step extraction for the workflow guards, on top of the line scanner in workflow-guard.ts. It lets
// a test take the real `run` script of a named step out of a workflow file and execute it, so the
// release path is exercised and not only matched as text. It understands the block style this
// repository writes: steps are `- name:` list items at six spaces, keys at eight, a run block
// scalar's content at ten.

export interface WorkflowStep {
  name: string;
  /** Every raw line of the step, starting with its `- ` line. */
  lines: string[];
}

/** Splits a job's lines (from the scanner) into steps; lines before the first step are dropped. */
export function stepsOfJobLines(jobLines: readonly string[]): WorkflowStep[] {
  const steps: WorkflowStep[] = [];
  let current: WorkflowStep | undefined;
  let inSteps = false;
  for (const line of jobLines) {
    if (/^ {4}steps:\s*$/.test(line)) {
      inSteps = true;
      continue;
    }
    if (!inSteps) continue;
    if (/^ {6}- /.test(line)) {
      const name = /^ {6}- name:\s*(.*)$/.exec(line)?.[1]?.trim() ?? '';
      current = { name, lines: [line] };
      steps.push(current);
    } else if (current !== undefined) {
      const named = /^ {8}name:\s*(.*)$/.exec(line);
      if (named !== null && current.name === '') current.name = named[1]?.trim() ?? '';
      current.lines.push(line);
    }
  }
  return steps;
}

export function findStep(steps: readonly WorkflowStep[], name: string): WorkflowStep {
  const step = steps.find((candidate) => candidate.name === name);
  if (step === undefined) {
    throw new Error(
      `no step named ${JSON.stringify(name)}; have ${steps.map((s) => s.name).join(', ')}`,
    );
  }
  return step;
}

/** The `run` script of a step: a block scalar dedented, or the single-line value. */
export function stepScript(step: WorkflowStep): string {
  const index = step.lines.findIndex(
    (line) => /^ {8}(?:- )?run:/.test(line) || /^ {6}- run:/.test(line),
  );
  if (index === -1) throw new Error(`step ${step.name} has no run key`);
  const head = (step.lines[index] ?? '').replace(/^\s*(?:- )?run:\s*/, '');
  if (!/^[|>][+-]?$/.test(head)) return head.trim();
  const body: string[] = [];
  for (const line of step.lines.slice(index + 1)) {
    if (line.trim() !== '' && !line.startsWith(' '.repeat(10))) break;
    body.push(line);
  }
  return `${body
    .map((line) => line.slice(10))
    .join('\n')
    .trimEnd()}\n`;
}

/** The `env:` map of a step (the variable names and their raw values). */
export function stepEnv(step: WorkflowStep): Record<string, string> {
  const env: Record<string, string> = {};
  const start = step.lines.findIndex((line) => /^ {8}env:\s*$/.test(line));
  if (start === -1) return env;
  for (const line of step.lines.slice(start + 1)) {
    const match = /^ {10}([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/.exec(line);
    if (match === null) break;
    env[match[1] ?? ''] = (match[2] ?? '').trim();
  }
  return env;
}

export interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

/**
 * Runs a step's script the way a GitHub runner does (`bash -e`), in `cwd`, with a PATH and HOME
 * environment plus `env`. `extraPath` directories are put in front of PATH.
 */
export function runScript(
  script: string,
  options: { cwd: string; env?: Record<string, string>; extraPath?: string[] },
): RunResult {
  const path = [...(options.extraPath ?? []), process.env.PATH ?? ''].join(':');
  const result = spawnSync('bash', ['-e', '-c', script], {
    cwd: options.cwd,
    env: { PATH: path, HOME: process.env.HOME ?? '', ...options.env },
    encoding: 'utf8',
    timeout: 120_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/**
 * A directory to put on PATH that provides `sha256sum` on a machine that only has `shasum`
 * (macOS), so a script written for the Linux runner runs unchanged. Empty list when the real one exists.
 */
export function sha256sumShim(dir: string): string[] {
  if (spawnSync('sha256sum', ['--version'], { encoding: 'utf8' }).error === undefined) return [];
  const bin = join(dir, 'shim-bin');
  mkdirSync(bin, { recursive: true });
  const file = join(bin, 'sha256sum');
  writeFileSync(file, '#!/bin/sh\nexec shasum -a 256 "$@"\n');
  chmodSync(file, 0o755);
  return [bin];
}
