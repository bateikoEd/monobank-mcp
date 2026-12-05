---
phase: 06-open-source-release
plan: 01
subsystem: testing
tags: [release-gate, child-process, github-actions, release-please, vitest]

requires:
  - phase: 05-hardening-and-ci-gate
    provides: smoke.mjs, pack-check.mjs, spawn helpers and the ci.yml guard that the 05-REVIEW findings apply to
provides:
  - Output collection on close in smoke.mjs and both spawn helpers (WR-01)
  - Non-empty expected-tools validation in smoke.mjs and pack-check.mjs (WR-03)
  - SIGINT/SIGTERM cleanup of process groups and pack-check temp dirs (WR-02)
  - Date-stable get_statement window in the smoke (IN-02)
  - SERVER_VERSION release-please marker pinned to package.json by a unit test
  - scanWorkflow text scanner and a ci.yml guard built on per-key EXPRESSION_RULES (WR-04)
affects: [06-03 version bump, 06-04 container job, 06-06 release.yml guard]

requirements-completed: []

actuals:
  tokens: 6800
  tasks: 3
  commits: 5
plan_head_before: d7258e63a694279d8f23eed63e0232b6591ebd36bf12c9c8176efa8bd373cd9d
plan_head_after: c3b9f8124e6f08d89e2d07d723f6af6c48ef014c124846ceabca2fdc559dc04e

tech-stack:
  added: []
  patterns:
    - "Line-oriented workflow scanner (no YAML dependency) shared by workflow guard tests"
    - "Per-key expression allowlist: an expression is allowed only under the YAML key where it is safe"
    - "Gate scripts track detached process groups in a Set and kill them on close and on SIGINT/SIGTERM"

key-files:
  created:
    - test/helpers/workflow-guard.ts
    - test/unit/workflow-guard.test.ts
    - test/unit/version-sync.test.ts
  modified:
    - scripts/smoke.mjs
    - scripts/pack-check.mjs
    - test/helpers/spawn.ts
    - test/unit/spawn-guard.test.ts
    - test/unit/ci-workflow.test.ts
    - src/server.ts

key-decisions:
  - "inRunBlock is true for run block scalars and run continuation lines; a single-line run value has key run and inRunBlock false. The guard rejects either."
  - "Block scalars of any key (not only run) are tracked, so shell-like body lines are never misparsed as YAML keys."
  - "requirements-completed left empty: this plan delivers Phase 5 carryover fixes, not the publish (PKG-01) or release automation (PKG-05) themselves."

patterns-established:
  - "Resolve child processes on close, never exit, with a source-text guard in spawn-guard.test.ts"
  - "Expression rules keyed by (expr, key, parent); release.yml's guard in 06-06 reuses scanWorkflow"

duration: 10min
completed: 2026-12-03
status: complete
---

# Phase 6 Plan 01: Carryover fixes and workflow scanner Summary

**Phase 5 review carryover (WR-01 to WR-04, IN-02) closed with a regression check for each, the SERVER_VERSION release-please marker added, and a block-scalar-aware workflow scanner behind a rebuilt ci.yml guard.**

## Performance

- **Duration:** about 10 min
- **Started:** 2026-12-03T16:56:38Z
- **Completed:** 2026-12-03
- **Tasks:** 3 of 3 (Task 3 as RED then GREEN)
- **Commits:** 5 (measured from the ledger; one is a lint follow-up)

## Accomplishments

- **WR-01.** `scripts/smoke.mjs` `inspect()`, `runRawSession` and `runNodeScript` resolve on `close`, so a late stderr write is collected and still checked for the canary. `spawn-guard.test.ts` (describe `output collection (WR-01)`) fails if an exit-event listener returns to smoke.mjs or spawn.ts, or if pack-check loses its close listener.
- **WR-03.** Both scripts refuse an empty, non-array, non-string or unreadable expected-tools file with exit 1 and a message naming the file (`must be a non-empty JSON array of tool names`). In pack-check this runs before any npm work.
- **WR-02.** Both scripts keep a `Set` of live group pids, reap the group on close, and on SIGINT/SIGTERM kill every tracked group (pack-check also removes its three temp dirs) and exit 130/143. Handlers are registered in main mode only, not in pack-check's `--handshake-child` mode.
- **IN-02.** The smoke's `get_statement` call passes `from: '2026-11-01'`, `to: '2026-11-02'`, so its arguments are valid on any run date. The smoke stays at 27 checks on `@modelcontextprotocol/inspector@^2`.
- **Version marker.** `src/server.ts` keeps `SERVER_VERSION = '0.0.0'` and gains `// x-release-please-version` on the same line. `version-sync.test.ts` checks the value equals package.json, the declaration is on exactly one line, the marker is present, and the line holds exactly one semver literal. The value moves to 0.1.0 in 06-03.
- **WR-04.** `test/helpers/workflow-guard.ts` (`scanWorkflow`) records every `${{ }}` with key, parent key, job, run-block flag and line; it also returns top-level and per-job permissions, triggers, `uses` lines and per-job line slices. `ci-workflow.test.ts` now fails on any expression in run code and scopes expressions through `EXPRESSION_RULES` (`github.ref`/`github.workflow` only on `group` under `concurrency`; `matrix.node` only on `name`/`node-version`; `needs.<job>.result` only under `env`; `always()` only on `if`). The aggregate `ci` job rule is generic (needs equals every other job; each result is bound to an env variable that the run line tests), so 06-04 only adds the container job id.
- `.github/workflows/ci.yml` is byte-identical (`git diff --exit-code` exits 0).

