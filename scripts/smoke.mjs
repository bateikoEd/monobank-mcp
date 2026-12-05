// scripts/smoke.mjs (dev and CI only, not shipped)
//
// Drives the MCP Inspector CLI (an independent MCP client) against the built dist/index.js with no
// token and no call to Monobank: handshake, the exact tool surface, and the configuration error
// for the token-requiring tools. Run after `npm run build`:
//
//   node scripts/smoke.mjs [--expected <file>] [-- <server command...>]
//
// Everything after `--` replaces the default server command (node dist/index.js), for example
// `node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci` to run the same checks against a
// container image. An override that names the token or base-URL variable is refused (D-06).
//
// Exit codes: 0 pass, 1 failed check, 2 refused to run (token or base URL set, no build, Node too old,
// bad arguments), 130 and 143 after SIGINT and SIGTERM (Inspector groups are killed first).
// Needs network access to the npm registry (Inspector through npx); it is therefore a separate
// script and not part of `npm test` (D-18). The Inspector is never added to package.json.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// D-05, CR-01: an exact version, never a range. The smoke runs in the release job next to the
// packed tarball, so a newly published Inspector must not be able to run there unreviewed. Bump it
// on purpose, together with INSPECTOR_NODE_FLOOR below.
const INSPECTOR_SPEC = '@modelcontextprotocol/inspector@2.17.0';
const ENTRY = fileURLToPath(new URL('../dist/index.js', import.meta.url));
let EXPECTED_TOOLS_PATH = fileURLToPath(
  new URL('../test/matrix/expected-tools.json', import.meta.url),
);
// D-06: token-requiring tools only. The public rates tool is never called from here.
const TOKEN_TOOLS = [
  { name: 'get_client_info', args: {} },
  { name: 'get_net_worth', args: {} },
  // zod validation runs before the token check, so the arguments must be valid. The window is
  // explicit (one day), so the arguments stay valid on any run date (Phase 5 review IN-02).
  {
    name: 'get_statement',
    args: { account: 'acc-smoke-0001', from: '2026-11-01', to: '2026-11-02' },
  },
];
// engines.node of Inspector 2.17.0 (^22.23.4 || ^24.22.1 || >=26.12.1). Keep it in step with
// INSPECTOR_SPEC when the pinned version changes.
const INSPECTOR_NODE_FLOOR = '^22.23.4 || ^24.22.1 || >=26.12.1';
const NODE_FLOORS = { 22: [22, 23, 4], 24: [24, 22, 1], 26: [26, 12, 1] };
const CALL_TIMEOUT_MS = 120_000;
// D-06: the command the Inspector launches as the MCP server; replaced by everything after `--`.
let SERVER_COMMAND = [process.execPath, ENTRY];
const FORBIDDEN_OVERRIDE_VARIABLES = ['MONOBANK_TOKEN', 'MONOBANK_API_BASE_URL'];
const CONNECT_TIMEOUT_MS = 15_000;

let failures = 0;
let checks = 0;

// WR-02: live detached Inspector process groups, killed on SIGINT and SIGTERM.
const liveGroups = new Set();

/** Kills a whole process group, ignoring a group that is already empty. */
function killGroup(pid) {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // The group already exited.
  }
}

function meetsInspectorNodeFloor(version) {
  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
  if (major > 26) return true;
  const floor = NODE_FLOORS[major];
  if (floor === undefined) return false;
  const [, floorMinor, floorPatch] = floor;
  if (minor !== floorMinor) return minor > floorMinor;
  return patch >= floorPatch;
}

// D-06: refuse before any spawn. Messages name the variable, never its value.
function refuse(message) {
  process.stderr.write(`smoke: refusing to run: ${message}\n`);
  process.exit(2);
}

function preflight() {
  const argv = process.argv.slice(2);
  let overridden = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--expected' && argv[i + 1] !== undefined) {
      EXPECTED_TOOLS_PATH = resolve(argv[i + 1]);
      i += 1;
    } else if (argv[i] === '--') {
      const command = argv.slice(i + 1);
      if (command.length === 0) refuse('no server command after --');
      for (const variable of FORBIDDEN_OVERRIDE_VARIABLES) {
        if (command.some((part) => part.includes(variable))) {
          refuse(`the server command names ${variable}; run with it unset (D-06)`);
        }
      }
      SERVER_COMMAND = command;
      overridden = true;
      break;
    } else {
      refuse(
        `unknown argument ${JSON.stringify(argv[i])}; usage: node scripts/smoke.mjs [--expected <file>] [-- <server command...>]`,
      );
    }
  }
  for (const variable of ['MONOBANK_TOKEN', 'MONOBANK_API_BASE_URL']) {
    if (process.env[variable] !== undefined) {
      refuse(`${variable} is set in this environment; run with it unset (env -u ${variable} ...)`);
    }
  }
  if (!overridden && !existsSync(ENTRY))
    refuse('dist/index.js is missing: run npm run build first');
  if (!meetsInspectorNodeFloor(process.versions.node)) {
    refuse(`Node ${process.versions.node} is below the Inspector floor ${INSPECTOR_NODE_FLOOR}`);
  }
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

