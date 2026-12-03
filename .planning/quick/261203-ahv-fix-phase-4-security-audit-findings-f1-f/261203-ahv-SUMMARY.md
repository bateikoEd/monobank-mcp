---
phase: quick-261203-ahv
plan: 01
subsystem: statements-security
tags: [security, dates, rate-limiter, test-harness, audit]
status: complete
requirements: [TOOL-03, RELI-01, SEC-01, TEST-01]
key-files:
  modified:
    - src/domain/dates.ts
    - src/monobank/client.ts
    - src/tools/get-statement.ts
    - test/helpers/spawn.ts
    - test/unit/dates.test.ts
    - test/unit/statement-range.test.ts
    - test/unit/get-statement.test.ts
    - test/unit/client-statement.test.ts
    - test/unit/spawn-guard.test.ts
    - .planning/phases/04-statements/04-LIVE-VERIFICATION.md
    - .planning/phases/04-statements/04-SECURITY.md
    - .planning/phases/04-statements/04-VALIDATION.md
  created:
    - test/unit/get-statement-no-tz.test.ts
    - test/fixtures/print-env-keys.mjs
actuals:
  tasks: 3
  commits: 4
plan_head_before: 82cdcc5d7daeb257b0cce4635e5d81eb344698f57b3b6e9a0a3cb958de4ee5d8
plan_head_after: 45bbcb7518919131a82ecfc0e43ce50a292c26b76c08cd75bf0703df492f84d3
completed: 2026-12-03
---

# Quick 261203-ahv: Phase 4 security audit fixes F1-F4 and F6 Summary

Impossible ISO instants are now rejected before `Date.parse`, an invalid statement path no longer spends the 60 s slot, a no-time-zone runtime fails before anything is sent, and `runNodeScript` gets a PATH-only env.

## What changed

- **F1 (T-04-02)**: `parseKyivInput` ISO branch uses `INSTANT.exec(t)`, reads year, month, day, hour, minute and second, and runs `validCalendar` before `Date.parse`. Five impossible inputs (`2026-02-30T00:00:00Z`, `2026-02-30T00:00:00+02:00`, `2026-04-31T10:00Z`, `2026-01-01T24:00:00Z`, `2027-02-29T12:00:00Z`) are rejected for both edges with zero `Date.parse` calls. Leap day and offset instants still parse to the same seconds. Proven at domain, `planRange` and `get_statement` level (zero requests, valid call at the same instant still served).
- **F4**: `#loadStatement` builds `statementPath(request.account, request.fromSeconds, to)` before `this.#limiter.acquire(...)`. Four invalid requests reject with RangeError, acquire is never called, nothing is fetched, a valid request at the same instant is served.
- **F3 choice (recorded)**: touch the formatter in `run()` with `formatKyivDate(nowMs)` between the unknown-account check and `getStatement`. The error text in `src/errors.ts` is unchanged. On a runtime without time-zone data the RangeError is raised before anything is sent and maps to `INTERNAL_ERROR_TEXT`, so "Nothing was sent to Monobank." is true.
- **F6**: `runNodeScript` spawns with `env: { PATH: process.env.PATH ?? '' }`. New fixture `test/fixtures/print-env-keys.mjs` prints only variable names.
- **F2 and audit artifacts**: row S8 reworded (separate limiter buckets, the call sends one statement request). `04-SECURITY.md`: T-04-02 closed, 30 of 30 closed, appended `| 30 | 30 | 0 |` audit row, F1 to F6 all "Resolved", T-04-11, T-04-16, T-04-23 notes updated. `04-VALIDATION.md` audit note lists F1 to F4 and F6 as resolved.

## RED at HEAD and mutation checks

All new tests were written before the fix and seen failing against the pre-fix code; each mutation was applied, seen failing, and restored (only restored code committed).

| Fix | RED / mutation result |
|-----|-----------------------|
| F1 | Guard absent (HEAD dates.ts): 14 failures: 5 rejected-ISO (dates), 4 range (bad-from/bad-to), 4 get_statement zero-request, 1 same-instant. The 3 valid-ISO regressions passed. Restored: 175 passed in the 4 files. |
| F4 | `acquire` moved back above the path line: the 4 F4 cases failed (47 file tests: 4 failed, 43 passed). Restored: 47 passed. |
| F3 | `formatKyivDate(nowMs);` touch deleted: the 3 stubbed-Intl cases failed, the real-Intl control passed (3 failed, 1 passed). Restored: 4 passed. |
| F6 | Env option absent (HEAD spawn.ts): the F6 test failed with "expected [ 'AI_AGENT', 'BASE_URL', ... ] to not include 'SPAWN_ENV_LEAK_SENTINEL'". Restored: 40 passed (spawn-guard + e2e stdio). |

## Verification (all with MONOBANK_TOKEN unset)

- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`: pass.
- `npm test`: 38 files, 920 tests passed, 0 failed (894 baseline + 26 new).
- `npm run smoke`: prints `0`, the index of `get_client_info` in the tool list (npx fetched the inspector fine).
- Plan gates: `INSTANT.exec(t)` count 1; statementPath-before-acquire ordering gate prints 1; non-comment `formatKyivDate(nowMs)` count 2; "separate limiter buckets" count 1; "will normally answer" count 0; `| closed |` count 30; `| 30 | 30 | 0 |` count 1; six Resolved F rows; `261203-ahv` in 04-VALIDATION count 1; "not fixed here" count 0.
- `git diff --exit-code package.json package-lock.json`: clean. Not touched: `.claude/CLAUDE.md`, `.planning/config.json`, `.planning/state.json`, `04-VERIFICATION.md`, `test/unit/text.test.ts`, STATE/ROADMAP/REQUIREMENTS.

## Deviations from Plan

- **[Rule 1 - Bug] Type error in new F4 test**: the open-ended case `{ account: 'a/b', fromSeconds: FROM }` failed `tsc` because `StatementRequest.toSeconds` is required (`number | undefined`). Fixed with `toSeconds: undefined`; committed as a separate test commit (66d9169). Vitest does not type-check, so only `npm run typecheck` caught it.
- The F6 test sits in a nested `describe('runNodeScript')` inside 'the spawn helpers' (so its `afterEach(vi.unstubAllEnvs)` is scoped to it) rather than a bare `it`; the test name is "gives the child only PATH, so no parent variable reaches it (F6)".
- The F4 and F3 mutations were applied explicitly by editing the fixed code. For F1 and F6 the mutation (guard removed, env option removed) is identical to the pre-fix HEAD code, so the RED run served as the mutation run.

## Known Stubs

None.

## Threat Flags

None. No new network endpoints, auth paths or schema changes. Residual T-ahv-07 (generic "Nothing was sent" text after a fetched page) accepted per the plan.

## Commits

- feaf62a fix(quick-261203-ahv): calendar-validate ISO instants before Date.parse (T-04-02, F1)
- 715b725 fix(quick-261203-ahv): path before acquire (F4), formatter before getStatement (F3), S8 wording (F2)
- 66d9169 test(quick-261203-ahv): make the open-ended F4 case type-check
- 45bbcb7 fix(quick-261203-ahv): PATH-only env for runNodeScript (F6) and close Phase 4 audit follow-ups

## Self-Check: PASSED

Files created exist (`test/unit/get-statement-no-tz.test.ts`, `test/fixtures/print-env-keys.mjs`); all four commits are on the worktree branch `worktree-agent-acd0b64dfb35bd34d`. The SUMMARY and PLAN are intentionally uncommitted (orchestrator docs commit).
