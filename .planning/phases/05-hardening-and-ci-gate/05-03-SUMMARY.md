---
phase: 05-hardening-and-ci-gate
plan: 03
subsystem: testing
tags: [mcp-inspector, smoke, npx, handshake, ci, config-error]
requires:
  - phase: 05-hardening-and-ci-gate
    provides: expected tool list test/matrix/expected-tools.json (plan 05-01)
provides:
  - scripts/smoke.mjs, an Inspector CLI smoke (initialize, exact tool list, readOnlyHint, config error for every token-requiring tool)
affects: [05-05]
tech-stack:
  added: []
  patterns: [independent-client smoke through npx, PATH-and-HOME-only child env, detached child with process-group kill on timeout, refuse-before-spawn preflight]
key-files:
  created:
    - scripts/smoke.mjs
  modified: []
key-decisions:
  - "Inspector spec held in one constant, INSPECTOR_SPEC = '@modelcontextprotocol/inspector@^2' (D-05); the exact 2.17.0 pin was offered at the gate and not accepted"
  - "The Node floor for the Inspector is a constant in the script, because ^2 lets npx resolve a newer 2.x that may raise its engines"
requirements-completed: [TEST-04]
status: complete
duration: 12min
completed: 2026-12-03
actuals:
  tokens: 6500
  tasks: 3
  commits: 2
plan_head_before: c0d04083346b41aea4ab7fb300265276d5d4d063df040a8628db0ed473749f72
plan_head_after: ac1d6e314da2d2ca4d514fd79f8934f2008da6b947b78fa7392770a339317ed3
---

# Phase 5 Plan 3: Inspector CLI smoke Summary

`env -u MONOBANK_TOKEN node scripts/smoke.mjs` (after `npm run build`) runs the MCP Inspector CLI, an independent MCP client, through `npx` against the built `dist/index.js` with no token and no call to Monobank. It checks the handshake and server name, the exact tool list from `test/matrix/expected-tools.json`, `readOnlyHint: true` plus a non-empty input schema on every tool, and the actionable configuration error (exit 5, `isError: true`, text naming `MONOBANK_TOKEN` and `claude mcp add`, not an input-validation error) for `get_client_info`, `get_net_worth` and `get_statement`. A passing run prints 27 `ok` lines and `smoke: passed (27 checks)`. The public rates tool is never called. `package.json` is untouched; plan 05-05 switches the `smoke` script entry to this file.

## Task 1 gate (package legitimacy, blocking-human)

Resolved by the real user through the orchestrator's question dialog before any Inspector fetch: reply "approved" with the range `^2` (D-05). The exact `2.17.0` pin was not accepted, so no deviation from D-05 exists. Nothing was written for Task 1.

## What was built

- Task 2 (tracer, `7504e0f`): `INSPECTOR_SPEC`, `inspect()` (spawns `npx --yes <spec> --cli <node> <abs dist/index.js> --method ... --format json --connect-timeout`, env of `PATH` and `HOME` only, `detached: true`, `process.kill(-pid, 'SIGKILL')` after `CALL_TIMEOUT_MS`), `check()` ok or not-ok lines, JSON parsed with try, expected list loaded and validated as an array of strings.
- Task 3 (`ac1d6e3`): `meetsInspectorNodeFloor` with the `NODE_FLOORS` table, `preflight()` refusals before any spawn (exit 2: `MONOBANK_TOKEN` or `MONOBANK_API_BASE_URL` set, `dist/index.js` missing, Node below `^22.23.4 || ^24.22.1 || >=26.12.1`, unknown argument), `--expected <file>`, the other two token tools with `--tool-args-json`, an extra "not an input-validation error" check per tool, and a hint on stderr when the Inspector reports an engines problem.

## Spec and resolved version

Spec in use: `@modelcontextprotocol/inspector@^2` (D-05). The version `npx` resolved during these runs: 2.17.0 (read from the npx cache `package.json`). Node here is 26.13.1.

## Negative controls (all other runs with `MONOBANK_TOKEN` unset)

| Control | Exit | Printed |
|---|---|---|
| `MONOBANK_TOKEN=canary-smoke-refusal-0001` set | 2 | `smoke: refusing to run: MONOBANK_TOKEN is set in this environment; run with it unset ...`; the canary value does not appear in the output |
| `MONOBANK_API_BASE_URL=http://127.0.0.1:1` set | 2 | `smoke: refusing to run: MONOBANK_API_BASE_URL is set in this environment; ...` |
| five-name `--expected` list (extra `get_extra_tool`) | 1 | `not ok - tool list equals expected-tools.json: got [4 names], expected [5 names]` then `smoke: FAILED (1 of 27 checks)` |
| `dist/index.js` temporarily moved away (restored and intact afterwards) | 2 | `smoke: refusing to run: dist/index.js is missing: run npm run build first` |
| `--bogus` argument | 2 | `unknown argument "--bogus"; usage: ...` |
| `meetsInspectorNodeFloor` table check (20.19.0, 22.23.3, 22.23.4, 24.22.0, 24.22.1, 25.0.0, 26.12.0, 26.12.1, 27.0.0 and others) | n/a | false below each floor, true at and above, false for 23 and 25, true above 26 |

The hung-Inspector timeout path was not exercised (no way to induce a hang without changing the script); it is covered by code review only.

## Deviations from Plan

None - plan executed exactly as written. The Task 1 reply selected the default `^2`, so the exact-pin deviation did not apply.

Verification: `npm run lint` and `npm run format:check` pass; acceptance greps: `INSPECTOR_SPEC` constant 1 (fixed-string grep; the plan's BRE grep treats `^` as an anchor on this macOS grep, so the check was run with `grep -F`), `detached: true` 1, `process.kill(-` 1, `expected-tools.json` 2, `get_currency_rates` 0, `'-e'` 0, `MONOBANK_API_BASE_URL` 1, `tool-args-json` 1, `run npm run build first` 1, `26.12.1` 2.

## Known Stubs

None.

## Threat Flags

None. The script spawns only `npx` with a PATH and HOME environment, reads no secret, and sends nothing to Monobank.

## Self-Check: PASSED

- FOUND: scripts/smoke.mjs
- FOUND: 7504e0f, ac1d6e3 (both ancestors of HEAD)
