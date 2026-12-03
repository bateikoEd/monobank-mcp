---
phase: quick-261203-ahv
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/domain/dates.ts
  - test/unit/dates.test.ts
  - test/unit/statement-range.test.ts
  - test/unit/get-statement.test.ts
  - src/monobank/client.ts
  - src/tools/get-statement.ts
  - test/unit/client-statement.test.ts
  - test/unit/get-statement-no-tz.test.ts
  - .planning/phases/04-statements/04-LIVE-VERIFICATION.md
  - test/helpers/spawn.ts
  - test/fixtures/print-env-keys.mjs
  - test/unit/spawn-guard.test.ts
  - .planning/phases/04-statements/04-SECURITY.md
  - .planning/phases/04-statements/04-VALIDATION.md
autonomous: true
requirements: [TOOL-03, RELI-01, SEC-01, TEST-01]

estimate:
  tokens: 90000
  raw_tokens: 90000
  tasks: 3
  confidence: low

must_haves:
  truths:
    - "parseKyivInput rejects 2026-02-30T00:00:00Z, 2026-02-30T00:00:00+02:00, 2026-04-31T10:00Z, 2026-01-01T24:00:00Z and 2027-02-29T12:00:00Z for both edges without calling Date.parse, while real ISO instants (leap day 2028-02-29T12:00:00Z, 2024-02-29T23:59:59+02:00, 2026-12-31T23:59:59Z) still parse to the same seconds (T-04-02, F1)"
    - "get_statement answers those impossible ISO instants with the static 'value was not understood' text, sends zero requests, and a valid call at the same instant is still served (no 60 s slot spent) (T-04-02, F1)"
    - "MonobankClient.getStatement builds and validates the statement path before RateLimiter.acquire: a malformed account or a negative or fractional second rejects with RangeError, acquire is never called, nothing is fetched, and a valid request at the same instant is served (F4)"
    - "On a runtime without Kyiv time-zone data, get_statement with a Unix-seconds or Z-instant range fails before StatementSource.getStatement is called, so the internal-error text 'Nothing was sent to Monobank.' is true on that path (F3)"
    - "runNodeScript starts its child with only PATH in the environment, so a parent variable never reaches the child (F6)"
    - "04-LIVE-VERIFICATION.md row S8 says the get_statement right after get_client_info sends one statement request (separate buckets); 04-SECURITY.md shows T-04-02 closed, 30 threats with 30 closed, and F1 to F6 resolved; 04-VALIDATION.md lists F1 to F4 and F6 as resolved (F2)"
    - "With MONOBANK_TOKEN unset, typecheck, lint, format:check, build, smoke and the full suite (894 existing plus at least 20 new tests) pass"
  artifacts:
    - path: "src/domain/dates.ts"
      provides: "ISO-instant branch of parseKyivInput captures the date and time groups and runs validCalendar before Date.parse"
      contains: "INSTANT.exec(t)"
    - path: "src/monobank/client.ts"
      provides: "#loadStatement builds the statement path before the limiter acquire"
      contains: "statementPath(request.account, request.fromSeconds, to)"
    - path: "src/tools/get-statement.ts"
      provides: "run() builds the lazy Kyiv formatter before the first call that can send a request"
      contains: "formatKyivDate(nowMs)"
    - path: "test/unit/get-statement-no-tz.test.ts"
      provides: "No-time-zone-data runtime cases for get_statement (F3) plus a real-Intl control"
      contains: "INTERNAL_ERROR_TEXT"
    - path: "test/fixtures/print-env-keys.mjs"
      provides: "Fixture that prints only the sorted names of its environment variables"
      contains: "Object.keys(process.env)"
    - path: "test/helpers/spawn.ts"
      provides: "runNodeScript with an explicit PATH-only child env"
    - path: ".planning/phases/04-statements/04-SECURITY.md"
      provides: "T-04-02 closed, audit trail 30/30/0, follow-ups resolved"
      contains: "| 30 | 30 | 0 |"
    - path: ".planning/phases/04-statements/04-LIVE-VERIFICATION.md"
      provides: "Corrected S8 row"
      contains: "separate limiter buckets"
    - path: ".planning/phases/04-statements/04-VALIDATION.md"
      provides: "Audit-additions note with F1 to F4 and F6 resolved"
      contains: "261203-ahv"
  key_links:
    - from: "src/domain/statement-range.ts"
      to: "src/domain/dates.ts"
      via: "parseEdge -> parseKyivInput; the ISO branch rejects an impossible calendar date before Date.parse, so planRange returns bad-from or bad-to before any cache, limiter or network"
      pattern: "INSTANT\\.exec\\(t\\)"
    - from: "src/tools/get-statement.ts"
      to: "src/domain/dates.ts"
      via: "formatKyivDate(nowMs) called after the unknown-account check and before deps.statements.getStatement"
      pattern: "formatKyivDate\\(nowMs\\)"
    - from: "src/monobank/client.ts"
      to: "src/monobank/endpoints.ts"
      via: "statementPath(request.account, request.fromSeconds, to) runs before this.#limiter.acquire(ENDPOINTS.statement.bucket, intervalMs)"
      pattern: "statementPath\\(request\\.account"
    - from: "test/e2e/stdio.test.ts"
      to: "test/helpers/spawn.ts"
      via: "runNodeScript(fixture) for the not-json negative control, now with a PATH-only env"
      pattern: "runNodeScript\\("