## Verification evidence

- Task 1 gate: build, then `version-sync`, `spawn-guard`, `e2e/stdio`, `e2e/matrix` all passed (4 files, 90 tests). The stdin-close e2e assertion `0 <= exitMs < 2000` held with exit code 0 (the test asserts it; the value is not printed). The smoke printed `smoke: passed (27 checks)`.
- Full gate at the end, token unset: typecheck, lint, format:check clean; `npm test` 44 files and 1024 tests passed; build, smoke (27 checks) and pack-check (69 files, 4 tools) passed; no `monobank-pack-check-*` directory left; ci.yml unchanged.

### Negative controls (all reverted)

| Control | Result |
|---|---|
| pack-check `--expected` file `[]` | exit 1, `bad expected tools file: <path> must be a non-empty JSON array of tool names` |
| smoke `--expected` file `[]` | exit 1, same wording, `smoke: FAILED (script error)` |
| pack-check with `{"a":1}`, missing file | exit 1 each (missing file message names the path and ENOENT, not "unexpected error") |
| smoke with `[1]` | exit 1 |
| smoke SIGTERM at 5 s | exit 143, no Inspector process left |
| pack-check SIGTERM at 600 ms and 1500 ms | exit 143, 0 leftover `monobank-pack-check-*` dirs, no stray npm processes |
| pack-check SIGINT at 1500 ms | exit 130, 0 leftover dirs |
| Probe step `run: \|` with `echo ${{ github.ref }}` added to ci.yml | `never puts an expression in shell code` failed with `line 53: echo ${{ github.ref }}`; `only uses an allowlisted expression ...` failed with `line 53: github.ref under key run (parent steps)`; ci.yml restored, `git diff --exit-code` exit 0 |

The Phase 5 guard would have passed that probe: its interpolation check read only lines starting with `run:`, and `github.ref` was on its flat allowlist.

## Task Commits

1. **Task 1 (tracer):** `83f2239` fix: close-event collection, SERVER_VERSION marker, spawn-guard and version-sync tests. The tracer gate re-ran the build, e2e/matrix suites and smoke end to end before Task 2.
2. **Task 2:** `b9dc82a` fix: expected-tools validation, signal cleanup, dated smoke window. Follow-up `98a115e` attaches `{ cause }` to the smoke loader's rethrow after `npm run lint` flagged `preserve-caught-error`.
3. **Task 3 (TDD):** RED `3464585` test (scanner self-tests, module missing); GREEN `c3b9f81` feat (scanner and rebuilt ci.yml guard).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Lint error in the new smoke loader**
- **Found during:** Task 3 full-gate run (lint was not part of Task 2's verify list)
- **Issue:** `throw new Error(...)` inside a `catch` without `cause` violates `preserve-caught-error`.
- **Fix:** Added `{ cause: error }`.
- **Files modified:** scripts/smoke.mjs
- **Commit:** 98a115e

**2. [Rule 1 - Bug] Plan's SIGTERM control never lands on a live run on a warm cache**
- **Found during:** Task 2 verification
- **Issue:** The specified control sends SIGTERM after 4000 ms, but with a warm npm cache pack-check finishes in under 4 s, so the child exited 0 and the control proved nothing.
- **Fix:** Re-ran the same check with shorter delays (600 ms, 1500 ms) from a scratch script outside the repo; the cleanup code itself needed no change. Recorded results above. The plan's literal 4000 ms command can still pass or fail by timing; CI with a cold cache is where it bites.
- **Files modified:** none

**3. [Test bug] Miscounted line number in a scanner fixture**
- **Found during:** Task 3 GREEN
- **Issue:** The `uses` fixture expected line 21; the line is 22. The scanner was right.
- **Fix:** Corrected the expectation in `workflow-guard.test.ts`.
- **Commit:** c3b9f81

The tracer gate itself needed no deviation. Plan scope exception (9 files, 3 tasks) held as written.

## Issues Encountered

- `requirements.mark-complete` was not run for PKG-01 and PKG-05: this plan prepares the release path but does not publish or automate it, so marking them complete would be wrong. The orchestrator should leave them open until 06-03/06-06 and the human-gated plans finish.

## Known Stubs

None.

## Threat Flags

None. The plan touches scripts and tests only; T-6-01 to T-6-04 are mitigated as listed in the plan (close-event collection with a source guard, scanner and EXPRESSION_RULES with a negative control, signal cleanup, marker plus version-sync test).

## Next Phase Readiness

- 06-03 sets `SERVER_VERSION` and package.json to 0.1.0 together; `version-sync.test.ts` and the e2e handshake test will both require them to move as a pair.
- 06-04 adds a container job to ci.yml and must add its id to the aggregate job's `needs` and an env-bound result; the generic rule already covers that. Note the guard asserts `STEP_ORDER` with each step exactly once across the whole file, so the container job must not repeat `npm ci` or the others.
- 06-06 reuses `scanWorkflow` for release.yml, including `uses` refs (raw value with the trailing `# vX.Y.Z` comment) and per-job `permissions` and `lines`.

## Self-Check: PASSED

- Files found: test/helpers/workflow-guard.ts, test/unit/workflow-guard.test.ts, test/unit/version-sync.test.ts, scripts/smoke.mjs, scripts/pack-check.mjs, test/helpers/spawn.ts, test/unit/ci-workflow.test.ts, test/unit/spawn-guard.test.ts, src/server.ts.
- Commits found in history: 83f2239, b9dc82a, 98a115e, 3464585, c3b9f81.
