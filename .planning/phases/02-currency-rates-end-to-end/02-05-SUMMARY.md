---
phase: 02-currency-rates-end-to-end
plan: 05
subsystem: api-client
tags: [cache, ttl, in-flight-dedup, cooldown, stale-fallback, instructions, vitest]
requires:
  - phase: 02-02
    provides: MonobankClient, RatesResult, ENDPOINTS, get_currency_rates tracer
  - phase: 02-03
    provides: formatRatesText STALE and cache-age headers
  - phase: 02-04
    provides: RateLimitedError, IpBlockedError, getJson status mapping, fetch stub
provides:
  - TtlCache with peek(maxAge) and getOrLoad with in-flight de-duplication
  - 403 (24 h) and 429 (Retry-After) local cooldowns, no retry, no sleep
  - labelled stale fallback capped at 1 h (429, 403 cooldown, 5xx, network only)
  - DOCUMENTED_LIMITS.currencyRates and the rates sentence in INSTRUCTIONS
affects: [phase-3, phase-4]
actuals:
  tokens: 6200
  tasks: 3
  commits: 4
commits: 4
plan_head_before: dbd82195b3988d565573c5c952542064cb7f8ba35207877b94e026cdc7bddaeb
plan_head_after: f47c764704a5431886069fde3815afc752fad5d6ca17baf256d35c02a5c301e1
tech-stack:
  added: []
  patterns:
    - one promise chain per cache key, in-flight entry deleted in finally
    - cooldown checks inside the cache loader so a fresh hit is served first
    - stale fallback in each caller's catch, never written back to the cache
key-files:
  created:
    - src/monobank/cache.ts
    - test/unit/cache.test.ts
    - test/unit/client.test.ts
  modified:
    - src/monobank/client.ts
    - src/limits.ts
    - src/server.ts
    - test/e2e/rates.test.ts
    - test/e2e/stdio.test.ts
key-decisions:
  - "Cooldown state lives in the single MonobankClient, so it survives across tool calls in one server process"
  - "MalformedResponseError never serves stale data; stale fallback is limited to RateLimitedError, IpBlockedError and UpstreamError"
  - "The rates cadence is worded as a refresh cadence ('at most every 5 minutes'), never as a documented request limit"
requirements-completed: [RELI-02, RELI-03, TEST-01]
coverage:
  - id: D1
    description: "Two get_currency_rates calls within 300 s, sequential or concurrent, reach Monobank once; results say fetched now or cached, age N s"
    requirement: RELI-02
    verification:
      - kind: unit
        ref: "test/unit/cache.test.ts; test/unit/client.test.ts#cache"
        status: pass
      - kind: e2e
        ref: "test/e2e/rates.test.ts#cache"
        status: pass
    human_judgment: false
  - id: D2
    description: "A 403 or 429 starts a local cooldown with no upstream request and no retry; a cached value under 1 h is served labelled STALE with remaining seconds, otherwise the call fails fast with the seconds"
    requirement: RELI-03
    verification:
      - kind: unit
        ref: "test/unit/client.test.ts#403, #429, #stale"
        status: pass
      - kind: e2e
        ref: "test/e2e/rates.test.ts#403, #429"
        status: pass
    human_judgment: false
  - id: D3
    description: "Instructions state that rates need no token, refresh at most every 5 minutes and are cached 300 seconds, with no unsourced limit claim"
    verification:
      - kind: e2e
        ref: "test/e2e/stdio.test.ts#instructions"
        status: pass
      - kind: other
        ref: "npx @modelcontextprotocol/inspector@^2 --cli node dist/index.js --method initialize | jq"
        status: pass
    human_judgment: false
  - id: D4
    description: "Real Claude Desktop answers 'what is the dollar rate?' with no token set, showing USD/UAH, alpha codes and the cache note"
    verification: []
    human_judgment: true
    rationale: "Needs a human in Claude Desktop with a rebuilt dist/; not automatable here"
duration: ~25min
completed: 2026-12-02
status: complete
---

# Phase 2 Plan 05: TTL cache, cooldowns, stale fallback, instructions Summary

**An in-memory TtlCache with in-flight de-duplication sits under MonobankClient, a 403 starts a 24 h local cooldown and a 429 a Retry-After cooldown with no retry, and a last good value under 1 h is served labelled STALE; the instructions now state the rates facts in sourced wording.**

## What was built

- `src/monobank/cache.ts`: `TtlCache<V>` with an injected clock. `peek(key, maxAgeMs)` returns an entry only when its age is at least 0 and below the max (a backwards clock is a miss). `getOrLoad` returns a fresh hit, else joins or starts one promise chain per key; the in-flight entry is deleted in `finally`; failures are never stored.
- `src/monobank/client.ts`: `getRates()` goes through `getOrLoad('rates', 300 s)`. `blockedUntil` and `rateLimitedUntil` are checked inside the loader before any fetch, so a fresh hit is still served first. A 403 from `getJson` sets a 24 h cooldown, a 429 sets one from its `retryAfterSeconds`; both log one warn line with numbers only. The caller's catch serves `peek('rates', 1 h)` labelled with reason, age and the remaining `retryAfterSeconds` for `RateLimitedError`, `IpBlockedError` and `UpstreamError` only; everything else (including `MalformedResponseError`) is rethrown.
- `src/limits.ts`, `src/server.ts`: `DOCUMENTED_LIMITS.currencyRates.refreshSeconds = 300`; INSTRUCTIONS lost the old "currency rates are public and cached" clause and gained a rates line built from the constants.
- Tests: `test/unit/cache.test.ts` (9 tests), `test/unit/client.test.ts` (17 tests, fake timers), e2e `cache` (2), `403` (1), `429` (1), extended stdio `instructions` test.

