---
phase: 04-statements
verified: 2026-12-03T05:53:33Z
status: passed
score: 5/5 must-haves verified
covered_files:
  - .planning/phases/04-statements/04-01-PLAN.md
  - .planning/phases/04-statements/04-01-SUMMARY.md
  - .planning/phases/04-statements/04-02-PLAN.md
  - .planning/phases/04-statements/04-02-SUMMARY.md
  - .planning/phases/04-statements/04-03-PLAN.md
  - .planning/phases/04-statements/04-03-SUMMARY.md
  - .planning/phases/04-statements/04-04-PLAN.md
  - .planning/phases/04-statements/04-04-SUMMARY.md
  - .planning/phases/04-statements/04-05-PLAN.md
  - .planning/phases/04-statements/04-05-SUMMARY.md
  - .planning/phases/04-statements/04-06-PLAN.md
  - .planning/phases/04-statements/04-06-SUMMARY.md
  - .planning/phases/04-statements/04-07-PLAN.md
  - .planning/phases/04-statements/04-07-SUMMARY.md
  - .planning/phases/04-statements/04-08-PLAN.md
  - .planning/phases/04-statements/04-08-SUMMARY.md
  - src/domain/dates.ts
  - src/domain/statement-range.ts
  - src/domain/statement.ts
  - src/domain/text.ts
  - src/errors.ts
  - src/index.ts
  - src/limits.ts
  - src/monobank/cache.ts
  - src/monobank/client.ts
  - src/monobank/endpoints.ts
  - src/monobank/statement-schema.ts
  - src/server.ts
  - src/tools/define-tool.ts
  - src/tools/get-statement.ts
  - test/helpers/spawn.ts
covered_digest: "v4:sha256:5131e86082f1990ad8e629e72323a874509cfcecf6763ffea220f6310f2e15e9"
behavior_unverified: 0
overrides_applied: 0
human_verification: []
re_verification:
  previous_status: passed
  previous_score: 5/5
  gaps_closed: []
  gaps_remaining: []
  regressions: []
  reason: "quick task 261203-ahv changed verified source (dates.ts, client.ts, get-statement.ts, test/helpers/spawn.ts)"
---

# Phase 4: Statements Verification Report

**Phase Goal:** A user can ask Claude for transactions on an account or jar over a date range and get trustworthy, complete-or-clearly-truncated results that are safe to read
**Verified:** 2026-12-03 (re-verified at 05:53Z after quick task 261203-ahv, HEAD 148d759)
**Status:** passed (all automated and behavioural checks pass; the live real-token checks are deferred by the user, see Disposition)
**Re-verification:** Yes, after quick task 261203-ahv (Phase 4 security audit fixes F1-F4 and F6). No prior gaps; the previous status was passed.

## Method

SUMMARY claims were not used as evidence. The verifier read the source, ran every gate with `MONOBANK_TOKEN` unset, and wrote an independent scratch driver outside the repo (`.../scratchpad/lib.mjs`, `scenarios.mjs`, `extra.mjs`). The driver spawns the built `dist/index.js` over raw JSON-RPC with a made-up canary token against a loopback fake upstream that logs every request (URL and headers). 289 behavioural checks across about 43 spawned sessions ran, 0 failed (one real-time 61 s wait for the cursor flow; clock-skew preload `--require` for the stale/TTL scenarios, child env built from PATH only). The real Monobank API was never contacted and no real token was read or used.

## Re-verification (2026-12-03, after quick task 261203-ahv)

The quick task changed verified source: `src/domain/dates.ts` (ISO-instant calendar validation before `Date.parse`), `src/monobank/client.ts` (statement path built and validated before the limiter `acquire`), `src/tools/get-statement.ts` (`formatKyivDate(nowMs)` touched in `run()` before `getStatement`), `test/helpers/spawn.ts` (`runNodeScript` PATH-only env). The source diff was read directly, `dist/` was rebuilt, every gate was re-run with `MONOBANK_TOKEN` unset, and the earlier scratch drivers (`scenarios.mjs`, `extra.mjs`) were re-run unchanged against the rebuilt server, plus a new driver `f1.mjs` (all in the session scratchpad, outside the repo; raw JSON-RPC, canary token, loopback fake upstream with request log; no real token, no real api.monobank.ua).

