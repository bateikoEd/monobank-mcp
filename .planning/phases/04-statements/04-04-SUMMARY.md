---
phase: 04-statements
plan: 04
subsystem: statement-range-planner
tags: [statements, dates, validation, pure-domain, kyiv-time]
status: complete
requires: [04-01, 04-03]
provides:
  - planRange, RangePlan, RangeErrorKind
  - MAX_RANGE_SECONDS and EARLIEST_FROM_SECONDS (read from limits data)
  - cursorIso
affects: [04-07]
tech-stack:
  added: []
  patterns: [pure planner with the clock as a parameter, fixed check order, limits read as data]
key-files:
  created:
    - src/domain/statement-range.ts
    - test/unit/statement-range.test.ts
  modified: []
key-decisions:
  - "The research module was lifted as written; only the two constants were re-pointed at DOCUMENTED_LIMITS and STATEMENT_FLOOR"
  - "parseEdge got an explicit return type so the Unix-seconds branch and parseKyivInput share one union under strict lint"
requirements-completed: [TOOL-03, NORM-03]
completed: 2026-12-03
commits: 2
plan_head_before: 3daaf75f30e00c79c1e98b1b97cd54787b1bfaa5dc708983dd27e6a83529428b
plan_head_after: b8f544c95db9f340825cc943ce38ae2f8b7b4df3e27f97bdb5a7ade81aca7690
actuals:
  tokens: 2800
  tasks: 2
  commits: 2
---

# Phase 4 Plan 04: Pure Range Planner Summary

`planRange` turns the model's `from` and `to` into a validated Unix-seconds range or one typed reason, with the clock as a parameter and no I/O. A range of exactly 2,682,000 seconds passes and one second more is `range-too-long`.

## What was built

- `src/domain/statement-range.ts`: `planRange`, `RangePlan`, `RangeErrorKind`, `MAX_RANGE_SECONDS` (= `DOCUMENTED_LIMITS.statement.maxRangeSeconds`), `EARLIEST_FROM_SECONDS` (= `STATEMENT_FLOOR.epochSeconds`), `cursorIso`. Check order: bad `from`, bad `to`, `from` in the future, before the 2017 floor, `from` not before `to`, range too long (judged after clamping `to` to now). An omitted `to` is open-ended, a future `to` is clamped and `toClamped` is set, and each edge's local-time rule (exact, gap, overlap) is returned. 9 to 10 digit strings are accepted as Unix seconds; `cursorIso` renders `Z` instants that parse back to the same second.
- `test/unit/statement-range.test.ts`: 34 tests in the describe blocks `tracer`, `boundaries`, `error kinds`, `unix seconds and cursor`, `clamping and open ranges`, `local-time rules`, `data and purity`.

## Verification

- `npx vitest run test/unit/statement-range.test.ts test/unit/dates.test.ts`: 110 passed.
- `npm run typecheck`, `lint`, `format:check`, `test` (32 files, 728 tests) and `build` all pass, run with `MONOBANK_TOKEN` unset.
- Acceptance greps: `export function planRange` 1, `DOCUMENTED_LIMITS.statement.maxRangeSeconds` 1, `Date.now` 0 in the module; `describe('boundaries'` 1 and `3337200` 1 in the test.
- Mutation check: changing `requested > MAX_RANGE_SECONDS` to `>=` failed the 2,682,000-second rows (the tracer pass case and the explicit-instant 2,682,000 row); reverted, suite green again.

## Deviations from Plan

None - plan executed as written. The research prototype passed the whole boundary and error-kind table unchanged, so no behaviour change was needed. One formatting-level difference: `parseEdge` carries an explicit return type (union of the two branches) instead of relying on `as const` inference; behaviour is identical.

Note for the orchestrator: the `commits: 2` frontmatter counts the two code commits measured before this SUMMARY was written; the docs commit containing this file is a third commit on the branch. STATE.md, ROADMAP.md and REQUIREMENTS.md were deliberately not touched (parallel run with 04-05 and 04-06).

## Known Stubs

None.

## Threat Flags

None. Mitigations for T-04-10 (pure validation before any cache, limiter or request, boundary pinned at 2,682,000 / 2,682,001) and T-04-11 (strict parsing forms, cursor round trip tested) are implemented and tested. Plan 04-07 still has to prove zero fetches and no slot spent end to end.

## Self-Check: PASSED

- FOUND: src/domain/statement-range.ts
- FOUND: test/unit/statement-range.test.ts
- FOUND commits: 02631b9, b8f544c
