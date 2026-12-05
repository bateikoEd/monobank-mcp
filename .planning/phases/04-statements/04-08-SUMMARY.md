---
phase: 04-statements
plan: 08
subsystem: testing
tags: [monobank, statement, e2e, stdio, loopback-fake, canary, vitest]
requires:
  - phase: 04-statements
    provides: "04-07 get_statement registered end to end; 04-02 statement-factory; 04-05 output contract; 04-06 client cache, limiter and cursor memo"
  - phase: 03-client-info-and-net-worth
    provides: "createServerTransport, runRawSession, childEnv, the loopback fake and the 03-LIVE-VERIFICATION model"
provides:
  - "setPrefixRoute (mode, sequence or function of the path) and requestsUnder on the loopback fake"
  - "Statement e2e over stdio: tracer, tool list, no token, invalid input, cache and limiter, pending, 500-item cursor flow across two processes, canary and hostile text on success, 429, 403 JSON, 403 HTML and 400"
  - "Instructions e2e extended with the statement fragments"
  - "Optional 04-LIVE-VERIFICATION.md checklist S1 to S8"
affects: []
tech-stack:
  added: []
  patterns:
    - "Prefix routes on the fake: exact route, then longest prefix, then default mode"
    - "Raw sessions with two identical calls prove the second call sends nothing after a failure"
key-files:
  created:
    - test/e2e/statement.test.ts
    - .planning/phases/04-statements/04-LIVE-VERIFICATION.md
  modified:
    - test/helpers/fake-monobank.ts
    - test/e2e/stdio.test.ts
key-decisions:
  - "The prefix-route precedence is itself tested over node:http inside the statement e2e file, because the global fetch is stubbed in tests (TEST-01)"
  - "Hostile text is checked per line (no Cc, Cf, Co, Cs, Zl or Zp character) and the single data row is split into exactly three JSON-quoted strings with the hostile words only inside them"
requirements-completed: [TOOL-03, TOOL-04, NORM-03, RELI-05, SEC-03]
status: complete
plan_head_before: 892e3cc5624f239dfda7509a1eba2d2f7675770b5576c3e6d264aabbbbcf3144
plan_head_after: d74081c9626faa4e270a4ba135bcc2bc310e5441284e9cf5df78353e1ccf2c0c
commits: 3
actuals:
  tokens: 8700
  tasks: 3
  commits: 3
duration: 20min
completed: 2026-12-03
---

# Phase 4 Plan 08: Statement e2e over stdio Summary

**All five Phase 4 success criteria are now proven against the built `dist/` over stdio with a loopback fake Monobank and a made-up canary token: invalid input costs nothing, repeats are cached, a different request fails fast, pending rows are marked, the 500-item cursor flow is safe across pages and processes, and no token or hostile byte reaches stdout or stderr on any path.**

## Performance

- Tasks: 3 (1 tracer, 2 auto)
- Files: 2 created, 2 modified (603 insertions, no `src/` change)
- New tests: 16 in `test/e2e/statement.test.ts`, 1 extended in `test/e2e/stdio.test.ts`; full suite 36 files, 891 tests passing
- `npm run typecheck`, `lint`, `format:check`, `test`, `build` and `smoke` clean with `MONOBANK_TOKEN` unset

## Accomplishments

