// scripts/sync-server-json.mjs (dev only, not shipped)
//
// Keeps the version-bearing values of server.json in line with package.json:
//
//   node scripts/sync-server-json.mjs [--check] [--file <path>]
//
// Run it right before every manual `mcp-publisher publish` (D-19). release-please bumps the two
// plain version fields ($.version and $.packages[0].version) but cannot reach the tag inside the
// OCI identifier (ghcr.io/bateikoed/monobank-mcp:<version>), so that tag goes stale on every release
// until this script rewrites it (research Open Question 10).
//
// Expected values, all derived from package.json:
//   name                       equals mcpName            (checked, never written)
//   $.version                  equals version            (written)
//   packages[npm].version      equals version            (written)
//   packages[npm].identifier   equals the package name   (checked, never written)
//   packages[oci].identifier   equals ghcr.io/bateikoed/monobank-mcp:<version> (written)
//
// Without --check the three version-bearing values are rewritten and the changes are printed. With
// --check nothing is written: every mismatch goes to stderr and the exit code is 1.
// Exit codes: 0 in sync (or fixed), 1 mismatch found in --check mode, 2 bad arguments or an
// unreadable or malformed file. Node built-ins only; it spawns nothing.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OCI_IMAGE = 'ghcr.io/bateikoed/monobank-mcp';

function fail(message) {
  console.error(`sync-server-json: ${message}`);
  process.exit(2);
}

function parseArguments(argv) {
  let check = false;
  let file = resolve(ROOT, 'server.json');
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--check') {
      check = true;
    } else if (argument === '--file') {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) fail('--file needs a path');
      file = resolve(value);
      index += 1;
    } else {
      fail(`unknown argument: ${String(argument)}`);
    }
  }
  return { check, file };
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    return fail(`cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const { check, file } = parseArguments(process.argv.slice(2));
const pkg = readJson(resolve(ROOT, 'package.json'));
const server = readJson(file);

for (const key of ['name', 'version', 'mcpName']) {
  if (typeof pkg[key] !== 'string' || pkg[key].length === 0) fail(`package.json has no ${key}`);
}
if (!Array.isArray(server.packages)) fail(`${file} has no packages array`);

const npmEntry = server.packages.find((entry) => entry?.registryType === 'npm');
const ociEntry = server.packages.find((entry) => entry?.registryType === 'oci');
if (npmEntry === undefined) fail(`${file} has no npm package entry`);
if (ociEntry === undefined) fail(`${file} has no oci package entry`);

const version = pkg.version;
const expectedOci = `${OCI_IMAGE}:${version}`;

// Values that are only checked, because rewriting them would hide a real identity mistake.
const checkedOnly = [
  { field: 'name', expected: pkg.mcpName, actual: server.name },
  { field: 'packages[npm].identifier', expected: pkg.name, actual: npmEntry.identifier },
];
// Values that a sync run rewrites.
const writable = [
  {
    field: '$.version',
    expected: version,
    actual: server.version,
    set: () => {
      server.version = version;
    },
  },
  {
    field: 'packages[npm].version',
    expected: version,
    actual: npmEntry.version,
    set: () => {
      npmEntry.version = version;
    },
  },
  {
    field: 'packages[oci].identifier',
    expected: expectedOci,
    actual: ociEntry.identifier,
    set: () => {
      ociEntry.identifier = expectedOci;
    },
  },
];

const mismatches = [...checkedOnly, ...writable].filter((item) => item.actual !== item.expected);

if (check) {
  if (mismatches.length === 0) {
    console.log(`sync-server-json: in sync (${version})`);
    process.exit(0);
  }
  for (const item of mismatches) {
    console.error(
      `sync-server-json: ${item.field}: expected ${JSON.stringify(item.expected)}, got ${JSON.stringify(item.actual)}`,
    );
  }
  process.exit(1);
}

const unfixable = checkedOnly.filter((item) => item.actual !== item.expected);
for (const item of unfixable) {
  console.error(
    `sync-server-json: ${item.field}: expected ${JSON.stringify(item.expected)}, got ${JSON.stringify(item.actual)} (not rewritten; fix it by hand)`,
  );
}

const changed = writable.filter((item) => item.actual !== item.expected);
for (const item of changed) {
  item.set();
  console.log(
    `sync-server-json: ${item.field}: ${JSON.stringify(item.actual)} -> ${JSON.stringify(item.expected)}`,
  );
}
if (changed.length > 0) writeFileSync(file, `${JSON.stringify(server, null, 2)}\n`);
else console.log(`sync-server-json: nothing to change (${version})`);
process.exit(unfixable.length > 0 ? 1 : 0);