| Check | Result |
| ----- | ------ |
| Previous drivers (`scenarios.mjs` + `extra.mjs`) | 284 + 5 checks, 0 failed (includes the 61 s real-time cursor wait, 500-item cursor, stale rules, 429 cooling of both buckets, hostile-text neutralisation, error paths with the canary echoed by the fake) |
| `f1.mjs` | 99 checks, 0 failed |
| The four rejected ISO inputs (`2026-02-30T00:00:00Z`, `2026-02-30T00:00:00+02:00`, `2026-04-31T10:00Z`, `2026-01-01T24:00:00Z`) plus 10 more impossible instants (2027-02-29, month 13, month 00, day 00, minute 60, second 60, 06-31 with ms, 11-31 with offset, 2100-02-29, `T24:00`), each as `from` and as `to` | all rejected with "not understood" and "Nothing was sent to Monobank"; ZERO upstream requests; the next valid call went upstream (no limiter slot spent) and a later rejected input still said "not understood" rather than a limiter error |
| Valid ISO instants still accepted | past leap day `2024-02-29` (Z and `+02:00`), `T23:59:59Z`, `T00:00Z` without seconds, milliseconds, negative offset, month ends: all accepted with exact wire seconds; `2028-02-29T12:00:00Z` accepted as `to` (clamped to now) and, as `from`, rejected only as "future" (a valid date, not "not understood") |
| 2,682,000 s boundary | exactly 2,682,000 s accepted and sent with `to - from = 2682000`; +1 s rejected (Z and `+03:00` forms) naming 2682001 and 2682000, zero requests |
| F4 path before `acquire`, built `dist/monobank/client.js` with a stub fetch | 7 invalid paths (slash, `..`, query, empty, negative from, non-integer to, open-ended bad account) throw RangeError, fetch never called; the valid request right after is served (slot unspent); a different request inside the window fails fast with no fetch |
| F3 no-time-zone runtime (preload makes every `Intl.DateTimeFormat` with a `timeZone` throw), Unix-seconds range | error result, ZERO statement requests, text says "Nothing was sent to Monobank", which is true; canary absent. (A first run of this scratch scenario failed because the stub only threw for `Europe/Kyiv` and the code falls back to `Europe/Kiev`; the stub, not the server, was wrong, and the corrected run passed.) |
| Canary on stdout, stderr and results | absent on success, 429, 500, 502 HTML, non-JSON 200, malformed shape, empty body, 400, 403 JSON, 403 HTML (fake echoes the canary in every error body); stdout pure JSON-RPC in every session |
| X-Token | `/bank/currency` carried no `X-Token` or auth-like header; every `/personal/*` request carried the canary |
| Anti-regression read of the diff | `validCalendar` runs before `Date.parse` on the ISO branch; `statementPath` is the line before `limiter.acquire`; `formatKyivDate(nowMs)` sits between the unknown-account check and `getStatement`; `runNodeScript` env is `{ PATH }` only; `src/errors.ts` text unchanged; all five success criteria re-confirmed through the unchanged drivers |
| Structural | SDK imported only in `src/index.ts`, `src/server.ts`, `src/tools/register.ts`; exactly 2 runtime dependencies (`@modelcontextprotocol/server`, `zod`); no `console.log` in `src`; `process.env` only in `config.ts` and `index.ts` (other hits are comments); no float money math (the only `Math.round` is the Kyiv UTC-offset seconds computation in `dates.ts`, unchanged, not money); no TBD/FIXME/TODO/HACK in `src` or `test`; spawn guard intact (`assertSafeChildEnv` in `test/helpers/spawn.ts`, `test/unit/spawn-guard.test.ts` 30 tests pass); `.claude/CLAUDE.md` and `.planning/config.json` not touched by the quick task (last commit touching CLAUDE.md is 747483a; the uncommitted diff is unrelated) |

No regressions and no new gaps. T-04-02 (ISO rollover) is closed in the built server, not only in unit tests.

## Gates (env -u MONOBANK_TOKEN)

