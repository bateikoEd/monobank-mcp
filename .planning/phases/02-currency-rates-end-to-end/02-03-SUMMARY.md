---
phase: 02-currency-rates-end-to-end
plan: 03
subsystem: currency-rates-pair-filtering
tags: [monobank, get_currency_rates, pair-parsing, unit-tests, zod-bounds]

requires:
  - phase: 02-currency-rates-end-to-end
    provides: tracer spine, DEFAULT_PAIRS, selectRates, formatRatesText (plan 02-02); describeCurrency and findCurrencyByAlpha (plan 02-01)
provides:
  - parsePairRequests, PairQuery and selectForQuery in the pure rates domain
  - get_currency_rates run() honouring the pairs argument (bare code, BASE/QUOTE, numeric, comma-joined, ALL)
  - Pure domain unit tests and tool-level handler tests with a stub RatesSource
  - rates-unknown-code.json fixture (9999/980 cross entry)
affects: [02-04, 02-05, phase-6]

tech-stack:
  added: []
  patterns:
    - "Model-written pair text is parsed by a never-throwing pure function; invalid tokens are echoed only as upper-case letters, digits and pair separators, 16 chars max, 10 echoes max"
    - "Tool tests build the handler with toToolHandler and a stub RatesSource, no global fetch"

key-files:
  created:
    - test/unit/rates.test.ts
    - test/unit/get-currency-rates.test.ts
    - test/fixtures/currency/rates-unknown-code.json
  modified:
    - src/domain/rates.ts
    - src/tools/get-currency-rates.ts

key-decisions:
  - "Invalid echoes are de-duplicated as well as capped, so repeated junk cannot fill the 10-echo budget with one value."
  - "A numeric part is any three digits (not checked against the ISO table); an unmatched numeric pair reports as not found with the UNKNOWN(n) label rather than as invalid input."

requirements-completed: []  # TOOL-01, NORM-02 and TEST-01 advanced here; the orchestrator updates REQUIREMENTS.md after merging (parallel run with 02-04)

plan_head_before: 29dd4d1f377fa91b4fae9ebc34499cc8d8d6a327fb1f7db41667f9e5c60ce51b
plan_head_after: e031d52c08ccc905bf76c1eb232b6f7408d2c2f0b550967e747978e19d160296
commits: 2

actuals:
  tokens: 5500 # chars/4 over the 5 created and modified files (about 22000 chars)
  tasks: 2
  commits: 2 # MEASURED: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD before this docs commit

status: complete
---

# Phase 2 Plan 03: pair filtering and unknown-code labels Summary

`get_currency_rates` now honours `pairs`: `["EUR"]`, `["usd/uah"]`, `["840/980"]`, `["USD/UAH, EUR"]` and `["ALL"]` all resolve through a pure `parsePairRequests` / `selectForQuery` pair, unreadable or reversed pairs come back as a normal result listing the available pairs, and an unknown upstream code is shown as `UNKNOWN(9999)`.

## Accomplishments

- **Task 1 (tracer, 0a80237):** `PairQuery`, `parsePairRequests` and `selectForQuery` added to `src/domain/rates.ts` beside the unchanged 02-02 exports. `run()` parses `args.pairs` first, still awaits `deps.rates.getRates()` when every entry is invalid (so available pairs can be listed, D-02), and formats `selectForQuery(result.rates, query)`. Tool schema, name, title and description are untouched. Handler tests cover the default set with `cached, age 12 s`, `["EUR"]` returning only the EUR/UAH line, and a 502 giving static `isError` text with `HTTP 502`. Tracer gate: `HUMAN_VERIFY_MODE` is the default `end-of-phase` and the tracer `<verify>` is automated-only, so it was re-run after the commit and passed (no checkpoint).
- **Task 2 (e031d52):** `test/unit/rates.test.ts` (describe blocks `parsePairRequests`, `selectForQuery`, `formatRatesText`) and the handler-level cases in `test/unit/get-currency-rates.test.ts`: all pair forms, case-insensitive `ALL`, reversed pair not an error, input-schema bounds (21 entries and a 33-character entry rejected), `UNKNOWN(9999)/UAH (UNKNOWN(9999) / Ukrainian Hryvnia): cross 1.5`, and the stale header (`STALE:`, `HTTP 403`, `900 s ago`, `retryAfterSeconds: 82800`, absent when undefined). No change to `formatRatesText` was needed: the 02-02 wording already satisfied every asserted string.

## Mutation check (Task 2 acceptance)

Removing `.slice(0, MAX_ECHO_LENGTH)` from `echoToken` made `echoes only upper-case letters, digits and separators, at most 16 characters (T-02-11)` fail (1 failed, 35 passed in `rates.test.ts`). The mutation was reverted with `git checkout -- src/domain/rates.ts`; the tree was clean for `src/` afterwards.

## Verification

- `npx vitest run test/unit/rates.test.ts test/unit/get-currency-rates.test.ts`: 47 passed.
- `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`: all pass, 11 test files, 125 tests (including the 02-02 e2e default-pairs strings).
- Acceptance greps: `grep -c "not published" src/domain/rates.ts` is 0; `describe('parsePairRequests'` and `describe('formatRatesText'` present; fixture contains 9999; `npx prettier --check test/fixtures/currency` exits 0.
- `git diff --name-only plan_head_before..HEAD` lists only the five plan files; none of `src/errors.ts`, `src/monobank/http.ts`, `vitest.config.ts` or other 02-04 files.

## Deviations from Plan

None - plan executed exactly as written. Out-of-plan environment notes: the worktree started at the initial commit and was fast-forwarded to the phase branch as instructed; per the orchestrator's parallel-run instructions STATE.md, ROADMAP.md and REQUIREMENTS.md were not touched and no state or roadmap verbs were run.

## Auth gates

None.

## Known Stubs

None.

## Threat Flags

None. T-02-11 (echo sanitisation) and T-02-12 (input bounds) are mitigated and test-asserted; T-02-13 (ALL output size) accepted as planned.

## Self-Check: PASSED

- FOUND: src/domain/rates.ts, src/tools/get-currency-rates.ts, test/unit/rates.test.ts, test/unit/get-currency-rates.test.ts, test/fixtures/currency/rates-unknown-code.json
- FOUND commits: 0a80237, e031d52