---

<objective>
Close the Phase 4 security audit follow-ups F1 to F4 and F6 from `.planning/phases/04-statements/04-SECURITY.md` (F5 was already resolved by the Nyquist audit in `test/unit/dates-lazy.test.ts`).

- F1 (threat T-04-02, Tampering, medium): the ISO-instant branch of `parseKyivInput` hands `Date.parse` impossible dates, which roll over (`2026-02-30T00:00:00Z` becomes 2026-03-02) and then send one token-bearing request and spend the 60 s statement slot. Add strict calendar and hour validation before `Date.parse`.
- F4: `#loadStatement` in `src/monobank/client.ts` calls `acquire` before `statementPath` validates the path. Build the path first.
- F3: on a runtime without time-zone data, a Unix-seconds or Z-instant range never touches the formatter, so the request is sent, the renderer then throws, and the reply says "Nothing was sent to Monobank", which is false. **Chosen fix (recorded):** touch the formatter in `run()` with `formatKyivDate(nowMs)` before `getStatement`. Reading the code shows this works: `formatKyivDate` is already imported in `src/tools/get-statement.ts`, and on a no-time-zone runtime it throws a RangeError (via `getFormatter` and `buildFormatter`). `toToolHandler` maps that to `INTERNAL_ERROR_TEXT`, whose "Nothing was sent" is then true. The error text itself is not changed.
- F6: `runNodeScript` in `test/helpers/spawn.ts` inherits `process.env`. Give it a PATH-only env.
- F2 and audit artifacts: correct row S8 in `04-LIVE-VERIFICATION.md`, then mark T-04-02 closed and F1 to F4 and F6 resolved in `04-SECURITY.md` (30 threats, 30 closed) and in the `04-VALIDATION.md` audit note.

Purpose: an invalid date or path must never spend the one-per-60-seconds statement slot or send a token-bearing request, and every "Nothing was sent" claim must be true.
Output: the fixes in `src/domain/dates.ts`, `src/monobank/client.ts`, `src/tools/get-statement.ts` and `test/helpers/spawn.ts`, regression tests that fail at HEAD 3c4ad5b, and updated Phase 4 audit artifacts.
</objective>

<execution_context>
@~/.claude/gsd-core/workflows/execute-plan.md
@~/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@.planning/STATE.md
@.claude/CLAUDE.md
@.planning/quick/261203-ahv-fix-phase-4-security-audit-findings-f1-f/261203-ahv-TASK.md
@.planning/phases/04-statements/04-SECURITY.md
@src/domain/dates.ts
@src/monobank/client.ts
@src/tools/get-statement.ts
@test/helpers/spawn.ts

Environment for every command in this plan:
- The executor's git worktree has no `node_modules`. Run `npm ci` once at the checkout root before anything else. It installs from the existing lockfile; do not add, remove or bump any package.
- Prefix EVERY command with `env -u MONOBANK_TOKEN`. Never use a real Monobank token. The only tokens in tests are made-up canaries. Nothing may contact api.monobank.ua.
- `vitest run` builds `dist/` first through `test/global-setup.ts`, so any vitest command also proves the build compiles.
- Baseline at HEAD 3c4ad5b: 37 test files, 894 tests passed.

Interfaces the executor needs (already in the codebase, no exploration required):
- `src/domain/dates.ts`: `parseKyivInput(text, edge)` returns `ParsedInstant`, which is `{ ok: true, seconds, rule }` or `{ ok: false }`. The module-private `validCalendar(y, mo, d, h = 0, mi = 0, s = 0)` rejects month outside 1..12, day below 1, hour above 23, minute or second above 59, and any day that rolls over, using `Date.UTC` and `getUTC*`. `INSTANT` already captures group 1 year, 2 month, 3 day, 4 hour, 5 minute and an optional group 6 second (fractional seconds and offset are not captured). The lazy `getFormatter()` is used by `kyivFields`, `formatKyivDate` and the others.
- `src/monobank/endpoints.ts`: `statementPath(account, fromSeconds, toSeconds)` throws `RangeError('Invalid statement request parameters.')` for an account that fails `/^[A-Za-z0-9_-]{1,64}$/` or for a value that is not a safe non-negative integer. This file does NOT change.
- `src/monobank/rate-limiter.ts`: `RateLimiter.prototype.acquire(bucket, minIntervalMs)` is a prototype method, so `vi.spyOn(RateLimiter.prototype, 'acquire')` observes the client's private limiter.
- `src/tools/define-tool.ts`: `toToolHandler(def, deps)` catches any error, calls `deps.logError('tool <name> failed: <err.name>')` and returns `{ isError: true, content: [{ text: toToolError(err) }] }`. A plain RangeError maps to `INTERNAL_ERROR_TEXT` from `src/errors.ts`. `ToolDeps` is `{ token, logError, rates, clientInfo, statements, now }`.
- `test/setup/no-network.ts` stubs the global `fetch` with `vi.stubGlobal` in every file. `vi.unstubAllGlobals()` would remove that stub too.
- Test helpers: `createFetchStub`, `jsonResponse`, `readFixture` (`test/helpers/fetch-stub.ts`). In `test/unit/get-statement.test.ts`: the `setup(replies)` harness with `statementCalls()`, the `spySource()` pattern and `VALID`, all with T0 = 2026-12-02T12:00:00Z under fake timers. In `test/unit/client-statement.test.ts`: `setup(replies)`, `shuffled()`, `failureOf()`, and `A` (acc-1, FROM 1793484000, TO 1794779999). In `test/unit/statement-range.test.ts`: `DEC_NOW` (2026-12-02T12:00:00Z).
</context>

