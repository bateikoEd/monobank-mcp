import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export interface ScriptResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** The repository root, as a path with no trailing separator. */
export const ROOT = fileURLToPath(new URL('../../', import.meta.url)).replace(/[\\/]+$/, '');

/**
 * Runs a repository script with node and a PATH and HOME only environment, so no developer secret
 * reaches the child (the same rule as the scripts themselves). `extraEnv` adds named variables.
 */
export function runScript(
  script: string,
  args: readonly string[],
  options: { cwd?: string; extraEnv?: Record<string, string>; timeoutMs?: number } = {},
): ScriptResult {
  const result = spawnSync(process.execPath, [`${ROOT}/${script}`, ...args], {
    cwd: options.cwd ?? ROOT,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      ...options.extraEnv,
    },
    encoding: 'utf8',
    timeout: options.timeoutMs ?? 60_000,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
