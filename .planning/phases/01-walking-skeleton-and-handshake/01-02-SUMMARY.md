---
phase: 01-walking-skeleton-and-handshake
plan: 02
subsystem: server-core
tags: [mcp, stdio, serveStdio, zod, tracer, e2e]

requires:
  - phase: 01-walking-skeleton-and-handshake
    provides: ESM scaffold, ESLint guards, vitest build-first globalSetup
provides:
  - Bin entry using serveStdio with SIGINT/SIGTERM shutdown
  - SDK-free foundation (config, logger, errors, limits)
  - defineTool/toToolHandler error chokepoint and registerTool seam with readOnlyHint hard-wired
  - Token-gated get_client_info stub tool and static server instructions
  - e2e test against dist/index.js in both protocol eras
affects: [01-03, 01-04, 01-05]

plan_head_before: 0a51bb42c2076e15ff8dc6901cb090f2dd975b188a0fce7e6be1d5dfe454ae18
plan_head_after: 30cbb2f7ad804330f629c26970211488aeda2b9f6d9801b4743499922b26a3d2

actuals:
  tokens: 7000
  tasks: 3
  commits: 3

tech-stack:
  added: []
  patterns:
    - "SDK imports confined to src/index.ts, src/server.ts, src/tools/register.ts (D-02)"
    - "Single error chokepoint: toToolHandler catch maps every throw to static text and logs only the error name"
    - "Config injected via ToolDeps; process.env read once through loadConfig"

key-files:
  created:
    - src/config.ts
    - src/logger.ts
    - src/errors.ts
    - src/limits.ts
    - src/tools/define-tool.ts
    - src/tools/get-client-info.ts
    - src/tools/register.ts
    - src/server.ts
    - src/index.ts
    - test/e2e/stdio.test.ts
  modified: []

key-decisions:
  - "get_client_info carries one described optional field (refresh) so the described-schema check cannot pass vacuously"
  - "Fatal-error handlers (uncaughtException/unhandledRejection, D-09) are not part of this plan; only signal shutdown was wired"

requirements-completed: [FOUND-01, FOUND-02, FOUND-03, FOUND-04, FOUND-05, SEC-01, TEST-02]

status: complete
---

# Phase 1 Plan 02: Walking Skeleton Tracer Summary

A real MCP client spawns `dist/index.js`, completes the handshake in both the legacy and modern protocol eras, lists `get_client_info` with `readOnlyHint` and a described schema, and reads static instructions stating read-only access, the token prerequisite, the documented 1 request per 60 seconds limit and the retryAfterSeconds rule.

## Accomplishments

- Foundation modules are SDK-free and verified at runtime from `dist/`: token trimming and empty-token handling, one-line redacted stderr logger, static error texts, documented limits as data.
- `defineTool`/`toToolHandler` is the only error path: thrown values never reach the model, only static text from `toToolError` (verified by design; the SDK forwards thrown messages verbatim). The log line carries only the error name.
- `registerTool` hard-wires `annotations.readOnlyHint: true`; lint bans built-in Error throws in `src/tools/`.
- Without `MONOBANK_TOKEN` the server writes exactly one stderr warning, nothing on stdout, still handshakes, and exits 0 on stdin close.
- The plan 01-01 deferred `eslint --print-config` checks now pass: `no-console` and the env restriction are errors for `src/server.ts`, the Error-constructor ban is an error for `src/tools/get-client-info.ts`, and `src/config.ts` is exempt from the env rule.

## Task Commits

| Task | Name | Commit |
|------|------|--------|
| 1 | SDK-free foundation (config, logger, errors, limits) | 39fcaa3 |
| 2 | Tracer wiring from bin entry to get_client_info | ee38cb9 |
| 3 | e2e test, both protocol eras | 30cbb2f |

## Verification

- `npm run build`, `npm run typecheck`, `npm run lint`, `npm run format:check` all exit 0.
- `npm run smoke` prints index `0` (get_client_info listed). Inspector `initialize` instructions match `MONOBANK_TOKEN`, `60 seconds`, `retryAfterSeconds`.
- `npx vitest run`: 5 passed in `test/e2e/stdio.test.ts` (legacy and modern handshake, no-token single stderr warning, tools/list contract, instructions).
- Mutation check: changing `readOnlyHint: true` to `false` in `src/tools/register.ts` made the `tools/list` test fail ("get_client_info readOnlyHint: expected false to be true"); reverted, suite green again.
- `grep -rl "@modelcontextprotocol/" src` lists exactly `src/index.ts`, `src/server.ts`, `src/tools/register.ts`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Worktree was based on the wrong commit**
- **Found during:** startup
- **Issue:** The worktree branch pointed at the repository's initial commit, so `.planning/`, `package.json` and plan 01-01's work were absent.
- **Fix:** `git merge --ff-only gsd/phase-1-walking-skeleton-and-handshake` (clean tree, strict fast-forward, no reset), then `npm ci` from the committed lockfile. Nothing beyond the lockfile was installed.
- **Commit:** none (fast-forward only; HEAD became 0a51bb4)

**2. [Rule 1 - Bug] Prettier formatting**
- **Found during:** Tasks 2 and 3
- **Issue:** `define-tool.ts` and `stdio.test.ts` did not match Prettier output.
- **Fix:** ran `prettier --write` on both before committing.

Otherwise the plan was executed as written. The "worktree was based on wrong commit" issue is worth fixing in the orchestrator's worktree setup.

## Known Stubs

- `src/tools/get-client-info.ts`: `run` throws `NotImplementedError` when a token is set. Intentional by D-04; real implementation is Phase 3.

## Threat Flags

None. No new network endpoints, auth paths or file access beyond the plan's threat model.

## Notes for later plans

- D-09 fatal-error handlers (`uncaughtException`/`unhandledRejection`) and the canary-token / raw-stdout tests (D-12, D-18) are not in this plan and remain for the later hardening plans.
- Inspector CLI exits 5 on any `isError` tool result, so smoke must stay on `tools/list`/`initialize`, not `tools/call` on the stub.

## Self-Check: PASSED

- Files found: src/config.ts, src/logger.ts, src/errors.ts, src/limits.ts, src/tools/define-tool.ts, src/tools/get-client-info.ts, src/tools/register.ts, src/server.ts, src/index.ts, test/e2e/stdio.test.ts.
- Commits 39fcaa3, ee38cb9, 30cbb2f are ancestors of HEAD.
