---
phase: 01-walking-skeleton-and-handshake
plan: 05
subsystem: e2e-proof
tags: [stdio, json-rpc, canary, token-safety, e2e, claude-desktop]

requires:
  - phase: 01-walking-skeleton-and-handshake
    provides: e2e harness (01-02), SDK 2.x verdict and Desktop spike (01-03), redaction, config and lifecycle (01-04)
provides:
  - Raw-spawn stdout purity proof with a negative control (TEST-02, FOUND-02)
  - Exit-0-within-2s proof on stdin close
  - Missing-token experience proof (FOUND-03) and canary-absence proof on every output channel (SEC-01)
  - defineTool catch-all and static error text unit tests
  - claude-desktop-final PASS result line in SPIKE.md
affects: [phase-2]

plan_head_before: 04995d1c2bca4f1d5ea4dce3e21808b39295a16ab1f20ba951576537834f5290
plan_head_after: c6e357d36c967f64d66b406a59250ba0157ed8dcd94071367bc7fb65c740e7d2

actuals:
  tokens: 3900    # chars/4 over the added test lines (15461 chars)
  tasks: 3
  commits: 3      # git rev-list --count 04995d1..HEAD: 2 task commits plus this docs commit; plan_head_after is the last task commit

key-files:
  created:
    - test/helpers/json-rpc.ts
    - test/helpers/spawn.ts
    - test/fixtures/not-json.mjs
    - test/unit/define-tool.test.ts
    - test/unit/errors.test.ts
  modified:
    - test/e2e/stdio.test.ts
    - .planning/phases/01-walking-skeleton-and-handshake/SPIKE.md

key-decisions:
  - "Both spawn paths pass an explicit env object (PATH plus the test values), so a developer's real MONOBANK_TOKEN can never reach the child"
  - "Task 3 evidence for Claude Desktop is log-based plus a direct stdio run, collected by the orchestrator at the user's request; the in-chat call was already confirmed by the user at plan 01-03"

requirements-completed: [TEST-02, FOUND-01, FOUND-02, FOUND-03, SEC-01]

status: complete
---

# Phase 1 Plan 05: End-to-end stdout and token-leak proof Summary

A raw child-process test proves stdout carries only JSON-RPC (with a negative control that makes the checker fail), the built server exits 0 within 2 seconds of stdin closing, the no-token path is actionable, and a canary token appears on no output channel.

## Accomplishments

- **Task 1 (ab49c44):** `test/helpers/json-rpc.ts` (`assertStdoutIsJsonRpc` plus request builders), `test/helpers/spawn.ts` (`runRawSession`, `runNodeScript`, explicit env), `test/fixtures/not-json.mjs`, and the `stdout` and `stdin close` describe blocks. The no-token raw session returns at least 3 JSON-RPC responses (ids 1, 2, 3); the fixture proves the checker throws on a non-JSON line.
- **Task 2 (c6e357d):** `no token` and `canary` describe blocks in the e2e file, plus `test/unit/define-tool.test.ts` and `test/unit/errors.test.ts`. The canary run covers raw stdout, raw stderr, `stderrText()`, the instructions, the tool list, each call result, the invalid-argument error and the unknown-tool (`no_such_tool`) rejection. The token-present call returns the not-implemented text, proving the token path ran.
- **Task 3 (checkpoint, resolved by the orchestrator):** Claude Desktop re-verified against the final build; see Desktop evidence below.

## Mutation checks (acceptance criteria)

Both were run during Tasks 1 and 2 and reverted before the commits.

1. **Mutation check 1:** switching the stderr writer in `src/logger.ts` to stdout made the `stdout` test fail, so the purity test cannot pass while a log line reaches stdout.
2. **Mutation check 2:** making the `defineTool` catch return `err.message` instead of `toToolError(err)` made 3 tests fail in `test/unit/define-tool.test.ts`.

## Claude Desktop final check (Task 3)

`SPIKE.md` now carries `- result: claude-desktop-final = PASS | version: 7.37095.0 | ...`; the grep for `claude-desktop-final = (PASS|FAIL) |` prints 1.

Evidence basis (log-based plus a direct run, no new in-chat prompt):

- `dist/` rebuilt in the main checkout, 50/50 tests passing, Claude Desktop 7.37095.0 fully quit and relaunched.
- `~/Library/Logs/Claude/mcp-server-monobank.log`: server started and connected; `initialize`, `notifications/initialized` and `tools/list` answered; one `[monobank-mcp] warn: MONOBANK_TOKEN is not set` line per spawn; 0 matches for disconnected, `Unexpected token` or `not valid JSON`.
- Direct stdio session against the registered command (`/opt/homebrew/bin/node dist/index.js`, no token): `initialize`, `tools/list` and `tools/call get_client_info` succeeded. The call returned the isError ConfigError without echoing a token; stderr carried the warning and `tool get_client_info failed: ConfigError`; stdout was JSON-RPC only.
- `claude mcp get monobank` reports Connected.
- The in-chat `get_client_info` call was confirmed by the user at plan 01-03. This plan did not re-prompt in the chat UI, which the orchestrator could not drive.

The verdict stays `sdk-2.x`, so `state.resolve-blocker` was not run (no 1.x re-verification blocker applies).

## Deviations from Plan

### Superseded plan step

**1. [Superseded] Task 3 step 5, "remove the entry", not performed**
- **Reason:** the user wants the `monobank` entry kept registered in Claude Desktop and Claude Code. The plan named the entry `monobank-spike`; the entry actually registered and exercised is `monobank`.
- **Impact:** none on the proof. The entry carries no `env` block and no token.

### Task 3 resolution

The blocking-human checkpoint was delegated by the user ("Check it by yourself") to the orchestrator, which collected the log-based evidence above instead of a human chat reply. This is recorded as an orchestrator verification, not a human UI check.

No code deviations (Rules 1 to 3): none.

## Verification

- `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build` run at closeout; results in the plan return message.
- 50 tests in 6 files pass at the start of closeout.
- Acceptance greps from Tasks 1 and 2 (`describe('stdout'`, `describe('stdin close'`, `describe('no token'`, `describe('canary'`, `no_such_tool`, `INTERNAL_ERROR_TEXT`, `PATH` in spawn.ts) are all at least 1.

## Known Stubs

None added.

## Threat Flags

None. T-01-21 through T-01-24 are each covered by a test (explicit-env spawns, negative control and mutation checks, SDK-error canary calls, defineTool catch-path unit test).

## Self-Check: PASSED

- Found: test/helpers/json-rpc.ts, test/helpers/spawn.ts, test/fixtures/not-json.mjs, test/unit/define-tool.test.ts, test/unit/errors.test.ts.
- Commits ab49c44 and c6e357d are ancestors of HEAD.
