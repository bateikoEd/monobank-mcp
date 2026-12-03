// scripts/smoke.mjs (dev and CI only, not shipped)
//
// Drives the MCP Inspector CLI (an independent MCP client) against the built dist/index.js with no
// token and no call to Monobank: handshake, the exact tool surface, and the configuration error
// for the token-requiring tools. Run after `npm run build`:
//
//   node scripts/smoke.mjs [--expected <file>]
//
// Exit codes: 0 pass, 1 failed check.
// Needs network access to the npm registry (Inspector through npx); it is therefore a separate
// script and not part of `npm test` (D-18). The Inspector is never added to package.json.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// D-05: the range locked in the decision log and CLAUDE.md (approved at the Task 1 gate).
const INSPECTOR_SPEC = '@modelcontextprotocol/inspector@^2';
const ENTRY = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const EXPECTED_TOOLS_PATH = fileURLToPath(
  new URL('../test/matrix/expected-tools.json', import.meta.url),
);
// D-06: token-requiring tools only. The public rates tool is never called from here.
const TOKEN_TOOLS = [{ name: 'get_client_info', args: {} }];
const CALL_TIMEOUT_MS = 120_000;
const CONNECT_TIMEOUT_MS = 15_000;

let failures = 0;
let checks = 0;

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
    process.execPath,
    ENTRY,
    ...extraArgs,
    '--format',
    'json',
    '--connect-timeout',
    String(CONNECT_TIMEOUT_MS),
  ];
  const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' };
  return new Promise((resolve, reject) => {
    const child = spawn('npx', args, { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // the group already exited
      }
      reject(new Error(`Inspector ${method} timed out after ${String(CALL_TIMEOUT_MS)} ms`));
    }, CALL_TIMEOUT_MS);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (stderr !== '') process.stderr.write(stderr);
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

function loadExpectedTools() {
  const parsed = JSON.parse(readFileSync(EXPECTED_TOOLS_PATH, 'utf8'));
  if (!Array.isArray(parsed) || !parsed.every((name) => typeof name === 'string')) {
    throw new Error(`${EXPECTED_TOOLS_PATH} must be a JSON array of tool names`);
  }
  return parsed;
}

async function main() {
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