<tasks>

<task type="tracer" tdd="true">
  <name>Task 1: F1 (T-04-02), calendar-validate ISO instants before Date.parse, proven end to end through get_statement</name>
  <files>src/domain/dates.ts, test/unit/dates.test.ts, test/unit/statement-range.test.ts, test/unit/get-statement.test.ts</files>
  <precondition>`npm ci` has completed at the checkout root (node_modules exists), and every command runs with `env -u MONOBANK_TOKEN`.</precondition>
  <behavior>
    - parseKyivInput('2026-02-30T00:00:00Z' | '2026-02-30T00:00:00+02:00' | '2026-04-31T10:00Z' | '2026-01-01T24:00:00Z' | '2027-02-29T12:00:00Z', 'from' and 'to') returns { ok: false }, and a `vi.spyOn(Date, 'parse')` spy records zero calls. At HEAD these return ok:true with rolled-over seconds 1772409600, 1772402400, 1777629600, 1767312000 and 1803902400.
    - parseKyivInput('2028-02-29T12:00:00Z', 'from') returns { ok: true, seconds: 1835438400, rule: 'exact' }; '2024-02-29T23:59:59+02:00' returns 1709243999; '2026-12-31T23:59:59Z' returns 1798761599. Date.parse is called exactly once for each.
    - planRange at DEC_NOW: from '2026-02-30T00:00:00Z' to '2026-03-15' gives bad-from; from '2026-02-20' to '2026-02-30T00:00:00+02:00' gives bad-to; from '2026-04-20' to '2026-04-31T10:00Z' gives bad-to; from '2026-01-01T24:00:00Z' to '2026-01-20' gives bad-from. At HEAD all four are ok plans that would send a request.
    - get_statement on a real MonobankClient with a fetch stub, for the same four pairs: isError true, the text contains 'The from value was not understood' or 'The to value was not understood' and 'Nothing was sent to Monobank.', and zero statement requests. After all four, the VALID call at the same instant succeeds with exactly one statement request (no slot spent).
  </behavior>
  <action>
RED first. Write the tests below and run them. They must fail at HEAD; record that in the SUMMARY.

1. In `test/unit/dates.test.ts`, add `vi` and `afterEach` to the vitest import. Add a describe named 'rejected ISO instants (T-04-02, F1)' with an `afterEach` that calls `vi.restoreAllMocks()`. Its `it.each` runs over the five impossible inputs listed in behavior. For each input, create `vi.spyOn(Date, 'parse')`, assert `parseKyivInput(input, 'from')` and `parseKyivInput(input, 'to')` both equal `{ ok: false }`, then assert the spy was not called. Add a second describe, 'valid ISO instants still parse (F1 regression)'. Its `it.each` covers the three valid rows from behavior with their literal integer seconds. Each row asserts `toEqual({ ok: true, seconds, rule: 'exact' })` for 'from' and `toHaveBeenCalledTimes(1)` on a fresh Date.parse spy. Do not edit the existing 'rejected input', 'worked tables' or 'source guard' blocks. The source guard forbids local getters such as getDate and the multi-argument local Date constructor, so the fix must use only the existing `validCalendar`.

2. In `test/unit/statement-range.test.ts`, add an `it.each<[string, string, RangeErrorKind]>` named 'rejects the impossible ISO instant in from %s to %s as %s (F1)'. It covers the four pairs from behavior and asserts `planRange({ from, to }, DEC_NOW)` equals `{ ok: false, kind }`.

3. In `test/unit/get-statement.test.ts`, add a describe named 'impossible ISO instants (T-04-02, F1)'. First, an `it.each` over the four `[from, to, expectedFragment]` triples. Each case uses `setup([statementReply()])` and calls the handler with `{ account: UAH_ACCOUNT, from, to }`. It asserts `isError` true, the text contains the fragment and 'Nothing was sent to Monobank.', and `stub.calls` has length 0. Second, one `it` that sends all four on ONE `setup([statementReply()])` harness, then the `VALID` call at the same fake instant. It asserts the VALID result has `isError` undefined and `statementCalls()` has length 1.

GREEN. In `src/domain/dates.ts`, `parseKyivInput`: replace the `INSTANT.test(t)` branch with `m = INSTANT.exec(t)` and an `if (m !== null)` branch, mirroring the LOCAL_DATETIME branch:
- Read y, mo, d, h and mi as `Number(m[1])` to `Number(m[5])`, and s as 0 when `m[6]` is undefined, else `Number(m[6])`.
- Return `{ ok: false }` when `validCalendar(y, mo, d, h, mi, s)` is false. This check must come BEFORE `Date.parse(t)`.
- Then keep the existing `Date.parse`, the NaN check and the `Math.floor(ms / 1000)` result unchanged.
Add a one-line comment: the date and time are validated on their own fields before `Date.parse`, because `Date.parse` rolls 02-30 and T24:00 into the next day (T-04-02, F1). The comment must not mention a local getter name, because the source guard greps for those. Do not change the INSTANT regex, the offset handling (`Date.parse` already returns NaN for offset hours above 23 or minutes above 59), the lazy formatter, or any other branch. `test/unit/dates-lazy.test.ts` must keep passing unchanged.

