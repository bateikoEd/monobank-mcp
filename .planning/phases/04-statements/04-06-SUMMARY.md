---
phase: 04-statements
plan: 06
subsystem: api
tags: [monobank, statement, rate-limiter, ttl-cache, cursor, stale-fallback, vitest]
requires:
  - phase: 04-statements
    provides: "04-02 ENDPOINTS.statement, statementPath, parseStatement, shared statement types, bounded TtlCache, fixtures; 04-03 StatementRejectedError and DOCUMENTED_LIMITS.statement.maxItems"
  - phase: 03-client-info-and-net-worth
    provides: "client-info loader order, RateLimiter, sticky auth and shared IP block, stale fallback pattern"
provides:
  - "MonobankClient.getStatement with a 300 s bounded cache keyed account|from|to-or-now"
  - "fail-fast statement limiter with serialization (acquire is the loader's first side effect)"
  - "cooldown on both personal buckets after a real 429 (statement or client info)"
  - "500-item truncation with nextTo cursor, stuck-cursor guard and boundary-id de-duplication"
  - "HTTP 400 remap to StatementRejectedError, labelled stale pages under 900 s"
  - "accountCurrency and cachedAccountIds memos (never load client info)"
affects: [04-07, 04-08]
tech-stack:
  added: []
  patterns:
    - "Stateful policy in one client: cache loader runs sticky auth, IP block, acquire, request, parse, cursor in a fixed order"
    - "Bounded Map memo with delete-then-set oldest-first eviction"
key-files:
  created:
    - test/unit/client-statement.test.ts
  modified:
    - src/monobank/client.ts
key-decisions:
  - "Constants STATEMENT_CACHE_MAX_ENTRIES and BOUNDARY_MEMO_MAX_ENTRIES (both 20) live in client.ts, not in endpoints.ts or limits.ts"
  - "The currency memo is replaced wholesale from each successful client-info load, so a closed account does not linger"
  - "The loader uses ENDPOINTS.statement.bucket literally for acquire and cooldown (the plan's grep contract), while other fields read from the local endpoint const"
requirements-completed: [RELI-05, TOOL-03, TOOL-04]
status: complete
plan_head_before: 3daaf75f30e00c79c1e98b1b97cd54787b1bfaa5dc708983dd27e6a83529428b
plan_head_after: d7aaeea5d0ba83de5b55bd9177d8bf7fba5969d8469af5494f07e027f62bce93
commits: 3
actuals:
  tokens: 17000
  tasks: 3
  commits: 3
duration: 35min
completed: 2026-12-03
---

# Phase 4 Plan 06: Statement Client Loader Summary

**`MonobankClient.getStatement` with a now-sentinel cache key, a fail-fast statement limiter that serializes different requests, cooldown on both personal buckets after a real 429, a 500-item cursor with boundary de-duplication, the 400 remap, labelled stale pages and the currency and account-id memos.**

## Performance

- Tasks: 3 (1 tracer, 2 auto TDD)
- Files: 2 (`src/monobank/client.ts`, `test/unit/client-statement.test.ts`), plus this SUMMARY
- New tests: 43 in `test/unit/client-statement.test.ts`; full suite at the end: 32 files, 737 tests passing
- `npm run typecheck`, `lint`, `format:check`, `test` and `build` clean with `MONOBANK_TOKEN` unset

## Accomplishments

- Task 1 (tracer): `getStatement` fetches through the real limiter, `getJson` and `parseStatement`, sorts newest first with a stable sort (F6), caches for 300 s, and keys an open-ended request with the literal `now` so "this week" asked twice is one request (F3).
- Task 2: truncation is decided on the raw count (`rawCount >= 500`), the cursor is the oldest returned time with a `to - 1` stuck-cursor guard and a "complete at range start" rule, the next page drops ids remembered at the boundary second and counts `duplicatesDropped`, and an explicit `to` with no usable memo reports `unmatchedBoundaryCount` (F8). The boundary memo is bounded to 20 and ignored past 900 s. `accountCurrency` and `cachedAccountIds` read memos and never load.
- Task 3: `acquire` is the loader's first side effect, so two different requests started together send one. A statement 429 cools both buckets and a client-info 429 now cools the statement bucket too (the one added line in `#loadClientInfo`, wording widened to "no personal request"). An upstream 400 becomes `StatementRejectedError` (slot stays spent, never stale). The stale catch mirrors `getClientInfo`: `limited-locally`, `rate-limited`, `ip-blocked`, `unavailable`, only under 900 s, never written back, never for a malformed body, a rejected token or a 400.

