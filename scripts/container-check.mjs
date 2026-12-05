// scripts/container-check.mjs (dev and CI only, not shipped)
//
// Image-level assertions for the container (D-02, D-04, D-06, D-18). The main one: a token offered
// at build time as a build argument must never land in the image metadata or history. Run:
//
//   node scripts/container-check.mjs <image-tag> [--no-build]
//
// Without --no-build the image is built first from the repository root with a random canary build
// argument named after the token. The Dockerfile declares no such argument, so Docker only warns;
// if anyone later declares it or copies it into the environment, the canary appears in the image
// metadata and the check fails. With --no-build an existing image (for example the published one)
// is inspected and the canary check is skipped.
//
// Exit codes: 0 pass, 1 failed check, 2 refused to run (token or base URL set, missing tag,
// docker unavailable, bad arguments), 130 and 143 after SIGINT and SIGTERM.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { policyProblems } from './package-policy.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TOKEN_VARIABLE = 'MONOBANK_TOKEN';
const BASE_URL_VARIABLE = 'MONOBANK_API_BASE_URL';
const LABEL_NAME = 'io.modelcontextprotocol.server.name';
const BUILD_TIMEOUT_MS = 600_000;
const DOCKER_TIMEOUT_MS = 120_000;

const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
const PACKAGE_DIR = `/app/node_modules/${pkg.name}`;
const lock = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8'));

// Runs inside the image: every installed package under /app/node_modules as `node_modules/...` path
// (the same keys package-lock.json uses) and its version. Plain JavaScript in one argument.
const LIST_INSTALLED = `
const fs = require('node:fs');
const path = require('node:path');
const found = {};
function walk(dir, key) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === '.bin') continue;
    const sub = path.join(dir, entry.name);
    if (entry.name.startsWith('@')) { walk(sub, key); continue; }
    const scoped = path.basename(dir).startsWith('@') ? path.basename(dir) + '/' + entry.name : entry.name;
    const here = key + '/' + scoped;
    const manifest = path.join(sub, 'package.json');
    if (fs.existsSync(manifest)) found[here] = JSON.parse(fs.readFileSync(manifest, 'utf8')).version;
    const nested = path.join(sub, 'node_modules');
    if (fs.existsSync(nested)) walk(nested, here + '/node_modules');
  }
}
walk('/app/node_modules', 'node_modules');
process.stdout.write(JSON.stringify(found));
`;

/** Problems between the installed runtime packages and the lockfile entries they must come from. */
function lockProblems(installed) {
  const problems = [];
  const own = `node_modules/${pkg.name}`;
  for (const [key, version] of Object.entries(installed)) {
    if (key === own) continue;
    const entry = lock.packages?.[key];
    if (entry === undefined) problems.push(`${key} is installed but not in package-lock.json`);
    else if (entry.dev === true) problems.push(`${key} is a dev dependency in the lockfile`);
    else if (entry.version !== version)
      problems.push(`${key} is ${version}, the lockfile has ${entry.version}`);
  }
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    if (key === '' || entry.dev === true || entry.optional === true || entry.peer === true)
      continue;
    if (!(key in installed)) problems.push(`${key} is in the lockfile but not installed`);
  }
  return problems;
}

let failures = 0;
let checks = 0;
let skipped = 0;

// Live detached docker process groups, killed on SIGINT and SIGTERM.
const liveGroups = new Set();

/** Kills a whole process group, ignoring a group that is already empty. */
function killGroup(pid) {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // The group already exited.
  }
}

function refuse(message) {
  process.stderr.write(`container-check: refusing to run: ${message}\n`);
  process.exit(2);
}