MUTATION CHECK (do not commit). Temporarily delete the new `validCalendar` guard line in the ISO branch. Run `env -u MONOBANK_TOKEN npx vitest run test/unit/dates.test.ts test/unit/statement-range.test.ts test/unit/get-statement.test.ts` and confirm that the five rejected-ISO cases, the four range cases and the get_statement F1 cases fail. Restore the line, confirm green, and note the result in the SUMMARY. Commit only the restored version.
  </action>
  <verify>
    <automated>env -u MONOBANK_TOKEN npx vitest run test/unit/dates.test.ts test/unit/dates-lazy.test.ts test/unit/statement-range.test.ts test/unit/get-statement.test.ts</automated>
    <fails_when>non-zero exit, or "No test files found", or the summary does not show 4 passed test files, or any rejected-ISO, Date.parse-spy, leap-day, bad-from or bad-to, zero-request or same-instant case is reported as failed</fails_when>
    <automated>grep -c "INSTANT.exec(t)" src/domain/dates.ts # [HEAD=0 EXPECT==1 @3c4ad5b]</automated>
    <fails_when>prints 0: the ISO branch still uses INSTANT.test and never captures the date and time fields for validation</fails_when>
  </verify>
  <done>The five impossible ISO inputs give `{ ok: false }` for both edges with zero `Date.parse` calls. The three valid ISO instants parse to 1835438400, 1709243999 and 1798761599. planRange returns bad-from or bad-to for the four pairs. get_statement refuses them with zero requests and still serves VALID at the same instant. `dates-lazy.test.ts` passes unchanged. The mutation check result is in the SUMMARY. At least 17 new tests: 5 + 3 in dates, 4 in range, 4 + 1 in get-statement.</done>
</task>

<task type="auto" tdd="true">
  <name>Task 2: F4 path before acquire, F3 formatter touch before getStatement, and the F2 S8 wording</name>
  <files>src/monobank/client.ts, src/tools/get-statement.ts, test/unit/client-statement.test.ts, test/unit/get-statement-no-tz.test.ts, .planning/phases/04-statements/04-LIVE-VERIFICATION.md</files>
  <behavior>
    - F4: client.getStatement with { account: 'bad id!', fromSeconds: FROM, toSeconds: TO }, { account: 'a/b', fromSeconds: FROM } (open-ended), { account: 'acc-1', fromSeconds: -1, toSeconds: TO } and { account: 'acc-1', fromSeconds: 1.5, toSeconds: TO } rejects with RangeError. A `vi.spyOn(RateLimiter.prototype, 'acquire')` spy is never called and `stub.calls` has length 0. Then `client.getStatement(A)` at the same instant resolves with stale false, `stub.calls` has length 1, and acquire was called once. At HEAD acquire runs first, so the spy fires and A is refused locally.
    - F3: with `Intl.DateTimeFormat` stubbed to throw, a fresh module graph, and the range given as Unix seconds ('1793484000' to '1794779999') or Z instants ('2026-10-31T22:00:00Z' to '2026-11-15T21:59:59Z'): isError true, the text equals INTERNAL_ERROR_TEXT, logError was called with 'tool get_statement failed: RangeError', and the spy source's getStatement was never called. With a real MonobankClient and a fetch stub, `stub.calls` has length 0. At HEAD getStatement is called, and the real client sends one request.
    - F3 control: with the real Intl, the same Unix-seconds call on a real client succeeds (isError undefined) with exactly one statement request, so the stubbed cases are not vacuous.
  </behavior>
  <action>
RED first. Write both test blocks and see them fail at HEAD.

1. In `test/unit/client-statement.test.ts`:
- Import `RateLimiter` from '../../src/monobank/rate-limiter.js' and `type StatementRequest` from '../../src/monobank/statement-schema.js'.
- Add a describe named 'path validation before the limiter (F4)' with an `afterEach` that calls `vi.restoreAllMocks()`.
- Add an `it.each<[string, StatementRequest]>` over the four invalid requests in behavior, named '%s rejects with RangeError before acquire and leaves the slot free'.
- Each case creates the acquire spy, runs `setup([shuffled()])`, and asserts `await expect(client.getStatement(request)).rejects.toBeInstanceOf(RangeError)`. Then it checks the spy was not called and `stub.calls` is empty. Then it asserts `client.getStatement(A)` resolves with `{ stale: false }`, `stub.calls` has length 1, and the spy was called once.

