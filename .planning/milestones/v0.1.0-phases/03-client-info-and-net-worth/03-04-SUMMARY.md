---
phase: 03-client-info-and-net-worth
plan: 04
subsystem: net-worth
tags: [net-worth, integer-money, bigint, rates, cross-rate, e2e, vitest]
requires:
  - phase: 03-01
    provides: ownFundsByCurrency, clientInfoHeader, CREDIT_NOTE, formatAmount, formatMinor, ToolDeps.clientInfo, guarded e2e spawn helpers
  - phase: 02-05
    provides: RatesSource, parseRates, formatRate, the fake Monobank server
provides:
  - decimalOf, formatDecimal, convertMinor (exact decimal of a printed rate, one half-away-from-zero rounding)
  - computeNetWorth, needsRates, ratesUnavailableReason, formatNetWorthText
  - the real get_net_worth tool (token-gated, includeJars default true)
  - exact formatRate and rate bounds 0.000001 to 1000000 (D-23, Phase 2 follow-up F1)
affects: [03-05, phase-4, phase-6]
requirements-completed: [TOOL-05, NORM-01, NORM-04]
estimate:
  tokens: 70000
  raw_tokens: 70000
  tasks: 3
  confidence: low
actuals:
  tokens: 13200
  tasks: 3
  commits: 3
commits: 3
plan_head_before: b7af3837d6bf4d33b45192e9550642af1ce84ec7351133570d6039035c8d093b
plan_head_after: ff8d96644de80344a1245d0bf6fe670903bc06e9baff77c90d7e2177acac5d5d
status: complete
tech-stack:
  added: []
  patterns:
    - exact decimal of the printed rate (String(value) parsed into bigint mantissa and scale), never a float multiply
    - one rounding per currency, total is the sum of rounded integer subtotals
    - rates fetched only when a convertible foreign currency exists; typed rates failures are a normal result
key-files:
  created:
    - src/domain/decimal.ts
    - src/domain/net-worth.ts
    - src/tools/get-net-worth.ts
    - test/unit/decimal.test.ts
    - test/unit/net-worth.test.ts
    - test/e2e/net-worth.test.ts
  modified:
    - src/server.ts
    - src/domain/rates.ts
    - src/monobank/schemas.ts
    - test/unit/rates.test.ts
    - test/unit/schemas.test.ts
key-decisions:
  - "Conversion uses only the direct X/UAH pair: rateBuy, else rateCross labelled 'indicative, not a buy rate', else not converted; nothing is inverted or chained"
  - "A null-exponent currency (BGN, HRK, SLL, unknown codes) is never converted even when a rate exists"
  - "The rates STALE phrases are exported from rates.ts (STALE_PHRASES) and reused by the net-worth text, so the softened ip-blocked wording lives in one place"
  - "Rate fields are bounded to 0.000001 to 1000000; an out-of-range entry is dropped and counted like any invalid entry"