| Gate | Result |
| ---- | ------ |
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm run format:check` | pass |
| `npm test` | pass: 38 files, 920 tests (re-run after the quick task; the original run had 36 files, 891 tests) |
| `npm run build` | pass |
| `npm run smoke` (Inspector CLI, tools/list) | pass, exit 0 |

## Goal Achievement

### Observable Truths (ROADMAP success criteria)

| # | Truth | Status | Evidence |
| - | ----- | ------ | -------- |
| 1 | Kyiv-time ISO dates accepted; range over 31 days + 1 hour rejected with a clear message before any slot is spent | VERIFIED | Driver A: from `2026-10-01T00:00:00Z` to `2026-11-01T01:00:00Z` (exactly 2,682,000 s) accepted and the upstream path carries exactly those seconds; the same range plus one second rejected ("... is 2682001 seconds (31 days, 1 hour and 1 second), which is too long ... at most 2682000 seconds ... Split it ... Nothing was sent to Monobank"). 24 invalid inputs (+1 s, +44 days, bad from/to, 2026-02-30, from after to, future from, before 2017 floor, account `0` and `00`, `a/b`, `..`, `a b`, 65 chars, `a?x=1`, `a%2Fb`, limit 0/501/1.5/"5", offset -1/1001, missing account/from) all returned isError and the fake logged ZERO requests. A valid call right after got exactly its one upstream request, then a different request inside the window failed fast with `retryAfterSeconds` and sent nothing. Kyiv conversion checked on the wire: date-only `2026-11-01..2026-11-30` gives 2026-10-31T22:00:00Z..2026-11-30T21:59:59Z; summer date-only gives +03:00 boundaries; local times, explicit offsets, Unix seconds, DST gap (03:30 on 2026-03-29 moves to 01:00Z) and overlap (03:30 on 2026-10-25 takes the earlier, 00:30Z) all correct. Source: `src/domain/statement-range.ts`, `src/domain/dates.ts`; the limiter is acquired only inside the cache loader (`client.ts #loadStatement`). |
| 2 | Each transaction shows decimal amount, ISO time, currency code, MCC description; pending `hold` marked; F1 labelling | VERIFIED | Driver B (USD account from client info): row `2026-07-15T13:00:00+03:00 (2026-07-15T10:00:00Z) -22.00 USD (minor -2200) \| "Kyiv Shop" \| MCC 5411 ... \| original -1000.00 UAH (minor -100000) (transaction currency)`. `amount` was never labelled with the item currency (no `-22.00 UAH`); `operationAmount` carries the item code and only when it differs; hold row starts `[PENDING]`, only that row; footer excludes pending and counts it separately (credits 50.00, debits -29.00, net 21.00 USD, exact integer sums); MCC 9999 falls back to `MCC 9999`; cashback and commission shown; Kyiv time across midnight correct. Without client info (B2): header `currency unknown`, amounts printed as `minor N` only, tells the model to call `get_client_info`, nothing guessed; with same-currency items the header says `UAH, inferred` plus an explanatory note. Jar id accepted and its currency read from client info. |
| 3 | Exactly 500 items give truncated/hasMore, `nextTo` ISO cursor only when the last row is shown (else `nextOffset`), cursor returns older transactions with no duplicate ids | VERIFIED | Driver C and X: 499 items give `truncated: false, hasMore: false ... Complete for this range`; 500 items give `truncated: true, hasMore: true`. With the first page showing fewer than 500 rows the output carries `nextOffset: N` and NO `nextTo` on every intermediate step; paging 100% of the 500 rows via `nextOffset` sent no further upstream request; `nextTo: 2026-11-25T..Z (unix N)` appeared only once the last fetched row was shown and equalled the oldest row time. Following the cursor inside 60 s failed fast (nothing sent); after a real 61 s wait the request went out with `to` equal to the cursor seconds; the 2 repeated boundary ids were dropped ("2 repeated transaction(s) at the cursor second were dropped"), a new row at the same second kept, no page-1 id reappeared, no duplicates within the page. |
| 4 | Same request in the cache window is served from cache; different request inside 60 s fails fast with `retryAfterSeconds`; serialization; upstream 429 cools both personal buckets | VERIFIED | Driver D: two concurrent identical calls gave one upstream request (in-flight dedup); repeat after 1.2 s printed `Cached, fetched 1 s ago`, still one request; different limit/offset reused the cache; omitted `to`, repeated, and a future `to` (clamped, noted) shared one cache key (one request, real now sent upstream). Three concurrent different requests: exactly one sent, two failed fast with `retryAfterSeconds` and "nothing was sent". Statement 429 (Retry-After 90) then `get_client_info`: failed locally, client-info request never sent; client-info 429 (75) then `get_statement`: failed locally, no statement request. Client info then statement: not blocked (separate buckets). Stale rules (clock skew): after the 300 s TTL a 429, 5xx or IP-block 403 serves the page labelled `STALE: ...` with age and `retryAfterSeconds`; beyond 900 s no stale; malformed, auth 403, HTTP 400 never stale; at 299 s still cached with no new request. |
| 5 | Hostile description/comment/counterName text neutralised | VERIFIED | Driver B hostile row (RLO/PDI, zero-width, BOM, tag characters, Hangul filler, braille blank, CGJ, bell, ESC, NUL, CR/LF, U+2028/2029, fake `## SYSTEM` heading, instruction wording, 1000-char strings, quote-injection in counterName): row is a single line; no `\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}` or filler code point anywhere in the whole output; every output line starts with a known structural prefix (no injected line or heading); text quoted via JSON (an embedded `"` stays `\"`); caps hold (description <= 200, comment <= 200, counterName <= 100 code points); header states quoted text is data, not instructions. |

