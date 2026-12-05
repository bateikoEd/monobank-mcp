import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assertSafeChildEnv } from './child-env.js';

// D-18: tests run against the built artifact.
export const ENTRY = fileURLToPath(new URL('../../dist/index.js', import.meta.url));

export interface RawSessionResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  exitMs: number;
}

export interface RawSessionOptions {
  // Merged over { PATH } only, never over process.env, so a developer's real
  // MONOBANK_TOKEN cannot reach the child (research Pitfall 5).
  env: Record<string, string>;
  // The first message must be the initialize request.
  messages: object[];
  waitForIds: number[];
  timeoutMs?: number;
}

function responseIds(stdout: string): Set<number> {
  const ids = new Set<number>();
  for (const line of stdout.split('\n')) {
    if (line === '') continue;
    try {
      const parsed = JSON.parse(line) as { id?: unknown; method?: unknown };
      if (typeof parsed.id === 'number' && parsed.method === undefined) ids.add(parsed.id);
    } catch {
      // Junk lines are the purity assertion's business, not the session driver's.
    }
  }
  return ids;
}

// F-9: the only e2e spawn paths are runRawSession and createServerTransport, and both refuse an
// unsafe env before any process exists. Throws synchronously, not as a rejected promise.
export function runRawSession(options: RawSessionOptions): Promise<RawSessionResult> {
  const { env, messages, waitForIds, timeoutMs = 10_000 } = options;
  assertSafeChildEnv(env);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [ENTRY], {
      env: { PATH: process.env.PATH ?? '', ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let sentRest = false;
    let stdinEndedAt = 0;
    let settled = false;

    const [first, ...rest] = messages;
    const firstId = (first as { id?: number } | undefined)?.id;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      const have = responseIds(stdout);
      const missing = waitForIds.filter((id) => !have.has(id));
      reject(
        new Error(
          `raw session timed out after ${String(timeoutMs)} ms; missing response ids: ${missing.join(', ')}`,
        ),
      );
    }, timeoutMs);

    const advance = (): void => {
      const have = responseIds(stdout);
      if (!sentRest && firstId !== undefined && have.has(firstId)) {
        sentRest = true;
        for (const message of rest) child.stdin.write(`${JSON.stringify(message)}\n`);
      }
      if (sentRest && stdinEndedAt === 0 && waitForIds.every((id) => have.has(id))) {
        stdinEndedAt = Date.now();
        child.stdin.end();
      }
    };

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      advance();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    // WR-01: close, not exit, so a late stderr write is collected before the canary assertions.
    child.on('close', (exitCode) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const exitMs = stdinEndedAt === 0 ? -1 : Date.now() - stdinEndedAt;
      resolve({ stdout, stderr, exitCode, exitMs });
    });

    if (first !== undefined) child.stdin.write(`${JSON.stringify(first)}\n`);
  });
}

/**
 * The SDK client transport for dist/index.js with exactly the given env (never process.env, so a
 * developer's own MONOBANK_TOKEN cannot reach the child). Not started: the client's connect does
 * that. Throws synchronously for an unsafe env, before any process is spawned.
 */
export function createServerTransport(env: Record<string, string>): StdioClientTransport {
  assertSafeChildEnv(env);
  return new StdioClientTransport({
    command: process.execPath,
    args: [ENTRY],
    env,
    stderr: 'pipe',
  });
}

export function runNodeScript(
  scriptPath: string,
): Promise<{ stdout: string; exitCode: number | null }> {
  return new Promise((resolve, reject) => {
    // F6: a PATH-only env, like runRawSession, so no parent secret reaches the child by default.
    const child = spawn(process.execPath, [scriptPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH ?? '' },
    });
    let stdout = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (exitCode) => {
      resolve({ stdout, exitCode });
    });
  });
}