// D-06: the child gets PATH and HOME only (npx needs them) and never a server-environment flag,
// so nothing secret can reach the Inspector's keychain or secrets.json store.
function inspect(extraArgs) {
  const method = extraArgs[extraArgs.indexOf('--method') + 1] ?? 'unknown';
  const args = [
    '--yes',
    INSPECTOR_SPEC,
    '--cli',
    ...SERVER_COMMAND,
    ...extraArgs,
    '--format',
    'json',
    '--connect-timeout',
    String(CONNECT_TIMEOUT_MS),
  ];
  const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' };
  return new Promise((resolve, reject) => {
    const child = spawn('npx', args, { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    if (child.pid !== undefined) liveGroups.add(child.pid);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    const timer = setTimeout(() => {
      if (child.pid !== undefined) killGroup(child.pid);
      reject(new Error(`Inspector ${method} timed out after ${String(CALL_TIMEOUT_MS)} ms`));
    }, CALL_TIMEOUT_MS);
    child.on('error', (error) => {
      if (child.pid !== undefined) liveGroups.delete(child.pid);
      clearTimeout(timer);
      reject(error);
    });
    // WR-01: close, not exit, so the stdio pipes are drained before stdout is parsed.
    child.on('close', (code) => {
      // Reap any grandchild that outlived the Inspector.
      if (child.pid !== undefined) {
        liveGroups.delete(child.pid);
        killGroup(child.pid);
      }
      clearTimeout(timer);
      if (stderr !== '') process.stderr.write(stderr);
      if (/EBADENGINE|engines/i.test(stderr) && /inspector/i.test(stderr)) {
        process.stderr.write(
          'smoke: the Inspector reported an engines problem; INSPECTOR_NODE_FLOOR may need updating\n',
        );
      }
      resolve({ code, stdout, stderr });
    });
  });
}

function parseJson(label, stdout) {
  try {
    return JSON.parse(stdout);
  } catch {
    check(label, false, `stdout is not JSON: ${stdout.slice(0, 200)}`);
    return undefined;
  }
}

// WR-03: an empty or malformed list is refused before any Inspector call.
function loadExpectedTools() {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(EXPECTED_TOOLS_PATH, 'utf8'));
  } catch (error) {
    throw new Error(
      `${EXPECTED_TOOLS_PATH} is unreadable or not JSON (${error instanceof Error ? error.message : String(error)}); it must be a non-empty JSON array of tool names`,
      { cause: error },
    );
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    !parsed.every((name) => typeof name === 'string')
  ) {
    throw new Error(`${EXPECTED_TOOLS_PATH} must be a non-empty JSON array of tool names`);
  }
  return parsed;
}

async function main() {
  preflight();
  // WR-02: a Ctrl-C or a CI cancel must not leave Inspector groups running.
  for (const [signal, code] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ]) {
    process.once(signal, () => {
      for (const pid of liveGroups) killGroup(pid);
      process.exit(code);
    });
  }
  const expected = loadExpectedTools();

  const init = await inspect(['--method', 'initialize']);
  check('initialize exits 0', init.code === 0, `exit code ${String(init.code)}`);
  const initJson = parseJson('initialize prints JSON', init.stdout);
  check(
    'server name is monobank-mcp',
    initJson?.result?.serverInfo?.name === 'monobank-mcp',
    `got ${JSON.stringify(initJson?.result?.serverInfo?.name)}`,
  );

  const list = await inspect(['--method', 'tools/list']);
  check('tools/list exits 0', list.code === 0, `exit code ${String(list.code)}`);
  const listJson = parseJson('tools/list prints JSON', list.stdout);
  const tools = listJson?.result?.tools ?? [];
  const names = tools.map((tool) => tool.name).sort();
  const want = [...expected].sort();
  check(
    'tool list equals expected-tools.json',
    names.length === want.length && names.every((name, i) => name === want[i]),
    `got [${names.join(', ')}], expected [${want.join(', ')}]`,
  );
  for (const tool of tools) {
    check(`${tool.name} has readOnlyHint true`, tool.annotations?.readOnlyHint === true);
    check(
      `${tool.name} has an input property`,
      Object.keys(tool.inputSchema?.properties ?? {}).length > 0,
    );
  }

  for (const { name, args } of TOKEN_TOOLS) {
    const call = await inspect([
      '--method',
      'tools/call',
      '--tool-name',
      name,
      '--tool-args-json',
      JSON.stringify(args),
    ]);
    check(`${name} config error exits 5`, call.code === 5, `exit code ${String(call.code)}`);
    const callJson = parseJson(`${name} prints JSON`, call.stdout);
    const text = callJson?.result?.content?.[0]?.text ?? '';
    check(`${name} isError is true`, callJson?.result?.isError === true);
    check(
      `${name} is not an input-validation error`,
      !text.includes('Input validation error'),
      text.slice(0, 200),
    );
    check(`${name} text names MONOBANK_TOKEN`, text.includes('MONOBANK_TOKEN'), text.slice(0, 200));
    check(`${name} text names claude mcp add`, text.includes('claude mcp add'), text.slice(0, 200));
  }

  process.stdout.write(
    failures === 0
      ? `smoke: passed (${String(checks)} checks)\n`
      : `smoke: FAILED (${String(failures)} of ${String(checks)} checks)\n`,
  );
  process.exitCode = failures === 0 ? 0 : 1;
}

main().catch((error) => {
  process.stderr.write(`smoke: ${error instanceof Error ? error.message : String(error)}\n`);
  process.stdout.write('smoke: FAILED (script error)\n');
  process.exitCode = 1;
});
