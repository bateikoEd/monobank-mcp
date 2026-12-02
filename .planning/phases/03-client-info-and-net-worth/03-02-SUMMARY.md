---
phase: 03-client-info-and-net-worth
plan: 02
subsystem: config-and-rate-limiting
tags: [base-url-allow-list, token-sanity, rate-limiter, fail-fast, generator-validation]

requires:
  - phase: 02-currency-rates-end-to-end
    provides: EnvValidationError, RateLimitedError, DOCUMENTED_LIMITS, injected-clock style, generator scripts
provides:
  - isAllowedBaseUrl allow-list (https anywhere, http only on loopback, never with credentials) enforced in loadConfig
  - Token sanity check (whitespace or control character after normalization fails startup naming MONOBANK_TOKEN)
  - RateLimiter (acquire/cooldown on an injected clock, synchronous, timer-free, fail fast with retryAfterSeconds)
  - RateLimitedError.origin ('local' | 'upstream') and the honest "nothing was sent" local text
  - Validated and escaped scripts/generate-currencies.mjs with byte-identical output
affects: [03-01, 03-05]

tech-stack:
  added: []
  patterns:
    - "Allow-list parsed with the WHATWG URL parser, never a zod URL validator"
    - "Bucketed fail-fast limiter that stamps the attempt and never waits"

key-files:
  created:
    - src/monobank/rate-limiter.ts
    - test/unit/rate-limiter.test.ts
    - test/e2e/startup.test.ts
  modified:
    - src/config.ts
    - src/errors.ts
    - test/unit/config.test.ts
    - scripts/generate-currencies.mjs

key-decisions:
  - "Rejected URLs and tokens surface only as EnvValidationError variable names, so neither the URL, credentials nor the token can reach stderr."
  - "RateLimiter treats a clock that moved backwards as an open bucket (re-stamps), matching the TtlCache backwards-clock rule."
  - "Generator validates only entries it keeps from list three (older withdrawals are skipped before validation, as before)."

requirements-completed: [TOOL-02, RELI-01]

plan_head_before: ef8aa1c029b766c2ad9ec867657324b2de0a894d55d4c90e3a38a2e694f3a5ef
plan_head_after: 2bf1cc1770519406c78f29112459ad84558364512aefc44aab728b9e4a35d9bd
commits: 3

actuals:
  tokens: 6900 # chars/4 over the 7 changed or created files (27651 chars)
  tasks: 3
  commits: 3 # MEASURED: git rev-list --count ef8aa1c..HEAD before the docs commit

status: complete
---

# Phase 3 Plan 02: Base-URL allow-list, token sanity, RateLimiter and generator validation Summary

The personal token can now only be sent to https or a loopback fake (any other `MONOBANK_API_BASE_URL`, or one with credentials, exits 1 at startup naming only the variable), a fail-fast `RateLimiter` with a truthful "nothing was sent" error exists for plan 03-05 to wire in, and the currency generator validates and escapes what it writes.

## Accomplishments

- **Task 1 (tracer), commit 2525f85:** `isAllowedBaseUrl` in `src/config.ts` replaces `z.url()` with `z.string().refine(isAllowedBaseUrl)`, passing all 10 accepted and 16 rejected research cases. A token containing whitespace or a control character after normalization throws `EnvValidationError(['MONOBANK_TOKEN'])`. `test/e2e/startup.test.ts` spawns the built server only through `runRawSession` (no `node:child_process` import) for three rejected URLs, the tab-token case and the healthy loopback case.
- **Task 2, commit b32016c:** `src/monobank/rate-limiter.ts` (`acquire` stamps the attempt and throws `RateLimitedError(seconds, 'local')` while the window is open, seconds rounded up; `cooldown` extends and never shortens; backwards clock frees the bucket; zero timers). `RateLimitedError` gained `origin` (default `'upstream'`); `toToolError` has a local branch stating nothing was sent and quoting `DOCUMENTED_LIMITS.clientInfo`. The upstream 429 text is unchanged.
- **Task 3, commit 2bf1cc1:** the generator validates alpha `^[A-Z]{3}$`, numeric `^\d{3}$`, minor units and the list-three withdrawal date, validates `Pblshd` dates (falls back to `unknown`) and emits the alpha code with `JSON.stringify`.

## Verification

- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` (17 files, 257 tests, `MONOBANK_TOKEN` unset) and `npm run build` all pass.
- `git diff --exit-code src/data/currencies.ts` exits 0.
- Generator check from the plan (synthetic lists in the OS temp directory, plus an extra malformed-numeric case) passes.
- **Byte-for-byte rerun against the real SIX lists: possible and done.** `list-one.xml` and `list-three.xml` downloaded to the scratchpad (nothing committed), run through the new generator and `prettier --stdin-filepath src/data/currencies.ts`; `diff` against the committed `src/data/currencies.ts` is empty.

## Mutation checks (both reverted)

1. Accepting `http:` for any hostname (dropping the loopback check) made the startup case `http://example.com` fail (the server did not exit, the helper timed out).
2. Changing the window test from `now < until` to `now <= until` made 2 limiter tests fail: the 60_000 ms boundary case and the cooldown-expiry case.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] ESLint `no-confusing-void-expression` in the "returns undefined" limiter test**
- **Found during:** Task 2
- **Issue:** assigning the `void` return of `acquire` to a variable to prove it is not a promise is flagged.
- **Fix:** a targeted `eslint-disable-next-line` with a one-line reason in `test/unit/rate-limiter.test.ts`.
- **Commit:** b32016c

### Notes (not deviations)

- The local limiter text and the "nothing was sent" assertions live in `test/unit/rate-limiter.test.ts` (as the behavior list places them); `test/unit/errors.test.ts` is unchanged and still passes.
- `test/helpers/spawn.ts` in this worktree has no F-9 guard yet (plan 03-01 adds it in the parallel worktree). `test/e2e/startup.test.ts` was written against the documented `runRawSession` interface and already satisfies the guard (no token unless the base URL is loopback). It ran and passed here against the unguarded helper; it must be re-run after the merge with 03-01's guard.

## Known Stubs

None.

## Threat Flags

None. No new network, auth or file surface beyond the plan's threat model.

## Self-Check: PASSED

- FOUND: src/monobank/rate-limiter.ts, test/unit/rate-limiter.test.ts, test/e2e/startup.test.ts
- FOUND commits: 2525f85, b32016c, 2bf1cc1