2. Create `test/unit/get-statement-no-tz.test.ts` with a header comment citing 04-SECURITY F3.
- Use no fake timers. Inject the clock as `now: () => T0`, with T0 = `Date.UTC(2026, 11, 2, 12, 0, 0)`, into both the tool deps and `MonobankClient`. Use a made-up `canary-` token from `randomUUID()`, base URL 'http://monobank.test', a no-op logger, and `createFetchStub([jsonResponse(JSON.parse(readFixture('normal.json', 'statement')))])`.
- Capture `const REAL_INTL = Intl` at module top. Write an async helper `loadTool()` that calls `vi.resetModules()` and then dynamically imports `getStatement` from '../../src/tools/get-statement.js' and `toToolHandler` from '../../src/tools/define-tool.js'. A fresh module graph means a fresh, unbuilt lazy formatter.
- In `afterEach`, restore Intl with `vi.stubGlobal('Intl', REAL_INTL)` and call `vi.resetModules()`. Do NOT call `vi.unstubAllGlobals()`, because it would also remove the TEST-01 no-network fetch stub.
- Cases:
  - Control (real Intl, real client, Unix seconds): passes.
  - `it.each` over the two range forms, using a spy `StatementSource`: `getStatement` is a `vi.fn` that rejects, `cachedAccountIds` returns undefined, `accountCurrency` returns undefined. Stub Intl with `vi.stubGlobal('Intl', { ...Intl, DateTimeFormat: vi.fn(...) })`, where the function throws `new RangeError('Invalid time zone specified')`, exactly as in `test/unit/dates-lazy.test.ts`. Stub before `loadTool()`. Assert everything listed in behavior.
  - Real-client variant (stubbed Intl, Unix seconds): asserts `stub.calls` has length 0.
- Import `INTERNAL_ERROR_TEXT` from '../../src/errors.js' and compare with `toBe`.

GREEN, F4, in `src/monobank/client.ts` `#loadStatement`:
- Move the computation of `openEnded`, `to` and the path, `const path = statementPath(request.account, request.fromSeconds, to)`, to just BEFORE `this.#limiter.acquire(ENDPOINTS.statement.bucket, intervalMs)`. Keep them after the auth-rejected and IP-block checks. Pass `path` into the `getJson` endpoint spread.
- Keep the acquire call text exactly `this.#limiter.acquire(ENDPOINTS.statement.bucket, intervalMs)` and the path call exactly `statementPath(request.account, request.fromSeconds, to)`. The ordering gate below matches both strings.
- Reword the D-10 comment. The slot is still taken synchronously before the request is sent. The path is built and validated first, because it is pure and can throw, so an invalid path never spends the slot (F4).
- `src/monobank/endpoints.ts` is unchanged.

GREEN, F3, in `src/tools/get-statement.ts` `run()`:
- Immediately after the step-5 unknown-account check and before the step-6 `deps.statements.getStatement` call, add the bare statement `formatKyivDate(nowMs);`.
- Add a step comment: 04-SECURITY F3. Build the lazy Kyiv formatter here, so a runtime without time-zone data fails before anything is sent and the internal-error text stays true. A date-only or local-time range has already built it.
- Keep the T-04-23 order otherwise unchanged. Do not change any error text in `src/errors.ts`.

F2, in `.planning/phases/04-statements/04-LIVE-VERIFICATION.md`, rewrite only row S8 (keep the ID, the blank Result and Date cells, and the table shape; `.planning` is prettier-ignored).
- Question: is the 60 s window shared with client info? Observe only: does a `get_statement` made right after `get_client_info` ever come back with HTTP 429 from Monobank? (A8, U5).
- How to check: call `get_client_info`, then `get_statement` once, immediately. This server keeps separate limiter buckets for client info and statements (D-08), so that `get_statement` does send one statement request to Monobank, and a normal statement is the expected answer. If another `get_statement` was made in the previous 60 seconds, wait 60 seconds first, or this server's own statement limiter answers instead. Note only whether the text ever says "HTTP 429", which would suggest Monobank's window is shared. Never repeat the pair to test this.
- Keep the phrase "separate limiter buckets" verbatim. Drop the old claim that the local limiter normally refuses this call.

MUTATION CHECKS (do not commit):
(a) Move the acquire line back above the path line. Run `env -u MONOBANK_TOKEN npx vitest run test/unit/client-statement.test.ts` and confirm the four F4 cases fail. Restore.
(b) Delete the `formatKyivDate(nowMs);` touch line. Run `env -u MONOBANK_TOKEN npx vitest run test/unit/get-statement-no-tz.test.ts` and confirm the stubbed cases fail while the control passes. Restore.
Record both results in the SUMMARY. Commit only the restored code.
  </action>
  <verify>
    <automated>env -u MONOBANK_TOKEN npx vitest run test/unit/client-statement.test.ts test/unit/get-statement-no-tz.test.ts test/unit/get-statement.test.ts test/unit/dates-lazy.test.ts</automated>
    <fails_when>non-zero exit, or "No test files found", or the summary does not show 4 passed test files, or any F4 acquire-spy or same-instant case, any F3 no-time-zone case or the real-Intl control is reported as failed</fails_when>
    <automated>node -e "const s=require('fs').readFileSync('src/monobank/client.ts','utf8');const a=s.indexOf('this.#limiter.acquire(ENDPOINTS.statement.bucket');const p=s.indexOf('statementPath(request.account');console.log(p>-1&&a>-1&&p<a?1:0)" # [HEAD=0 EXPECT==1 @3c4ad5b]</automated>
    <fails_when>prints 0: statementPath is still after the statement acquire, or one of the two call strings was renamed so the order cannot be proven</fails_when>
    <automated>grep -v '^\s*//' src/tools/get-statement.ts | grep -c "formatKyivDate(nowMs)" # [HEAD=1 EXPECT==2 @3c4ad5b]</automated>
    <fails_when>prints 1: only the error-path call exists and the formatter is not touched before getStatement</fails_when>
    <automated>grep -c "separate limiter buckets" .planning/phases/04-statements/04-LIVE-VERIFICATION.md # [HEAD=0 EXPECT>=1 @3c4ad5b]</automated>
    <fails_when>prints 0: row S8 was not rewritten</fails_when>
    <automated>grep -c "will normally answer" .planning/phases/04-statements/04-LIVE-VERIFICATION.md # [HEAD=1 EXPECT==0 @3c4ad5b]</automated>
    <fails_when>prints 1 or more: the old S8 claim that the local limiter refuses the call is still present (grep exiting 1 on a zero count is the expected pass)</fails_when>
  </verify>
  <done>An invalid path rejects with RangeError before `acquire`, with zero fetches, and a valid request at the same instant is served. On a no-time-zone runtime get_statement fails before `getStatement`, so "Nothing was sent" is true, and the real-Intl control passes. Row S8 states that the call sends one statement request. Both mutation checks are recorded. At least 8 new tests: 4 for F4 and 4 in the new file.</done>
