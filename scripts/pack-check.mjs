// scripts/pack-check.mjs (dev and CI only, not shipped)
//
// Packs the real npm tarball into a temporary directory, installs it into a second empty
// temporary directory, starts the installed `monobank-mcp` bin with `npx --no` from there and
// completes the MCP handshake and tools/list. Run after `npm run build`:
//
//   node scripts/pack-check.mjs [--expected <file>]
//
// Exit codes: 0 pass, 1 failed check, 2 refused to run (no build, bad arguments).
// Needs network access to the npm registry (the clean install resolves the runtime dependencies);
// it is therefore a separate script and not part of `npm test` (D-18).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const SCRIPT = fileURLToPath(import.meta.url);
const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const ENTRY = join(ROOT, 'dist', 'index.js');
let EXPECTED_TOOLS_PATH = join(ROOT, 'test', 'matrix', 'expected-tools.json');
const BIN_NAME = 'monobank-mcp';
const SERVER_NAME = 'monobank-mcp';
const PACKAGE_DIR = 'node_modules/@bateikoed/monobank-mcp';
const TMP_PREFIX = 'monobank-pack-check-';
const PACK_TIMEOUT_MS = 120_000;
const INSTALL_TIMEOUT_MS = 180_000;
const HANDSHAKE_TIMEOUT_MS = 60_000;

// D-14: the tarball content policy is data, so Phase 6 extends it in one place. Phase 6 adds
// README, LICENSE, SECURITY.md and CHANGELOG to ALLOW (npm always packs README and LICENSE).
const REQUIRED = ['package.json', 'dist/index.js'];
const ALLOW = [/^package\.json$/, /^dist\/.+\.js$/, /^dist\/.+\.js\.map$/];
const DENY = [
  /^src\//,
  /^test\//,
  /^scripts\//,
  /^\.planning\//,
  /^\.claude\//,
  /^\.github\//,
  /(^|\/)\.env/,
  /\.tgz$/,
  /tsconfig/,
];
const ABSOLUTE_SOURCE = /^(\/|[A-Za-z]:[\\/]|file:)/;

class CheckFailure extends Error {}

/** Prints a specific message, marks the run as failed and unwinds to the main flow. */
function fail(kind, detail) {
  process.stderr.write(`pack-check: ${kind}: ${detail}\n`);
  process.exitCode = 1;
  throw new CheckFailure(kind);
}

/** The only environment any child ever sees (D-13): no token, no parent environment object. */
function childEnv(cacheDir) {
  return {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    npm_config_cache: cacheDir,
  };
}

function tail(text, lines = 20) {
  return text.trimEnd().split('\n').slice(-lines).join('\n');
}

/**
 * Spawns a child in its own process group and kills the whole group on timeout, so a hung
 * npm, npx or server grandchild cannot outlive the check (D-16, Pitfall 4).
 */
function run(command, args, { cwd, env, timeoutMs, label }) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // The group already exited.
      }
      reject(
        Object.assign(new Error(`${label} timed out after ${String(timeoutMs)} ms`), {
          timedOut: true,
        }),
      );
    }, timeoutMs);
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({ code, stdout, stderr });
    });
  });
}

/** Policy over the `npm pack --json` file list, run before the install so it costs no network. */
function checkPolicy(paths) {
  const problems = [];
  for (const required of REQUIRED) {
    if (!paths.includes(required)) problems.push(`missing required path ${required}`);
  }
  for (const path of paths) {
    if (DENY.some((rule) => rule.test(path))) problems.push(`denied path ${path}`);
    else if (!ALLOW.some((rule) => rule.test(path))) problems.push(`path not allowed ${path}`);
  }
  if (problems.length > 0) fail('unexpected tarball content', problems.join('; '));
}

