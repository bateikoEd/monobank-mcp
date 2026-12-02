---
phase: 04-statements
plan: 01
subsystem: domain
tags: [time, europe-kyiv, intl, dst, iso8601]
requires: []
provides:
  - "src/domain/dates.ts: dependency-free Europe/Kyiv time module (parseKyivInput, formatKyivIso, formatUtcIso, formatKyivDate, kyivLocalToInstant, startOfKyivDay, endOfKyivDay, kyivFields, kyivOffsetSeconds, buildFormatter)"
affects: [04-04, 04-05, 04-07]
tech-stack:
  added: []
  patterns:
    - "Lazy module-level Intl.DateTimeFormat so missing tz data breaks only get_statement, never start-up"
    - "Source-scan test guarding against host-time-zone APIs"
key-files:
  created:
    - src/domain/dates.ts
    - test/unit/dates.test.ts
  modified: []
key-decisions:
  - "Lifted the research prototype verbatim (locked resolution 3) and added only formatKyivDate"
  - "Gap local time resolves to the transition instant (rule gap); overlap resolves to the earlier occurrence (rule overlap)"
  - "No test asserts on resolvedOptions().timeZone (prints Europe/Kiev on Node 22, 24, 26)"
requirements-completed: [NORM-03]
duration: 12min
completed: 2026-12-03
status: complete
commits: 2
plan_head_before: e09619f0a70789a6b3636f4387eabb83133c4858810d7e08e31ce02ed8587af5
plan_head_after: 6786af6a1ed1af074a34f29c2f2d63e7bf40940464fa32476ee8be30d138f022
actuals:
  tokens: 4300
  tasks: 2
  commits: 2
---

# Phase 4 Plan 01: Europe/Kyiv Time Module Summary

Intl-only Kyiv time module (`src/domain/dates.ts`) that converts Kyiv dates, Kyiv local date-times and ISO instants to exact UTC instants across both 2026 and 2027 DST transitions, and renders instants as whole-second UTC ISO and Kyiv ISO with offset, pinned by 76 tests.

## Tasks

| Task | Name | Commit | Files |
| ---- | ---- | ------ | ----- |
| 1 | Tracer: overlap, gap and Kyiv-date through the real module | eb9f09f | src/domain/dates.ts, test/unit/dates.test.ts |
| 2 | Worked tables, transition windows, day lengths, alias fallback, source guard | 6786af6 | test/unit/dates.test.ts |

Tracer gate: `<verify>` (vitest, typecheck, lint, format) re-ran green on the tracer slice before the expansion task started; `HUMAN_VERIFY_MODE` default with automated-only verify means no human checkpoint.

## What was built

- `src/domain/dates.ts`: lifted from 04-RESEARCH.md "Tested module", no imports, lazily built formatter (`getFormatter` with `??=`), `Europe/Kyiv` with `Europe/Kiev` fallback via the exported `buildFormatter(candidates)`. Added `formatKyivDate(epochMs)` (Kyiv calendar date `YYYY-MM-DD`) for the "Today in Kyiv is ..." texts of plan 04-07.
- `test/unit/dates.test.ts`: describe blocks `tracer`, `worked tables` (27 rows of the research table, plus the 1483221600 floor literal and whitespace trimming), `utc to kyiv` (5 rows), `rejected input` (9 cases, both edges), `transition windows` (4 transitions x 361 whole minutes = 1,444 instants: never `gap`, exact returns t, overlap returns t or t minus 1 h, same first 19 chars, offset 7200 or 10800 switching exactly at the transition second), `day lengths` (23/25/24 h), `formatKyivDate` (4 cases), `zone fallback`, `source guard` (10 forbidden substrings plus the multi-argument local `Date` regex).

## Verification

- `npx vitest run test/unit/dates.test.ts`: 76 passed.
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` (29 files, 598 tests), `npm run build`: all green. All run with `MONOBANK_TOKEN` unset.
- Acceptance greps: `export function parseKyivInput` 1, `export function formatKyivDate` 1, `hourCycle: 'h23'` 1, `^import ` 0, dependency gate `true`, `describe('transition windows'` 1, `describe('source guard'` 1, `resolvedOptions` in the test file 0.
- Mutation check (then reverted): changing the overlap `.sort((a, b) => a - b)` to descending failed 7 tests: the tracer overlap case, the four overlap rows of the worked tables (2026-10-25T03:00, 03:30, 03:59:59 and 2027-10-31T03:30) and the transition-window loop for both autumn transitions (2026 and 2027).

## Deviations from Plan

None - plan executed exactly as written. No worked-table row failed, so `src/domain/dates.ts` was not changed after Task 1 and differs from the research prototype only by the added `formatKyivDate` and the header comment line about the host time zone.

Minor note: the plan's "1,444 instants" total is asserted in the test as `transitions.length * 361` (a restatement), while each per-transition test asserts that exactly 361 minutes were checked.

## Auth gates

None.

## Known Stubs

None.

## Threat Flags

None. No new network, auth, file or schema surface; the module is pure. T-04-01 (lazy formatter) and T-04-02 (anchored regexes, `validCalendar`, 9 rejected-input cases) are mitigated as planned. T-04-SC: no package installed or changed.

## Self-Check: PASSED

- FOUND: src/domain/dates.ts
- FOUND: test/unit/dates.test.ts
- FOUND commits: eb9f09f, 6786af6
- `.planning/STATE.md`, `ROADMAP.md`, `REQUIREMENTS.md` not edited, per the parallel-run instruction (the orchestrator updates them after merging).