</task>

<task type="auto" tdd="true">
  <name>Task 3: F6 PATH-only env for runNodeScript, audit artifacts, and the full gate</name>
  <files>test/helpers/spawn.ts, test/fixtures/print-env-keys.mjs, test/unit/spawn-guard.test.ts, .planning/phases/04-statements/04-SECURITY.md, .planning/phases/04-statements/04-VALIDATION.md</files>
  <behavior>
    - With `vi.stubEnv('SPAWN_ENV_LEAK_SENTINEL', 'sentinel-0001')` in the parent, runNodeScript(print-env-keys fixture) exits 0, and the printed JSON array of names contains 'PATH' but neither 'SPAWN_ENV_LEAK_SENTINEL' nor 'MONOBANK_TOKEN'. At HEAD the child inherits the parent env and the sentinel name appears.
    - The existing not-json negative control in test/e2e/stdio.test.ts still passes.
  </behavior>
  <action>
RED first. Create `test/fixtures/print-env-keys.mjs`.
- Add a header comment: F6 fixture. It prints only the sorted NAMES of its environment variables, never a value.
- Body: one `process.stdout.write` of the JSON of the sorted `Object.keys(process.env)` plus a newline.

In `test/unit/spawn-guard.test.ts`:
- Add `vi` and `afterEach` to the vitest import, and add `runNodeScript` to the spawn import.
- Inside describe 'the spawn helpers', add an `it` named 'runNodeScript gives the child only PATH, so no parent variable reaches it (F6)'. It stubs the sentinel with `vi.stubEnv`, runs the fixture (resolved with `fileURLToPath(new URL('../fixtures/print-env-keys.mjs', import.meta.url))`) and parses the trimmed stdout as `string[]`. It asserts what behavior lists. An `afterEach` in that describe calls `vi.unstubAllEnvs()`.
- The sentinel is a made-up name and value, never a token. Confirm the test fails at HEAD.

GREEN, in `test/helpers/spawn.ts` `runNodeScript`:
- Pass `env: { PATH: process.env.PATH ?? '' }` in the spawn options, next to the existing stdio option.
- Add a comment: F6, a PATH-only env like runRawSession, so no parent secret reaches the child by default.
- Keep its signature and its single caller in `test/e2e/stdio.test.ts` unchanged.
MUTATION CHECK: remove the env option, see the F6 test fail, restore, and record the result in the SUMMARY.

Audit artifacts. `.planning` is prettier-ignored, so table alignment is free.

In `.planning/phases/04-statements/04-SECURITY.md`:
(1) Row T-04-02: Mitigation now reads that every input form, including ISO instants with Z or an offset, is calendar- and hour-validated before `Date.parse` (F1, quick task 261203-ahv, tests in `test/unit/dates.test.ts`, `test/unit/statement-range.test.ts`, `test/unit/get-statement.test.ts`). Status becomes `closed`.
(2) Row T-04-11: replace the sentence about sharing the T-04-02 gap with one saying that gap is closed (F1).
(3) Row T-04-16: add that the pure path validation runs before `acquire` (F4).
(4) Row T-04-23: add that `run()` builds the Kyiv formatter before the first slot-spending call (F3).
(5) After the existing audit line under the title, add one line: follow-ups F1 to F4 and F6 were fixed by quick task 261203-ahv on 2026-12-03. Phase 4 verification is re-run by the orchestrator.
(6) Follow-ups table: rename the column header from "Where to handle" to "Resolution". Every F1 to F6 row's third cell must begin with "Resolved":
   - F1 to F4 and F6: resolved by quick task 261203-ahv, naming the test file that proves each. F1: the three files above. F2: the S8 row. F3: `test/unit/get-statement-no-tz.test.ts`. F4: `test/unit/client-statement.test.ts`. F6: `test/unit/spawn-guard.test.ts`.
   - F5: resolved by the Nyquist audit (`test/unit/dates-lazy.test.ts`).
   Rename the section heading to "Follow-ups (all resolved)".