/** The only environment any child ever sees: no token, no parent environment object. */
function childEnv() {
  return { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' };
}

/**
 * Spawns docker in its own process group, kills the group on timeout and resolves on close (not
 * exit) so the pipes are drained before the output is read.
 */
function docker(args, timeoutMs = DOCKER_TIMEOUT_MS) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('docker', args, {
      cwd: ROOT,
      env: childEnv(),
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (child.pid !== undefined) liveGroups.add(child.pid);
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
      if (child.pid !== undefined) killGroup(child.pid);
      reject(new Error(`docker ${args[0] ?? ''} timed out after ${String(timeoutMs)} ms`));
    }, timeoutMs);
    child.on('error', (error) => {
      if (child.pid !== undefined) liveGroups.delete(child.pid);
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      if (child.pid !== undefined) {
        liveGroups.delete(child.pid);
        killGroup(child.pid);
      }
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({ code, stdout, stderr });
    });
  });
}

function check(label, ok, detail) {
  checks += 1;
  if (ok) {
    process.stdout.write(`ok - ${label}\n`);
  } else {
    failures += 1;
    process.stdout.write(`not ok - ${label}${detail ? `: ${detail}` : ''}\n`);
  }
}

function skip(label) {
  skipped += 1;
  process.stdout.write(`skipped - ${label}\n`);
}

function lastLines(text, count = 15) {
  return text.trimEnd().split('\n').slice(-count).join('\n');
}