coverage:
  - id: C1
    description: "get_net_worth totals the fixture to 94923.27 UAH (minor 9492327) from one shared client-info request and one rates request, with no statement request"
    requirement: TOOL-05
    verification:
      - kind: e2e
        ref: "test/e2e/net-worth.test.ts#totals the fixture to 94923.27 UAH from one client-info request and one rates request"
        status: pass
      - kind: unit
        ref: "test/unit/net-worth.test.ts#output contract"
        status: pass
    human_judgment: false
  - id: C2
    description: "Each foreign currency is converted once with exact integer math and one half-away-from-zero rounding (USD 50 minor at 45.05 is 22.53 UAH, negative tie -22.53), labelled with rate kind and time; cross rates are marked indicative"
    requirement: NORM-01
    verification:
      - kind: unit
        ref: "test/unit/decimal.test.ts#convertMinor (table plus 200 seeded cases against an independent reference); test/unit/net-worth.test.ts#conversion"
        status: pass
    human_judgment: false
  - id: C3
    description: "Null-exponent and no-rate currencies are listed as not converted and excluded from the total by name; credit limits are never own funds"
    requirement: NORM-04
    verification:
      - kind: unit
        ref: "test/unit/net-worth.test.ts#conversion (BGN, CAD, credit limit cases)"
        status: pass
    human_judgment: false
  - id: C4
    description: "Rates unavailable gives a normal result with per-currency own funds and 'TOTAL: not computed'; client-info failure gives the static error; an unexpected rates error gives the internal error"
    requirement: TOOL-05
    verification:
      - kind: unit
        ref: "test/unit/net-worth.test.ts#tool and #rates outcome"
        status: pass
      - kind: e2e
        ref: "test/e2e/net-worth.test.ts#still returns subtotals and TOTAL: not computed when rates answer 503; #returns the static error when client info answers 503"
        status: pass
    human_judgment: false
  - id: C5
    description: "Rate values print exactly (1e30 and 1e-13) and rate entries outside 0.000001 to 1000000 are dropped"
    requirement: NORM-01
    verification:
      - kind: unit
        ref: "test/unit/rates.test.ts#prints extreme rates exactly; test/unit/schemas.test.ts#keeps rates exactly on the bounds, #drops and counts entries whose rate is outside the bounds"
        status: pass
    human_judgment: false
  - id: C6
    description: "No canary token or PII on stdout or stderr on the success and the rates-unavailable paths"
    verification:
      - kind: e2e
        ref: "test/e2e/net-worth.test.ts#keeps stdout JSON-RPC only and the canary and PII off every channel; #keeps the canary and PII off every channel when rates are unavailable"
        status: pass
    human_judgment: false
---

# Phase 3 Plan 04: get_net_worth end to end Summary

`get_net_worth` totals own funds across currencies in UAH with bigint-only conversion (one half-away-from-zero rounding per currency, cross rates labelled indicative, unconvertible currencies named and excluded), and rate values now print exactly and are bounded.

## What was built

**Task 1 (tracer, b51e7ca).** `src/domain/decimal.ts` (`decimalOf`, `formatDecimal`, `convertMinor`) takes the printed form of a rate as its exact decimal and divides once. `src/domain/net-worth.ts` builds the per-currency lines (uah, converted with buy or cross rate, not-converted with `unknown-exponent`, `no-rate` or `rates-unavailable`), the TOTAL line (with `excluding ...` or the "not computed" form), the Included line, the credit-limit section and the dropped caveat, matching the plan's 11-line output contract byte for byte. `src/tools/get-net-worth.ts` gates on the token, awaits the shared cached client info, fetches rates only when `needsRates` is true and turns the four typed rates failures into an `unavailable` outcome (anything else is rethrown to the static error). `src/server.ts` registers the tool and adds the instructions line. The e2e tracer proves 94923.27 UAH (minor 9492327) from one client-info request (canary as `x-token`), one rates request (no `x-token`) and no statement request. To avoid copying wording, `rates.ts` now exports `STALE_PHRASES` (with the softened `ip-blocked` phrase, see deviations) and `isoTime`.

**Task 2 (b059d55).** `test/unit/decimal.test.ts` (decimal tables, the 22.53 and -22.53 ties, a 200-case seeded property loop against an independently written quotient-and-remainder reference, and a source guard for the four float tokens) and `test/unit/net-worth.test.ts` (output contract, includeJars false, conversions, cross label, BGN and CAD exclusions, credit, the rates outcomes, `ratesUnavailableReason`, and the tool with `vi.fn` spies on both sources). No production fix was needed.

**Task 3 (ff8d966).** `formatRate` is `formatDecimal(decimalOf(value))` (the exponent-notation branch is gone), rate fields are `z.number().min(0.000001).max(1_000_000)`, and the e2e file gained tools/list and instructions, rates-503 subtotals, client-info-503 static error, the no-token case, and two raw sessions that keep stdout JSON-RPC only and the canary and PII off every channel.

## Verification

- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` (22 files, 357 tests) and `npm run build` pass, all run with `MONOBANK_TOKEN` unset.
- `npm run smoke` exits 0; the Inspector jq check for `get_net_worth` (readOnlyHint, `MONOBANK_TOKEN`, `60 seconds`, `never requests a statement`, described `includeJars`) prints true; the dependency gate (`["@modelcontextprotocol/server", "zod"]`, `files == ["dist"]`) prints true.
- Acceptance greps: no float tokens in `decimal.ts` or `net-worth.ts` (0 and 0), `toFixed` in `rates.ts` is 0, `formatDecimal` in `rates.ts` is 2, `1_000_000` in `schemas.ts` is 1, `usually` in `rates.ts` is 1, `indicative, not a buy rate` in `net-worth.ts` is 1.

## Mutation checks (reverted after each)

1. Rounding changed from half-away to truncation (`absolute / denominator`): 5 tests failed, namely both 22.53 / -22.53 `convertMinor` table rows, the 200-case property loop, and both net-worth tie tests. The output contract itself did not fail, because the fixture products (55627.1024, 24450.00) have no tie and truncate to the same minor units; the tie and property tests are what catch this mutation.
2. "Prefer `rateCross` over `rateBuy`" (cross wins when present): the plan expects the output contract to fail, but it does NOT, because `rates-ok.json` carries only `rateBuy` for USD and EUR (and only `rateCross` for GBP, JPY, BGN), so the order of preference is not observable in that fixture. The dedicated test `prefers the buy rate over the cross rate when both are present` fails as intended (1 failed, 35 passed). A stricter variant (ignore `rateBuy` entirely) fails the contract, includeJars-false, tie and preference tests (5 failed). So the contract-level claim in the plan's acceptance criterion is not literally true for this fixture; the buy-over-cross rule is pinned by the extra both-present test instead.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Softened `ip-blocked` STALE phrase and shared exports moved into Task 1**
- **Found during:** Task 1
- **Issue:** The net-worth rates line needs the three STALE phrases (including the softened F-4 `ip-blocked` wording) and the seconds-precision ISO time. Duplicating them in `net-worth.ts` would create a third copy of the wording.
- **Fix:** In Task 1, `rates.ts` exports `STALE_PHRASES` (carrying the softened `Monobank answered HTTP 403, which usually means it is blocking this IP address`) and `isoTime`; `net-worth.ts` imports them. Task 3 then covered the phrase with a test. No behaviour of `get_currency_rates` other than that planned phrase changed.
- **Files modified:** src/domain/rates.ts
- **Commit:** b51e7ca

**2. [Test expectation corrected while writing] Included line counts follow the label**
- The plan's behaviour list does not fix the Included format for a quoted type; the implementation prints `("a b\"c" 1)` (label then count, same as bare labels). The test pins that.

No other deviations. No auth gates. No new runtime dependency.

## Known Stubs

None.

## Threat Flags

None. The new surface is one token-gated read-only tool that reuses the existing client-info and rates requests (no new endpoint, no new request path).

## Parallel-run notes

STATE.md, ROADMAP.md and REQUIREMENTS.md were intentionally not edited (the orchestrator updates them after merging). 03-03 owns `src/domain/client-info.ts`, `src/domain/money.ts` and `src/monobank/client-info-schema.ts`; this plan only imports `ownFundsByCurrency`, `clientInfoHeader`, `CREDIT_NOTE`, `formatAmount` and `formatMinor` from them. The net-worth unit test copies the 03-01 `CREDIT_NOTE` wording into its 11-line contract, so it must keep passing after 03-03 merges (the plan states 03-03 keeps that text).

## Self-Check: PASSED

- FOUND: src/domain/decimal.ts, src/domain/net-worth.ts, src/tools/get-net-worth.ts, test/unit/decimal.test.ts, test/unit/net-worth.test.ts, test/e2e/net-worth.test.ts
- FOUND commits: b51e7ca, b059d55, ff8d966 (all ancestors of HEAD)