function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listFiles(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

/** Source maps must be relative and carry no sources; no file may embed the repository path. */
function checkInstalledFiles(dir) {
  const problems = [];
  const rootWithoutSeparator = ROOT.replace(/[\\/]+$/, '');
  for (const file of listFiles(dir)) {
    const shown = file.slice(dir.length + 1);
    const text = readFileSync(file, 'utf8');
    if (text.includes(rootWithoutSeparator)) {
      problems.push(`${shown} contains the repository path`);
    }
    if (!file.endsWith('.map')) continue;
    let map;
    try {
      map = JSON.parse(text);
    } catch {
      problems.push(`${shown} is not valid JSON`);
      continue;
    }
    const sources = Array.isArray(map.sources) ? map.sources : [];
    const roots = typeof map.sourceRoot === 'string' ? [map.sourceRoot] : [];
    if ([...roots, ...sources].some((entry) => ABSOLUTE_SOURCE.test(String(entry)))) {
      problems.push(`${shown} has an absolute sourceRoot or source`);
    }
    if ('sourcesContent' in map) problems.push(`${shown} has sourcesContent`);
  }
  if (problems.length > 0) fail('unexpected tarball content', problems.join('; '));
}

/** Runs inside the detached child: npx and the server are killed together with this process group. */
async function handshakeChild(installDir, cacheDir) {
  const transport = new StdioClientTransport({
    command: 'npx',
    // `--no`, never the auto-install flag: a bare npx could fetch an unrelated registry package
    // of the same name (Pitfall 1, T-05-15).
    args: ['--no', BIN_NAME],
    cwd: installDir,
    env: childEnv(cacheDir),
    stderr: 'pipe',
  });
  transport.stderr?.on('data', (chunk) => {
    process.stderr.write(chunk);
  });
  const client = new Client({ name: 'monobank-pack-check', version: '0.0.0' });
  await client.connect(transport);
  const listed = await client.listTools();
  const serverName = client.getServerVersion()?.name;
  process.stdout.write(
    `${JSON.stringify({ serverName, tools: listed.tools.map((tool) => tool.name) })}\n`,
  );
  await client.close();
}

function parseArguments(args) {
  if (args.length === 0) return;
  const [flag, value, ...rest] = args;
  if (flag !== '--expected' || value === undefined || rest.length > 0) {
    process.stderr.write('pack-check: usage: node scripts/pack-check.mjs [--expected <file>]\n');
    process.exitCode = 2;
    return false;
  }
  EXPECTED_TOOLS_PATH = resolve(value);
}

async function main() {
  if (parseArguments(process.argv.slice(2)) === false) return;
  if (!existsSync(ENTRY)) {
    process.stderr.write('pack-check: dist/index.js is missing: run npm run build first\n');
    process.exitCode = 2;
    return;
  }

  const packDir = mkdtempSync(join(tmpdir(), `${TMP_PREFIX}pack-`));
  const installDir = mkdtempSync(join(tmpdir(), `${TMP_PREFIX}install-`));
  const cacheDir = mkdtempSync(join(tmpdir(), `${TMP_PREFIX}cache-`));
  try {
    const env = childEnv(cacheDir);

    let packed;
    try {
      const result = await run('npm', ['pack', '--pack-destination', packDir, '--json'], {
        cwd: ROOT,
        env,
        timeoutMs: PACK_TIMEOUT_MS,
        label: 'npm pack',
      });
      if (result.code !== 0) fail('pack failed', tail(result.stderr));
      packed = JSON.parse(result.stdout)[0];
      if (typeof packed?.filename !== 'string' || !Array.isArray(packed.files)) {
        throw new SyntaxError('npm pack --json had no filename or files');
      }
    } catch (error) {
      if (error instanceof CheckFailure) throw error;
      fail('pack failed', error instanceof Error ? error.message : String(error));
    }
    const packedPaths = packed.files.map((file) => file.path);
    checkPolicy(packedPaths);

    writeFileSync(
      join(installDir, 'package.json'),
      JSON.stringify({ name: 'monobank-pack-check-scratch', version: '0.0.0', private: true }),
    );
    try {
      const result = await run(
        'npm',
        ['install', '--no-audit', '--no-fund', join(packDir, packed.filename)],
        { cwd: installDir, env, timeoutMs: INSTALL_TIMEOUT_MS, label: 'npm install' },
      );
      if (result.code !== 0) fail('install failed', tail(result.stderr));
      if (!existsSync(join(installDir, PACKAGE_DIR, 'dist', 'index.js'))) {
        fail('install failed', `${PACKAGE_DIR}/dist/index.js is missing after install`);
      }
    } catch (error) {
      if (error instanceof CheckFailure) throw error;
      fail('install failed', error instanceof Error ? error.message : String(error));
    }
    checkInstalledFiles(join(installDir, PACKAGE_DIR));

    let outcome;
    try {
      outcome = await run(process.execPath, [SCRIPT, '--handshake-child', installDir, cacheDir], {
        cwd: installDir,
        env,
        timeoutMs: HANDSHAKE_TIMEOUT_MS,
        label: 'handshake',
      });
    } catch (error) {
      fail('handshake timed out', error instanceof Error ? error.message : String(error));
    }
    if (outcome.code !== 0) fail('bin did not start', tail(outcome.stderr));
    let reply;
    try {
      reply = JSON.parse(tail(outcome.stdout, 1));
    } catch {
      fail('bin did not start', `unreadable handshake output: ${tail(outcome.stdout, 3)}`);
    }
    if (reply.serverName !== SERVER_NAME) {
      fail('wrong server', `expected ${SERVER_NAME}, got ${String(reply.serverName)}`);
    }
    const expected = JSON.parse(readFileSync(EXPECTED_TOOLS_PATH, 'utf8')).sort();
    const got = [...reply.tools].sort();
    if (JSON.stringify(expected) !== JSON.stringify(got)) {
      fail('wrong tool list', `expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`);
    }

    process.stdout.write(
      `pack-check: passed (${String(packedPaths.length)} files packed, tools: ${got.join(', ')})\n`,
    );
  } finally {
    for (const dir of [packDir, installDir, cacheDir])
      rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[2] === '--handshake-child') {
  const [, , , installDir, cacheDir] = process.argv;
  handshakeChild(installDir, cacheDir).then(
    () => {
      process.exit(0);
    },
    (error) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exit(1);
    },
  );
} else {
  main().catch((error) => {
    if (!(error instanceof CheckFailure)) {
      process.stderr.write(`pack-check: unexpected error: ${String(error)}\n`);
      process.exitCode = 1;
    }
  });
}
