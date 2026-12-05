---
phase: 04-statements
plan: 03
subsystem: errors-limits-sanitizer
tags: [errors, limits, sanitizer, statements, security]
status: complete
requires: []
provides:
  - DOCUMENTED_LIMITS.statement.maxRangeSeconds and maxItems
  - STATEMENT_FLOOR and STATEMENT_INPUT
  - StatementInputError, StatementInputKind, StatementInputDetails
  - StatementRejectedError and STATEMENT_REJECTED_TEXT
  - sanitizeText replacing invisible fillers
affects: [04-04, 04-05, 04-06, 04-07]
tech-stack:
  added: []
  patterns: [static model-facing error texts built only from locally computed numbers, limits as data with sources]
key-files:
  created:
    - test/unit/text-fillers.test.ts
  modified:
    - src/limits.ts
    - src/errors.ts
    - src/domain/text.ts
    - test/unit/errors.test.ts
key-decisions:
  - "StatementRejectedError extends Error, not UpstreamError, so the client stale fallback can never serve data for a 400"
  - "bad-limit and bad-offset texts read STATEMENT_INPUT, the same constants the tool schema will use"
  - "FILLERS is an alternation of escaped code points, not a character class, because ESLint no-misleading-character-class rejects combining characters in a class"
requirements-completed: [TOOL-03, SEC-03, RELI-05]
duration: 20min
completed: 2026-12-03
actuals:
  tokens: 8000
  tasks: 3
  commits: 3
plan_head_before: e09619f0a70789a6b3636f4387eabb83133c4858810d7e08e31ce02ed8587af5
plan_head_after: 4d5ad046ee38acb58ad2b302e700c4942ab644d54f2d21d29ce2e65a74f08296
---

# Phase 4 Plan 03: Statement limits, error texts and sanitizer fillers Summary

The statement limits now live once in `src/limits.ts` with honest sources, every statement input error and the HTTP 400 case has a static fix-oriented text, and the shared sanitizer strips blank-rendering filler characters.

## What was built

- **Task 1 (tracer, 723f83a):** `src/limits.ts` header no longer claims a live check; `DOCUMENTED_LIMITS.statement` gained `maxRangeSeconds: 2_682_000` (OpenAPI v250818) and `maxItems: 500` (provider documentation v261113, F6); `STATEMENT_FLOOR` and `STATEMENT_INPUT` added. `StatementInputError` plus the exact range-too-long text (span as days, hours, minutes and seconds through integer arithmetic) go through `toToolError`.
- **Task 2 (fe025a0):** static texts for all eleven `StatementInputKind` values (bad-limit and bad-offset read `STATEMENT_INPUT`, before-floor reads `STATEMENT_FLOOR`), `StatementRejectedError` with `STATEMENT_REJECTED_TEXT` (HTTP 400, do not repeat the same call, check the id with get_client_info), and the local-limit text widened to "for client info and for statements".
- **Task 3 (4d5ad04):** `FILLERS` added to `sanitizeText` for U+034F, U+115F, U+1160, U+17B4, U+17B5, U+2800, U+3164 and U+FFA0; new `test/unit/text-fillers.test.ts` covers fillers, the 200 and 100 code point caps, surrogate-pair safety and the one-line hostile mix.

## Verification

`npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` (29 files, 554 tests) and `npm run build` all pass with `MONOBANK_TOKEN` unset. `test/unit/text.test.ts` and `package.json` are untouched.

Mutation check (Task 2): making `StatementRejectedError` extend `UpstreamError` failed "is not an UpstreamError, so the stale fallback can never serve it" (1 failed, 30 passed); reverted, all green again.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] FILLERS written as an alternation instead of a character class**
- **Found during:** Task 3
- **Issue:** ESLint `no-misleading-character-class` rejects combining characters (U+034F, U+17B4, U+17B5) inside a class.
- **Fix:** `/͏|ᅟ|ᅠ|឴|឵|⠀|ㅤ|ﾠ/gu`. Behaviour is identical.
- **Files modified:** src/domain/text.ts
- **Commit:** 4d5ad04

**2. [Rule 3 - Blocking] Test used `String.prototype.isWellFormed`**
- **Found during:** Task 3
- **Issue:** the TypeScript lib target does not include it (TS2550).
- **Fix:** the surrogate check uses `\p{Cs}` plus an every-character assertion instead.
- **Files modified:** test/unit/text-fillers.test.ts
- **Commit:** 4d5ad04

**3. [Process] Plan commit ledger file not written**
- The worktree sandbox refused a write to the shared git-dir path, so the per-plan ledger file was not created. The base `e09619f` was recorded manually and `commits: 3` was measured with `git rev-list --count e09619f..HEAD`.

**4. [Process] Escape handling when writing files**
- The file-write tool turned `\uXXXX` escapes into literal invisible characters in the first draft of text.ts and the test. Caught by ESLint (`no-irregular-whitespace`, `no-misleading-character-class`) and rewritten with real escape sequences; a non-ASCII scan confirms only the `…` ellipsis remains.

## Known Stubs

None.

## Threat Flags

None. No new network endpoint, auth path or file access was added.

## Notes for downstream plans

- 04-07 should import `STATEMENT_INPUT` for the `limit` and `offset` schema bounds and pass `todayKyiv` from `formatKyivDate` (plan 04-01) into `StatementInputError`.
- 04-06 should throw `StatementRejectedError` for an upstream HTTP 400 on the statement path.
- All acceptance greps pass: `Verified against the live API` count 0, `maxRangeSeconds: 2_682_000` 1, `STATEMENT_FLOOR` 1, `STATEMENT_INPUT` 1, `class StatementInputError` 1, `class StatementRejectedError` 1, `for client info and for statements` 1, `FILLERS` 2.

## Self-Check: PASSED

- Files: src/limits.ts, src/errors.ts, src/domain/text.ts, test/unit/errors.test.ts, test/unit/text-fillers.test.ts all present.
- Commits 723f83a, fe025a0, 4d5ad04 are ancestors of HEAD.