- Task 1 (tracer): `FakeAnswer`, `setPrefixRoute` and `requestsUnder` added to the fake (exact `setRoute` routes still win, then the longest prefix, then the default mode; arrays repeat their last entry; functions get the path). Tracer test: after `get_client_info`, `get_statement` for `acc-uah-black-0001` and 2026-11-01 to 2026-11-15 returns the expected header, range, "Showing 4 of 4 fetched" and `-450.00 UAH (minor -45000)`, and the fake saw exactly one statement request, `/personal/statement/acc-uah-black-0001/1793484000/1794779999`, with `x-token` equal to the canary. Two more tests prove precedence (exact over longest prefix over shorter prefix over default, `requestsTo` stays exact) and the sequence and function answers. The four older e2e files (client-info, client-info-limits, rates, net-worth) still pass, and so does the spawn-guard source scan.
- Task 2: describe blocks `tool list and no token`, `invalid input`, `cache and limiter`, `pending` and `cursor flow`. Over stdio: the tool lists `account, from, limit, offset, to`, each described, with `readOnlyHint`; no token gives "MONOBANK_TOKEN is not set" and the fake sees nothing; a too-long range ('2682000 seconds'), account `0`, a `from` one day ahead ('future'), `limit: 0` and `offset: -1` (the SDK's validation text names the field) all send zero requests, and a valid call right after still succeeds. The same closed-range call twice makes one request, a different range then fails fast ("nothing was sent", `retryAfterSeconds`, count still 1); an open-ended range twice makes one request and says "The range ends at the time of the fetch". The hold fixture gives a `- [PENDING] ` row and "Pending, not included: 1 row(s).". Cursor flow, process 1: "Showing 100 of 500 fetched", `truncated: true, hasMore: true`, `nextOffset: 100`, no `nextTo: `; with offset 400 the `nextTo: <ISO>Z (unix 1794670060)` line appears with the request count still 1; a call using that ISO value as `to` is refused locally with the count still 1. Process 2: `to` set to the cursor sends exactly one request ending `/1793484000/1794670060`, reports `truncated: false` and the boundary-second note.
- Task 3: describe `stdout and canary` with five raw sessions (success with the hostile fixture, 429 with `retry-after: 45`, 403 JSON echoing the canary, 403 HTML, 400 echoing the canary). Each asserts JSON-RPC-only stdout and that neither stdout nor stderr contains the canary, any planted marker, `UA00SENTINELIBAN`, `SENTINEL-EDRPOU`, `SENTINEL-RECEIPT`, `SENTINEL-INVOICE`, `SENTINEL-EXTRA` or `31415926`. The hostile success has no line with a control, format, private-use, surrogate or separator character, one `- ` row, and exactly three JSON-quoted strings that hold every hostile word. The 429, 403 and 400 first calls carry "HTTP 429 / retryAfterSeconds: 45", "MONOBANK_TOKEN ... rejected", "HTTP 403" and "HTTP 400 ... Do not repeat the same call"; in each the second call sends no new request (one statement request in total). `stdio.test.ts` gains the instructions fragments `get_statement`, `get_client_info`, `31 days`, `500`, `nextTo` and the get_statement description check (`MONOBANK_TOKEN`, `60 seconds`); the existing fragments and the canary test's `toHaveLength(2)` are untouched.
- `04-LIVE-VERIFICATION.md` written (optional, pending, nothing blocks on it) with a safety section and rows S1 to S8 with blank results; it was not run and no token was asked for or used.

## Task Commits

1. Task 1 (tracer): `4550fdb` test(04-08): tracer, get_statement over stdio against the loopback fake with prefix routes
2. Task 2: `f846a5f` test(04-08): stdio e2e for the tool list, invalid input, cache, limiter, pending and the 500-item cursor flow
3. Task 3: `d74081c` test(04-08): canary and hostile text over raw stdio on success, 429, 403 and 400; instructions e2e; live checklist

## Tracer gate

After Task 1 the end-to-end verify was re-run (statement e2e, spawn-guard, the four older e2e files, typecheck, lint, format) and passed before any expansion.

## Mutation check (recorded, then reverted)

Commenting out `throw new StatementRejectedError()` in the HTTP 400 branch of `src/monobank/client.ts` (so the `UpstreamError` propagates) made exactly one test fail, the 400 raw-session case: `expected 'Monobank returned an unexpected respo...' to contain 'Do not repeat the same call'`. The line was restored; `git status` shows no `src/` change and the rebuilt `dist/` matches.

## Acceptance greps

`setPrefixRoute` and `requestsUnder` each 2 or more in the fake; `createServerTransport(` 1 or more in the statement e2e; `describe('cursor flow'` 1; `describe('invalid input'` 1; `Date.now()` 2; `describe('stdout and canary'` 1; `'nextTo'` in stdio.test.ts 1; `toHaveLength(2)` in stdio.test.ts 1; `04-LIVE-VERIFICATION.md` exists and `S8` count 1. No new dependency, `src/` unchanged.

## Deviations from Plan

None in behaviour. Notes:

- The plan commit ledger (`.git/worktrees/.../gsd-plan-head-before-04-08`) could not be written from inside the worktree sandbox, so `plan_head_before` is the HEAD at the start (the fast-forward result `892e3cc`) and `commits: 3` was measured with `git rev-list --count 892e3cc..HEAD`.
- The exact-route precedence check probes the fake with `node:http` rather than a spawned server, because the global `fetch` is stubbed in tests (TEST-01); it lives in the `tracer` describe as the plan asked ("checked in this file").
- The plan's strings 'nothing was sent' are lower case in the local-limiter text ("(nothing was sent)") and capitalised in the input-error text; the tests use the form that each path emits.
- Per the orchestrator, `STATE.md`, `ROADMAP.md` and `REQUIREMENTS.md` were not edited and no state, roadmap or requirements verbs were run.

## Product bugs found

None. Every case passed against the built server on the first run.

## Auth gates

None. No real token was used: every spawn went through `createServerTransport` or `runRawSession` with `childEnv({ token: canary, baseUrl: fake.baseUrl })`, and `MONOBANK_TOKEN` was unset in the shell for every command.

## Known Stubs

None.

## Threat Flags

None. T-04-26 to T-04-29 are covered by the raw-session, spawn-guard, hostile-row and checklist items above.

## Self-Check: PASSED

- Files exist: `test/e2e/statement.test.ts`, `test/helpers/fake-monobank.ts`, `test/e2e/stdio.test.ts`, `.planning/phases/04-statements/04-LIVE-VERIFICATION.md`, this SUMMARY.
- Commits exist and are ancestors of HEAD: `4550fdb`, `f846a5f`, `d74081c`; the count from `plan_head_before` to HEAD is 3.