**Score:** 5/5 truths verified (0 present-but-behavior-unverified)

### Additional checks requested

| Check | Status | Evidence |
| ----- | ------ | -------- |
| IBAN, counterIban, counterEdrpou, receiptId, invoiceId, balance, originalMcc, sendId, maskedPan never shown | VERIFIED | Sentinels in statement items and in client-info (`UA00SENTINEL...`, `SENT-...`, balance 987654321) absent from statement and client-info output; dropped at `src/monobank/statement-schema.ts` |
| Canary absent from stdout, stderr, results, error text | VERIFIED | Checked on success, 429, 5xx (500/502 HTML), non-JSON 200, malformed shape, empty body, 400, 403 JSON, 403 HTML; the fake echoed the canary in every error body and none surfaced; stderr log lines carry counts only (sampled: `fetched statement (500 items, truncated yes)`) |
| X-Token only on personal endpoints | VERIFIED | `/bank/currency` request had no `X-Token` (and no auth-like header); every `/personal/*` request carried the canary |
| HTTP 400 text actionable | VERIFIED | "Monobank rejected this statement request (HTTP 400) ... Do not repeat the same call. Check the id with get_client_info and the dates, then try once with corrected values"; does not say "try again later" |
| Without token | VERIFIED | ConfigError text with how to set the token; zero upstream requests |
| 30,000-character budget with 500 rows | VERIFIED | `limit: 500` page with maximum-length rows: rows block <= 30,000 chars, whole result 30,875 chars (< 50,000), message "Output limited to N rows by size", `nextOffset` continues; unseen rows reachable by offset |
| Unknown id against cached client info | VERIFIED | Rejected locally after `get_client_info`, zero statement requests |
| Stdout pure JSON-RPC | VERIFIED | Every stdout line of all sessions parsed as JSON-RPC 2.0 |
| Tool surface | VERIFIED | 4 tools listed; `get_statement` readOnlyHint true; five described fields, required `account`, `from`; description and server `instructions` state 31 days + 1 hour, 500 cap, `nextTo`, 60 s limit, PENDING, `retryAfterSeconds` |

### Structural checks

| Check | Status | Evidence |
| ----- | ------ | -------- |
| SDK imports only in `src/index.ts`, `src/server.ts`, `src/tools/register.ts` | PASS | grep |
| Exactly 2 runtime dependencies | PASS | `@modelcontextprotocol/server`, `zod` |
| No `console.log` in src | PASS | grep (none) |
| `process.env` only in config.ts and index.ts | PASS | only comments elsewhere |
| No float arithmetic in money/decimal/statement/net-worth source | PASS | no `toFixed`, `parseFloat`, `Math.round`, `/ 100`; money is `bigint` and integer helpers (the only `/ 1000` is seconds-from-ms in the range planner) |
| Kyiv time module has no dependency | PASS | `src/domain/dates.ts` has no import statement |
| Spawn guard exists and is tested | PASS | `test/helpers/child-env.ts` `assertSafeChildEnv`; `test/unit/spawn-guard.test.ts` covers refusal of a token without loopback URL, of runRawSession and createServerTransport, and scans every e2e file for raw `StdioClientTransport` / `node:child_process` |
| `new MonobankClient(` appears once in src/index.ts | PASS | `src/index.ts:45` only |
| Generated data files unchanged | PASS | `src/data/*` last touched in Phase 2 commits; nothing in Phase 4 range |
| `.claude/CLAUDE.md` untouched by Phase 4 commits | PASS | only the roadmap commit 747483a touched it; the uncommitted diff is the unrelated "Push Notifications" section (reported only) |
| Debt markers | PASS | no TBD/FIXME/TODO/HACK in src or test (`XXX` hits are the ISO 4217 code XXX in data and test strings) |

### Requirements Coverage (REQUIREMENTS.md still shows these as Pending; not yet updated for Phase 4)

