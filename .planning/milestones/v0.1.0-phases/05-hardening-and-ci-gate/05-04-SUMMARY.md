---
phase: 05-hardening-and-ci-gate
plan: 04
subsystem: testing
tags: [npm-pack, npx, clean-install, tarball-policy, mcp-handshake, ci]
requires:
  - phase: 05-hardening-and-ci-gate
    provides: expected tool list test/matrix/expected-tools.json (plan 05-01)
provides:
  - scripts/pack-check.mjs, a packed-tarball check (pack, clean install, npx --no handshake, content policy)
affects: [05-05]
tech-stack:
  added: []
  patterns: [detached child per process group with group kill on timeout, content policy as REQUIRED/ALLOW/DENY data, minimal child env]
key-files:
  created:
    - scripts/pack-check.mjs
  modified: []
key-decisions:
  - "The handshake runs in a detached child this script owns, so a timeout kills npx and the server together; the SDK transport cannot create a process group itself"
  - "Tarball policy is data at the top of the script (REQUIRED, ALLOW, DENY) so Phase 6 extends it in one place"
requirements-completed: [PKG-02]
status: complete
duration: 15min
completed: 2026-12-03
actuals:
  tokens: 5200
  tasks: 2
  commits: 2
plan_head_before: 0cbaec1c79177744e342ad0da7ca13685bc189fb26bfed094a1dda82fc288044
plan_head_after: 9d35cdf7b951ea297808f7a1d532387c1bdaf4105f5eaaf37018f7d3dea6ff9f
---

# Phase 5 Plan 4: Packed-tarball check Summary

`node scripts/pack-check.mjs` (after `npm run build`) packs the real npm tarball into a temporary directory outside the repo, installs it into a second empty temporary directory, starts the installed `monobank-mcp` bin with `npx --no` from there, completes the MCP handshake and `tools/list`, and enforces the tarball content policy. A passing run takes about 2.4 s and prints `pack-check: passed (69 files packed, tools: get_client_info, get_currency_rates, get_net_worth, get_statement)`. No token was used or sent anywhere; the only network access is the registry install of `@modelcontextprotocol/server` and `zod` into the throwaway directory.

## What was built

- Task 1 (tracer, `0e6f0f3`): `run()` with `detached: true` and `process.kill(-pid, 'SIGKILL')` on timeout; pack, scratch `package.json`, `npm install --no-audit --no-fund <tgz>`; the `--handshake-child` mode running a `Client` over `StdioClientTransport` with command `npx`, args `['--no', 'monobank-mcp']`; checks for `serverInfo.name === 'monobank-mcp'` and the sorted tool list against `test/matrix/expected-tools.json`; three `mkdtempSync` directories removed in `finally`; every child gets only `PATH`, `HOME` and a temporary `npm_config_cache`. A missing `dist/index.js` exits 2 before any directory exists.
- Task 2 (`9d35cdf`): `REQUIRED`, `ALLOW`, `DENY` data and `checkPolicy` on the `npm pack --json` list (runs before the install, so it costs no network); `checkInstalledFiles` (source maps with absolute `sourceRoot` or sources, `sourcesContent`, and any installed file containing the repository path); `--expected <file>` flag; unknown arguments exit 2.

## Negative controls (all run with `MONOBANK_TOKEN` unset)

| Control | Exit | Message |
|---|---|---|
| `dist/` removed | 2 | `pack-check: dist/index.js is missing: run npm run build first` |
| planted `dist/planted-secret.txt` | 1 | `unexpected tarball content: path not allowed dist/planted-secret.txt` |
| planted `dist/planted.js.map` with source `/abs/planted.ts` | 1 | `unexpected tarball content: dist/planted.js.map has an absolute sourceRoot or source` |
| five-name `--expected` list | 1 | `wrong tool list: expected [...5 names...], got [...4 names...]` |
| planted `dist/.env` (informational) | 1 | `unexpected tarball content: denied path dist/.env` |
| planted map with `sourcesContent` | 1 | `unexpected tarball content: dist/planted2.js.map has sourcesContent` |
| planted `dist/planted3.js` containing the repo path | 1 | `unexpected tarball content: dist/planted3.js contains the repository path` |
| unknown argument `--bogus` | 2 | `pack-check: usage: node scripts/pack-check.mjs [--expected <file>]` |

`dist/.env` observation: npm DID pack it (the `files: ["dist"]` entry includes dotfiles inside `dist/`), and the DENY rule `/(^|\/)\.env/` fired, so the DENY rule is the only thing stopping it; it is not redundant. Every planted file was removed after its control; `git status --porcelain dist` is empty and no `monobank-pack-check-*` directory remained after any run. Handshake-timeout, install-failure and wrong-server paths are implemented but were not forced by a control (they need a hung or substituted package).

## Deviations from Plan

None - plan executed as written. Two small implementation choices: the tracer uses `PACKAGE_DIR` to verify `dist/index.js` exists in the installed package (this avoids an unused-constant lint error until Task 2 and doubles as an install sanity check), and the three temporary directories are three direct `mkdtempSync` calls to match the plan's acceptance grep.

## Known Stubs

None.

## Threat Flags

None. The script runs only throwaway installs of the two existing runtime dependencies; no package was added to the repository and `package.json` is unchanged (plan 05-05 owns the `pack-check` script entry).

## Self-Check: PASSED

- scripts/pack-check.mjs exists; commits 0e6f0f3 and 9d35cdf are on the branch; `npm run lint` and `npm run format:check` pass.