## Task commits

| Task | Commit | Scope |
|------|--------|-------|
| 1 (tracer) | 80b24c6 | TtlCache, client cache wiring, e2e cache tests |
| 2 RED | b8709ab | failing client tests |
| 2 GREEN | 4ca9a73 | cooldowns, stale fallback, e2e 403 and 429 |
| 3 | f47c764 | limits, INSTRUCTIONS, instructions assertions, TTL drift guard |

The tracer gate was satisfied by re-running the automated `<verify>` (all green) before expansion; end-of-phase human verification mode, so no checkpoint.

## Mutation checks (each reverted)

1. Task 1: replacing the in-flight Map lookup in `getOrLoad` with `let pending = undefined` fails 3 tests: unit "de-duplicates concurrent loads for one key" and "rejects every joiner, stores nothing and loads again next time", and e2e "shares one upstream request between concurrent calls in a fresh session".
2. Task 2: adding `MalformedResponseError` to the stale-eligible errors fails "never serves stale data for a malformed response". (A first attempt that was not type-valid failed at the vitest global-setup `tsc` build, which is a stronger guard but not the test; the retry used type-valid code.)
3. Task 2: disabling the `blockedUntil` check in the loader fails the two 403 no-fetch cases ("without a cached value fails fast during the cooldown..." and "with a cached value serves a labelled stale result, then fails fast after the 1 h cap").

## Coverage (unit run, src/domain and src/monobank)

```
All files      |   99.57 |    97.46 |     100 |     100
 domain        |     100 |    96.73 |     100 |     100
  rates.ts     |     100 |    95.31 |     100 |     100 | 81,85-86
 monobank      |   99.13 |    98.48 |     100 |     100
  http.ts      |   97.22 |    95.45 |     100 |     100 | 44
```

`src/monobank/client.ts`, `cache.ts`, `endpoints.ts`, `schemas.ts`, `src/domain/currency.ts` and `mcc.ts` are 100 percent on every metric. Under this agent environment vitest 5 defaults the `text` reporter to `skipFull`, so fully covered files are absent from the table. That makes the plan's `... | grep -E "client\.ts"` command exit 1 even though the client is fully covered; a `json-summary` run confirmed `client.ts` and `cache.ts` at 100/100/100/100. In a plain terminal the row prints.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Synchronously throwing loader would leave a rejected promise in flight forever**
- **Found during:** Task 1 design review of research Pattern 1
- **Issue:** In the verified pattern the async IIFE runs `load()` before `#inflight.set(key, pending)`. A `load` that throws synchronously rejects the IIFE and runs `finally` (delete) before the promise is registered, so the rejected promise is then stored and every later call joins it.
- **Fix:** a leading `await Promise.resolve()` inside the chain, plus a unit test "recovers from a load that throws synchronously".
- **Files modified:** src/monobank/cache.ts, test/unit/cache.test.ts
- **Commit:** 80b24c6

**2. [Rule 3 - Blocking] Plan's coverage grep cannot match under skipFull**
- See Coverage above. No file change; verified with a `json-summary` reporter writing to the scratchpad. Not a gap in the code.

### Other notes

- The plan lists test names only in broad terms; the client test file also holds one `limits` describe (the TTL drift guard from Task 3) beside `cache`, `403`, `429` and `stale`.
- Per the orchestrator instruction, `.claude/CLAUDE.md`, `.planning/config.json` and `.planning/state.json` were not touched, no client config was edited and `claude mcp add` was not run.

## Acceptance checks

All grep acceptance checks pass (TtlCache 1, getOrLoad( 1, describe('cache' 1, useFakeTimers 1, describe('403' 1, instanceof IpBlockedError 3, refreshSeconds: 300 1, at most every 1, old rates clause 0, get_currency_rates in stdio test 2). `npm run smoke` exits 0 and the Inspector `initialize` jq check prints `true`. The `-t "403"` filter matches 3 unit tests.

## Pending manual check

Not performed (needs a human in Claude Desktop, VALIDATION.md manual-only row): rebuild `dist/`, relaunch Claude Desktop, ask "what is the dollar rate?" with no token set, confirm the USD/UAH line, the alpha codes and the cache note. Status: pending, handed to the orchestrator.

## Known Stubs

None. `get_client_info` remains the Phase 1 not-implemented stub by design (Phase 3).

## Threat Flags

None. No new endpoints, auth paths or file access; T-02-19 to T-02-22 are mitigated and test-covered, T-02-21 accepted (cache holds only the public rates array).

## Verification

`npm run typecheck && npm run lint && npm run format:check && npm test && npm run build` pass (15 test files, 208 tests), `npm run smoke` passes.

## Self-Check: PASSED

Created files exist (cache.ts, cache.test.ts, client.test.ts); commits 80b24c6, b8709ab, 4ca9a73, f47c764 are ancestors of HEAD.