(7) Audit trail: keep the existing 2026-12-03 row as history. Append a row with date 2026-12-03, threats total 30, closed 30, open 0, run by "quick task 261203-ahv (orchestrated by Claude)". It must render as the cell sequence `| 30 | 30 | 0 |`.
(8) Sign-off: change the threats_open bullet note to say all 30 threats are closed. Update the Approval line to say T-04-02 was closed by quick task 261203-ahv and no follow-ups remain. Keep the AR-1 to AR-6 wording and frontmatter `threats_open: 0` and `status: verified` unchanged.

In `.planning/phases/04-statements/04-VALIDATION.md`, replace the second bullet under "Nyquist audit additions (2026-12-03)" with one bullet: implementation follow-ups from `04-SECURITY.md`, resolved by quick task 261203-ahv (2026-12-03). For each item, say what changed and name the proving test file, as in (6):
- F1: ISO instants calendar-validated before `Date.parse`. The four inputs plus `2027-02-29T12:00:00Z` are rejected.
- F2: row S8 reworded.
- F3: the formatter is built in `run()` before `getStatement`.
- F4: `statementPath` runs before `acquire`.
- F6: `runNodeScript` passes only PATH.
The first bullet (F5) stays. Do not edit `04-VERIFICATION.md`, `.claude/CLAUDE.md`, `.planning/config.json`, `.planning/state.json` or `test/unit/text.test.ts`. Do not run `claude mcp add`.

FULL GATE, last: run the final automated gate below. It covers typecheck, lint, format:check, build, the full test suite and smoke, all with MONOBANK_TOKEN unset. If `npm run smoke` cannot download the inspector because there is no network, record that in the SUMMARY as an environment limitation with the exact error. Do not skip it silently.
  </action>
  <verify>
    <automated>env -u MONOBANK_TOKEN npx vitest run test/unit/spawn-guard.test.ts test/e2e/stdio.test.ts</automated>
    <fails_when>non-zero exit, or "No test files found", or the summary does not show 2 passed test files, or the F6 env-leak case or the not-json negative control is reported as failed</fails_when>
    <automated>grep -c '| closed |' .planning/phases/04-statements/04-SECURITY.md # [HEAD=29 EXPECT==30 @3c4ad5b]</automated>
    <fails_when>prints 29 or less: T-04-02 is not marked closed (or another row lost its closed status)</fails_when>
    <automated>grep -c '| 30 | 30 | 0 |' .planning/phases/04-statements/04-SECURITY.md # [HEAD=0 EXPECT==1 @3c4ad5b]</automated>
    <fails_when>prints 0: the audit-trail row with 30 threats, 30 closed, 0 open is missing</fails_when>
    <automated>grep -cE '^\| F[1-6] \|.*\| Resolved' .planning/phases/04-statements/04-SECURITY.md # [HEAD=0 EXPECT==6 @3c4ad5b]</automated>
    <fails_when>prints anything other than 6: some follow-up row's resolution cell does not begin with "Resolved"</fails_when>
    <automated>grep -c '261203-ahv' .planning/phases/04-statements/04-VALIDATION.md # [HEAD=0 EXPECT>=1 @3c4ad5b]</automated>
    <fails_when>prints 0: the validation audit note was not updated</fails_when>
    <automated>grep -c 'not fixed here' .planning/phases/04-statements/04-VALIDATION.md # [HEAD=1 EXPECT==0 @3c4ad5b]</automated>
    <fails_when>prints 1 or more: the old open-follow-ups wording is still present (grep exiting 1 on a zero count is the expected pass)</fails_when>
    <automated>env -u MONOBANK_TOKEN npm run typecheck && env -u MONOBANK_TOKEN npm run lint && env -u MONOBANK_TOKEN npm run format:check && env -u MONOBANK_TOKEN npm run build && env -u MONOBANK_TOKEN npm test && env -u MONOBANK_TOKEN npm run smoke</automated>
    <fails_when>any step exits non-zero, or the vitest summary shows a failed test or fewer than 914 passed tests (894 baseline plus at least 20 new), or smoke prints null or false instead of the get_client_info index</fails_when>
  </verify>
  <done>runNodeScript passes only PATH (the F6 test fails without it, and the mutation result is recorded). 04-SECURITY.md shows T-04-02 closed, 30 closed rows, an appended `| 30 | 30 | 0 |` audit row, and six "Resolved" follow-ups. 04-VALIDATION.md lists F1 to F4 and F6 as resolved by 261203-ahv. typecheck, lint, format:check, build, the full suite (at least 914 passed, 0 failed) and smoke all pass with MONOBANK_TOKEN unset. `git diff --exit-code package.json package-lock.json` is clean.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| Model to tool input | `from` and `to` strings supplied by the model reach `parseKyivInput` and `planRange` (source threat T-04-02) |