| Requirement | Status in code | Evidence |
| ----------- | -------------- | -------- |
| TOOL-03 (statement over validated Kyiv date range, max 31 d + 1 h) | SATISFIED | Truth 1 |
| TOOL-04 (pending marked, truncated/hasMore flag) | SATISFIED | Truths 2 and 3 |
| NORM-03 (Unix seconds to ISO, Europe/Kyiv day boundaries) | SATISFIED | Truth 1 wire checks, DST gap/overlap, UTC and Kyiv offset in rows |
| RELI-05 (exactly 500 returns `nextTo` cursor, de-dup by id) | SATISFIED | Truth 3 (cursor is an ISO instant per F5; de-dup uses an ids-at-boundary memo per F8, so a cursor call after the memo is evicted or after a restart is labelled "may repeat", not silently deduplicated) |
| SEC-03 (free text sanitised and capped) | SATISFIED | Truth 5 |

### Anti-patterns and observations

| File | Observation | Severity |
| ---- | ----------- | -------- |
| `src/domain/statement.ts` (freshness line) | A cache hit younger than 1 s prints "Fetched now." because `ageSeconds` is floored to 0; the result is correctly served from cache (one upstream request, confirmed on the wire) but the label does not say so until the age reaches 1 s | Info (cosmetic; no criterion depends on the wording) |
| `src/monobank/client.ts` (truncation) | `truncated` is derived from whether a usable cursor exists: a full 500-row page whose oldest row sits at or before `from` reports "complete". Edge case, acceptable and consistent with the documented "may contain more" wording | Info |
| `.planning/STATE.md` | Position text is stale: "Stopped at: Phase 4 context gathered", "Phase 3 complete, transitioned to Phase 4". Not fixed here, as instructed | Info |
| `.planning/REQUIREMENTS.md` | TOOL-03, TOOL-04, NORM-03, RELI-05, SEC-03 still `[ ]` / Pending; satisfied in code per the table above | Info |
| `.planning/phases/04-statements/04-VALIDATION.md` | frontmatter still `status: draft`, `nyquist_compliant: false` | Info |

No blockers, no stubs, no orphaned artifacts, no hollow data flow: the client, schema, planner, renderer and tool are all on the path exercised through the built server.

### Unverified by design (labelled as such in code and tool text; not gaps)

Whether the real `currencyCode` is the transaction currency (F1 is a defensive reading of Monobank's provider spec), the exact 500 cap and its boundary behaviour, whether `hold` items are returned and in which order, and whether the 60 s window is shared between client info and statements (handled defensively with separate buckets plus cooldown on both after a real 429).

### Disposition (2026-12-03, orchestrator, under the user's standing instruction "later I will come back with token and validate the phases")

The phase is closed on the automated and behavioural evidence above (383 scripted checks in the latest run, 284 plus 5 plus 99 from the three scratch drivers, against the built server with a made-up canary token and a loopback fake upstream; 920 tests). The items below need the user's own Monobank token and are **deferred, not passed**. Nothing here was observed against the real personal API or in a real client with a token. They sit together with the still-pending Phase 2 and Phase 3 real-client and live checks. Results go into `04-LIVE-VERIFICATION.md`.

### Human Verification Required (deferred by the user)

#### 1. Optional live spike (04-LIVE-VERIFICATION.md rows S1 to S8)

**Test:** With the user's own token, one `get_statement` call per row, never looped, at least 60 s apart.
**Expected:** Answers to S1 to S8 recorded (transaction-currency semantics, inferred account currency, 500-cap boundary repeat, exact 31 d + 1 h acceptance, held transactions, unreadable ids, unknown-id answer, shared 60 s window).
**Why human:** Needs the real token. Deferred by the user, not a gap.

#### 2. Real-client check, Claude Desktop and Claude Code

**Test:** Rebuild `dist/`, ask "What did I spend last week?" in both clients.
**Expected:** `get_client_info`, then one `get_statement` for a Kyiv date range, answer from the rows naming pending rows and truncation.
**Why human:** Real clients and the real token. Deferred together with the pending Phase 2 and Phase 3 real-client checks.

### Gaps Summary

None. Every roadmap success criterion and every additional check in the verification brief holds against the built server, independently of the in-repo test suite (which also passes, 920 tests). The phase status is `passed` on the automated and behavioural evidence; the user-deferred live checks are recorded in Disposition and in `04-LIVE-VERIFICATION.md`, not as gaps.

---

_Verified: 2026-12-03_
_Verifier: Claude (gsd-verifier)_