## Task Commits

1. Task 1 (tracer): `12c48d4` feat(04-06): statement loader tracer with now-sentinel cache key and newest-first sort
2. Task 2: `75e7ae3` feat(04-06): 500-item cursor, boundary de-duplication and currency memos
3. Task 3: `d7aaeea` feat(04-06): fail-fast statement limiter, cross-bucket cooldown, 400 remap and stale rules

## Mutation checks (recorded, then reverted)

- Task 1: keying the cache with the computed now-seconds instead of the `now` sentinel made the open-ended cache-hit case fail (1 failed, 3 passed). Reverted.
- Task 2: deciding truncation on the validated item count instead of `rawCount` made "decides truncation on the raw count when malformed entries are dropped" fail (1 failed, 20 passed). Reverted.
- Task 3: removing the client-info bucket cooldown from the statement 429 branch made "cools both buckets after a statement 429" fail (1 failed, 42 passed). Reverted.
- Task 3: moving `acquire` to after the request made 7 cases fail, including "sends exactly one request when two different requests start together" (two requests sent). Reverted (restored from a scratch copy; diff checked).

## Deviations from Plan

None in behavior. Notes:

- Test design adjustment (not a source change): the plan's memo-bound case says "after 21 truncated pages the first account's memo is gone". With a 60 s limiter, 21 different-key loads span 20 minutes, which would age every early memo out by itself and could not tell eviction from expiry. The test rewinds the fake clock to T0 + 61 s (the limiter frees a bucket whose clock moved backwards, a documented property) so both the first and second memos are young again; only the size bound can explain the first being gone, and the second still matching is the control. Changing the bound from 20 to 21 would fail it.
- Task 1 shipped minimal `cachedAccountIds` and `accountCurrency` that returned undefined, so `MonobankClient` satisfied `StatementSource` and typechecked; Task 2 replaced them with the real memos, as the plan sequences.
- The loader uses the literal `ENDPOINTS.statement.bucket` for `acquire` and for the statement cooldown rather than the local `endpoint` alias, to match the plan's grep contract (count is 3: acquire, the statement cooldown, and the client-info loader's added cooldown).
- Process: the persisted commit ledger file (`gsd-plan-head-before-04-06`) could not be written because the sandbox refuses compound git-dir writes (same as plans 04-02 and 04-03). `plan_head_before` is the worktree's starting commit after the fast-forward (`3daaf75`), and `commits: 3` was measured with `git rev-list --count 3daaf75..HEAD`.
- `actuals.tokens` is an approximation of chars/4 over the changed lines, not a measured count.

## Known Stubs

None.

## Threat Flags

None. No new network endpoint, auth path or file access beyond the plan's threat model (T-04-16 to T-04-21 are covered by tests: limiter boundary and serialization, cross-bucket cooldown, stale matrix, log-line and serialization safety, bounded cache and memo).

## Issues Encountered

None blocking. Every command ran with `MONOBANK_TOKEN` unset; tests use a made-up `canary-<uuid>` token on a fetch stub at `http://monobank.test`, and nothing reached the network. `STATE.md`, `ROADMAP.md` and `REQUIREMENTS.md` were not touched (the orchestrator updates them after merging, per the parallel-run instruction).

## Self-Check: PASSED

- Files exist: `src/monobank/client.ts`, `test/unit/client-statement.test.ts`.
- Commits `12c48d4`, `75e7ae3`, `d7aaeea` are ancestors of HEAD.
- Acceptance greps: `async getStatement(` 1, `maxEntries: STATEMENT_CACHE_MAX_ENTRIES` 1, `'now'` 3, `#currencyById` 3, `cachedAccountIds()` 1, `describe('boundary de-duplication'` 1, `ENDPOINTS.statement.bucket` 3, `new StatementRejectedError(` 1, `describe('errors and stale'` 1; no `console.` or `process.env` in `client.ts`.