| In-process caller to MonobankClient | `StatementRequest` from any caller, not only the tool's own checks (F4) |
| Server to Monobank | One token-bearing statement request per cache miss, rate-limited to 1 per 60 s (T-04-16) |
| Server to model (error text) | The static error text claims what was or was not sent (F3) |
| Test harness to child process | The environment handed to spawned node children (F6, T-04-27) |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|-----------|----------|-----------|----------|-------------|-----------------|
| T-ahv-01 | Tampering | `parseKyivInput` ISO-instant branch (T-04-02, F1) | medium | mitigate | Task 1: capture the INSTANT groups and run `validCalendar(y, mo, d, h, mi, s)` before `Date.parse`. Tests prove 5 impossible inputs are rejected with zero `Date.parse` calls and zero requests, and that the slot is unspent. |
| T-ahv-02 | Denial of Service | `MonobankClient#loadStatement` (F4, T-04-16) | medium | mitigate | Task 2: `statementPath` builds and validates before `this.#limiter.acquire`. An acquire spy and a same-instant valid request prove no slot is spent on an invalid path. |
| T-ahv-03 | Repudiation | `get_statement` `run()` on a runtime without time-zone data (F3) | low | mitigate | Task 2: `formatKyivDate(nowMs)` runs before `getStatement`, so the RangeError (mapped to INTERNAL_ERROR_TEXT, "Nothing was sent") happens before any request. A test with a stubbed Intl proves getStatement is never reached. |
| T-ahv-04 | Information disclosure | `runNodeScript` child env (F6) | low | mitigate | Task 3: PATH-only env. A sentinel-variable test proves no parent variable reaches the child. The fixture prints variable names only, never values. |
| T-ahv-05 | Information disclosure | New tests and fixture | high | mitigate | Only made-up `canary-` tokens and a made-up sentinel. Every command runs with `env -u MONOBANK_TOKEN`. Clients use `createFetchStub` with base URL http://monobank.test. The TEST-01 no-network fetch stub is kept (the new file restores only Intl, never `vi.unstubAllGlobals`). The only new spawn is `runNodeScript` on a fixture with no token. |
| T-ahv-06 | Repudiation | 04-SECURITY.md and 04-VALIDATION.md closure claims | medium | mitigate | Each resolved follow-up names the test file that proves it. Every new test was seen failing at HEAD and in a mutation check. 04-VERIFICATION.md is untouched so the orchestrator's re-run of Phase 4 verification is independent. |
| T-ahv-07 | Repudiation | INTERNAL_ERROR_TEXT after a fetched page | low | accept | Any other unexpected exception in the renderer, after a successful fetch, would still show the generic "Nothing was sent" text. No such path is known once the formatter is built before the request. Rewording the generic text is out of scope (the task prefers keeping it true). |
| T-ahv-SC | Tampering | npm installs | high | mitigate | No package is added, removed or bumped. `npm ci` installs only from the existing lockfile. Task 3 done requires `git diff --exit-code package.json package-lock.json` to be clean. |
</threat_model>

<verification>
Run at the checkout root after `npm ci`, every command with MONOBANK_TOKEN unset:
- `env -u MONOBANK_TOKEN npm run typecheck && env -u MONOBANK_TOKEN npm run lint && env -u MONOBANK_TOKEN npm run format:check && env -u MONOBANK_TOKEN npm run build && env -u MONOBANK_TOKEN npm test && env -u MONOBANK_TOKEN npm run smoke`. All exit 0. The vitest summary shows 0 failed and at least 914 passed (894 baseline plus 20 as a floor; the per-task counts 17 + 8 + 1 give 26 new, so 920 is expected).
- The ordering gate in Task 2 prints 1. The `formatKyivDate(nowMs)` count is 2. The `INSTANT.exec(t)` count is 1.
- The SUMMARY records the RED-at-HEAD runs and the four mutation checks (F1 guard removed, F4 acquire moved back, F3 touch removed, F6 env removed), each seen failing and then restored.
- `git diff --exit-code package.json package-lock.json` exits 0. `git status` shows no change to `.claude/CLAUDE.md`, `.planning/config.json`, `.planning/state.json`, `test/unit/text.test.ts` or `.planning/phases/04-statements/04-VERIFICATION.md` from this task.
</verification>

<success_criteria>
- The four ISO inputs named in the task (plus 2027-02-29T12:00:00Z) are rejected in `src/domain/dates.ts` before `Date.parse`, before any limiter acquire or network call, with automated tests at the domain, range and tool levels.
- Path validation runs strictly before `acquire` in the statement loader, proven by an acquire spy and a same-instant request.
- On a missing-time-zone runtime, get_statement fails before anything is sent, so "Nothing was sent to Monobank." is true. The fix touches the formatter; the error text is unchanged.
- `runNodeScript` passes a PATH-only env and no longer passes the raw inherited environment.
- Row S8 is corrected. 04-SECURITY.md shows T-04-02 closed, 30/30 closed and F1 to F6 resolved. 04-VALIDATION.md shows F1 to F4 and F6 resolved.
- With MONOBANK_TOKEN unset, typecheck, lint, format:check, build, smoke and the full test suite pass.
</success_criteria>

<output>
Create `.planning/quick/261203-ahv-fix-phase-4-security-audit-findings-f1-f/261203-ahv-SUMMARY.md` with `status: complete` in its frontmatter. Record:
- the F3 choice (formatter touch, text unchanged);
- the RED-at-HEAD results and the four mutation-check results;
- the final test count and the smoke result.
Do not commit SUMMARY.md, STATE.md or PLAN.md; the quick orchestrator commits docs artifacts.
</output>
