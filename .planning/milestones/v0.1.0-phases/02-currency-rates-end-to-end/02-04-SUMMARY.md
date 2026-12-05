---
phase: 02-currency-rates-end-to-end
plan: 04
subsystem: api-client
tags: [http, errors, retry-after, ip-block, body-cap, vitest, no-network]
requires:
  - phase: 02-02
    provides: getJson, HttpDeps, parseRates, MonobankClient, toToolError, get_currency_rates tracer
provides:
  - RateLimitedError and IpBlockedError with fixed model-facing texts
  - parseRetryAfter (1 to 6 digits, clamped 1..3600, else endpoint interval)
  - capped (1 MiB) streamed body read in getJson
  - createFetchStub, jsonResponse, textResponse, readFixture test helpers
  - vitest setup file that makes the global fetch reject (TEST-01 guard)
affects: [02-05]
tech-stack:
  added: []
  patterns:
    - status decided before any JSON parse
    - injected fetch stub, global fetch rejects under vitest
key-files:
  created:
    - test/helpers/fetch-stub.ts
    - test/setup/no-network.ts
    - test/unit/http.test.ts
    - test/unit/schemas.test.ts
    - test/fixtures/currency/forbidden.html
    - test/fixtures/currency/forbidden-plain.txt
    - test/fixtures/currency/rates-wrong-shape.json
    - test/fixtures/currency/rates-hostile-string.json
  modified:
    - src/errors.ts
    - src/monobank/http.ts
    - test/unit/errors.test.ts
    - vitest.config.ts
key-decisions:
  - "IpBlockedError text states only HTTP 403 and the locally configured cooldown seconds, never a block-duration claim (assumption A4)"
  - "Capped reader returns truncated=true and getJson maps a truncated 2xx to MalformedResponseError after the 403/429/non-2xx branches, so status mapping wins over body size"
requirements-completed: [RELI-04, RELI-03, TEST-01]
status: complete
duration: ~25 min
completed: 2026-12-02
commits: 3
plan_head_before: 29dd4d1f377fa91b4fae9ebc34499cc8d8d6a327fb1f7db41667f9e5c60ce51b
plan_head_after: 03ac961cd3c2d821ccfa38238948a274d03bbfe35ece0c8c5bf550d52e08a11f
actuals:
  tokens: 7000
  tasks: 3
  commits: 3
---

# Phase 2 Plan 04: HTTP status mapping, typed errors, no-network guard Summary

**429 and 403 become typed errors with fixed model-facing sentences and a bounded Retry-After, bodies are capped at 1 MiB, and every unit test runs with the global fetch rejecting.**

## What was built

- `src/errors.ts`: `RateLimitedError` and `IpBlockedError` (constant messages, a numeric `retryAfterSeconds`), and two new `toToolError` branches. The only interpolated value is the locally computed seconds number.
- `src/monobank/http.ts`: `parseRetryAfter`, the 403 (IP block, `IP_BLOCK_COOLDOWN_SECONDS`) and 429 branches placed before any JSON parse, and a streamed body reader that cancels past `MAX_BODY_BYTES`. A truncated 2xx is `MalformedResponseError`; 403, 429 and 5xx keep their mapping whatever the body size. One fetch per call, no retry, no sleep.
- `test/helpers/fetch-stub.ts`, `test/setup/no-network.ts` and the `setupFiles` entry in `vitest.config.ts`.
- Tests: `errors.test.ts` (upstream error texts, through the tool handler), `http.test.ts` (getJson, 429, 403, body cap, no-network guard; 36 tests), `schemas.test.ts` (parseRates, tool-level hostile string; 9 tests).

## Task commits

| Task | Commit | Scope |
|------|--------|-------|
| 1 (tracer) | 2307103 | typed errors, 403/429 branches, fetch stub, tool-handler tests |
| 2 | 36304c9 | capped body reader, getJson matrix tests, 403 fixtures |
| 3 | 03ac961 | hostile/malformed fixtures, schemas tests, no-network setup file |

The tracer was verified end to end (errors.test.ts through the real `MonobankClient` and `toToolHandler`) before expansion.

## Mutation checks (reverted after each)

1. Task 2, 403 branch moved after the JSON parse: forbidden.html and forbidden-plain.txt cases fail with `MalformedResponseError` (3 tests failed, including the oversized-403 case).
2. Task 3, `rateBuy` made to accept strings: first attempt was rejected at build time by `tsc` (`rates.ts` receives `string | number`), which is a stronger guard than the test. With a type-erasing cast (`as unknown as typeof rate`) the two hostile-string tests fail ("drops an entry whose rate is an instruction-shaped string", "keeps a hostile string out of the tool text").
3. Task 2 RED check: before the capped reader existed, the "valid JSON over the cap" and "stream that never ends" tests failed; the plain-garbage oversize case would have passed for the wrong reason, so the test uses valid JSON padded with spaces.

## Deviations from Plan

- **[Rule 2 - test strength]** The plan's oversize case would pass without the cap (garbage text fails JSON.parse anyway). I made the oversize body valid JSON (`[]` plus spaces) and added a never-ending stream test asserting the reader is cancelled. Files: `test/unit/http.test.ts`.
- **[Rule 1 - lint]** `@typescript-eslint/no-unsafe-*` flagged `res.body.getReader()` values as `any`; fixed with an explicit `ReadableStreamDefaultReader<Uint8Array>` annotation. File: `src/monobank/http.ts`.
- No gap was found in `src/monobank/schemas.ts`; it was not modified.
- Acceptance "git diff lists neither src/domain/rates.ts nor src/tools/get-currency-rates.ts": satisfied (12 changed files, none owned by 02-03).
- Per the orchestrator instruction, STATE.md, ROADMAP.md and REQUIREMENTS.md were not touched and no state/roadmap verbs were run. `.claude/CLAUDE.md`, `.planning/config.json` and `.planning/state.json` untouched.
- The hostile tool-level case sees "Not found ... EUR/UAH, EUR/USD" because the default pair set also contains EUR/USD, which the fixture does not carry; the assertion checks the plan's "EUR/UAH" prefix.

## Known Stubs

None.

## Threat Flags

None. No new endpoints, auth paths or file access beyond the plan's threat model; T-02-14 to T-02-18 are mitigated and test-covered.

## Verification

`npm run typecheck && npm run lint && npm run format:check && npm test && npm run build` all pass (11 test files, 131 tests). The plan's `-t "429"` and `-t "parseRates|no-network guard"` filters match tests (20 and 10 respectively).

## Self-Check: PASSED

All created files exist; commits 2307103, 36304c9, 03ac961 are ancestors of HEAD.