/** Runs a docker command and returns trimmed stdout, or undefined (after a failed check) on error. */
async function capture(label, args) {
  try {
    const result = await docker(args);
    if (result.code !== 0) {
      check(
        label,
        false,
        `docker ${args[0] ?? ''} exited ${String(result.code)}: ${lastLines(result.stderr, 3)}`,
      );
      return undefined;
    }
    return result.stdout.trim();
  } catch (error) {
    check(label, false, error instanceof Error ? error.message : String(error));
    return undefined;
  }
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function build(tag, canary) {
  const result = await docker(
    ['build', '--build-arg', `${TOKEN_VARIABLE}=${canary}`, '-t', tag, '.'],
    BUILD_TIMEOUT_MS,
  );
  if (result.code !== 0) {
    const output = `${result.stdout}\n${result.stderr}`.split(canary).join('<canary>');
    process.stderr.write(`container-check: docker build failed:\n${lastLines(output)}\n`);
    process.stdout.write('container-check: FAILED (build)\n');
    process.exitCode = 1;
    return false;
  }
  return true;
}

async function main() {
  const argv = process.argv.slice(2);
  let noBuild = false;
  let tag;
  for (const arg of argv) {
    if (arg === '--no-build') noBuild = true;
    else if (tag === undefined && !arg.startsWith('-')) tag = arg;
    else
      refuse(
        `unknown argument ${JSON.stringify(arg)}; usage: node scripts/container-check.mjs <image-tag> [--no-build]`,
      );
  }
  if (tag === undefined)
    refuse('missing image tag; usage: node scripts/container-check.mjs <image-tag> [--no-build]');
  for (const variable of [TOKEN_VARIABLE, BASE_URL_VARIABLE]) {
    if (process.env[variable] !== undefined) {
      refuse(`${variable} is set in this environment; run with it unset (env -u ${variable} ...)`);
    }
  }
  for (const [signal, code] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ]) {
    process.once(signal, () => {
      for (const pid of liveGroups) killGroup(pid);
      process.exit(code);
    });
  }
  try {
    const version = await docker(['version']);
    if (version.code !== 0) refuse('docker is not available (docker version failed)');
  } catch {
    refuse('docker is not available (docker version could not run)');
  }

  const canary = `container-check-canary-${randomBytes(12).toString('hex')}`;
  if (!noBuild && !(await build(tag, canary))) return;

  const config = await capture('image config is readable', [
    'image',
    'inspect',
    '--format',
    '{{json .Config}}',
    tag,
  ]);
  const parsed = config === undefined ? undefined : parseJson(config);
  if (parsed === undefined) {
    if (config !== undefined) check('image config is JSON', false, lastLines(config, 2));
    process.stdout.write(
      `container-check: FAILED (${String(failures)} of ${String(checks)} checks)\n`,
    );
    process.exitCode = 1;
    return;
  }

  check('Config.User is node', parsed.User === 'node', `got ${JSON.stringify(parsed.User)}`);
  const uid = await capture('uid lookup', ['run', '--rm', '--entrypoint', 'id', tag, '-u']);
  if (uid !== undefined)
    check('uid inside the image is 1000', uid === '1000', `got ${JSON.stringify(uid)}`);

  const env = Array.isArray(parsed.Env) ? parsed.Env : [];
  check(
    'no MONOBANK entry in the image environment',
    !env.some((entry) => String(entry).includes('MONOBANK')),
  );

  const inspectText = await capture('inspect output is readable', ['image', 'inspect', tag]);
  const historyText = await capture('history output is readable', [
    'history',
    '--no-trunc',
    '--format',
    '{{.CreatedBy}}',
    tag,
  ]);
  if (inspectText !== undefined && historyText !== undefined) {
    const combined = `${inspectText}\n${historyText}`;
    check('image inspect and history never name MONOBANK', !combined.includes('MONOBANK'));
    if (noBuild) {
      skip('build-argument canary absent from inspect and history (needs a build)');
    } else {
      check('build-argument canary absent from inspect and history', !combined.includes(canary));
    }
  }

  const label = parsed.Labels?.[LABEL_NAME];
  check(
    `label ${LABEL_NAME} equals mcpName`,
    label === pkg.mcpName,
    `got ${JSON.stringify(label)}`,
  );

  const entrypoint = parsed.Entrypoint;
  check(
    'entrypoint is an exec-form node command',
    Array.isArray(entrypoint) &&
      entrypoint[0] === 'node' &&
      !entrypoint.some((part) =>
        ['npm', 'npx', 'sh', 'bash', '/bin/sh', '/bin/bash'].includes(part),
      ),
    `got ${JSON.stringify(entrypoint)}`,
  );
  const cmd = parsed.Cmd;
  check(
    'no CMD',
    cmd === null || cmd === undefined || (Array.isArray(cmd) && cmd.length === 0),
    `got ${JSON.stringify(cmd)}`,
  );

  const files = await capture('package file list', [
    'run',
    '--rm',
    '--entrypoint',
    'find',
    tag,
    PACKAGE_DIR,
    '-type',
    'f',
  ]);
  if (files !== undefined) {
    const paths = files
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => line.slice(PACKAGE_DIR.length + 1));
    const problems = policyProblems(paths);
    check(
      'installed package files pass the shared tarball policy',
      problems.length === 0,
      problems.join('; '),
    );
  }

  const installedText = await capture('installed package list', [
    'run',
    '--rm',
    '--entrypoint',
    'node',
    tag,
    '-e',
    LIST_INSTALLED,
  ]);
  const installed = installedText === undefined ? undefined : parseJson(installedText);
  if (installed !== undefined) {
    const problems = lockProblems(installed);
    check(
      'runtime dependencies are exactly the lockfile versions',
      problems.length === 0 && Object.keys(installed).length > 1,
      problems.join('; '),
    );
  }

  const npmrc = await capture('.npmrc search', [
    'run',
    '--rm',
    '--entrypoint',
    'find',
    tag,
    '/app',
    '-name',
    '.npmrc',
  ]);
  if (npmrc !== undefined) check('no .npmrc under /app', npmrc === '', npmrc);

  const suffix = skipped > 0 ? `, ${String(skipped)} skipped` : '';
  process.stdout.write(
    failures === 0
      ? `container-check: passed (${String(checks)} checks${suffix})\n`
      : `container-check: FAILED (${String(failures)} of ${String(checks)} checks)\n`,
  );
  process.exitCode = failures === 0 ? 0 : 1;
}

main().catch((error) => {
  process.stderr.write(
    `container-check: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.stdout.write('container-check: FAILED (script error)\n');
  process.exitCode = 1;
});
