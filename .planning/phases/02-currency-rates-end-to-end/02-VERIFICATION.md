---
phase: 02-currency-rates-end-to-end
verified: 2026-12-02T17:20:00Z
status: passed
score: 6/6 must-haves verified
covered_files:
  - .planning/phases/02-currency-rates-end-to-end/02-01-PLAN.md
  - .planning/phases/02-currency-rates-end-to-end/02-01-SUMMARY.md
  - .planning/phases/02-currency-rates-end-to-end/02-02-PLAN.md
  - .planning/phases/02-currency-rates-end-to-end/02-02-SUMMARY.md
  - .planning/phases/02-currency-rates-end-to-end/02-03-PLAN.md
  - .planning/phases/02-currency-rates-end-to-end/02-03-SUMMARY.md
  - .planning/phases/02-currency-rates-end-to-end/02-04-PLAN.md
  - .planning/phases/02-currency-rates-end-to-end/02-04-SUMMARY.md
  - .planning/phases/02-currency-rates-end-to-end/02-05-PLAN.md
  - .planning/phases/02-currency-rates-end-to-end/02-05-SUMMARY.md
  - src/data/currencies.ts
  - src/data/mcc.ts
  - src/domain/currency.ts
  - src/domain/mcc.ts
  - src/domain/rates.ts
  - src/errors.ts
  - src/index.ts
  - src/monobank/cache.ts
  - src/monobank/client.ts
  - src/monobank/endpoints.ts
  - src/monobank/http.ts
  - src/monobank/schemas.ts
  - src/server.ts
  - src/tools/get-currency-rates.ts
covered_digest: "v4:sha256:710401ebf59d78ba479f1a2bbab2eef56119662dab04e09047933ef687b30371"
behavior_unverified: 0
overrides_applied: 0
human_verification: []
---

# Phase 2: Currency Rates End to End Verification Report

**Phase Goal:** A user can ask Claude for current Monobank currency rates, without a token, and get readable and cached results with safe error handling
**Verified:** 2026-12-02
**Status:** passed (all automated and behavioural checks pass; the manual real-client check was resolved by the orchestrator, see Disposition below)
**Re-verification:** No, initial verification

## Gate Run

`npm run typecheck && npm run lint && npm run format:check && npm test && npm run build && npm run smoke` exited 0. Vitest: 15 files, 208 tests, all passed. Smoke printed index `0` (get_client_info found in tools/list).

## Goal Achievement

Verification was by behaviour: a scratch driver (outside the repo) spawned the built `dist/index.js` over raw stdio JSON-RPC against a local fake upstream (`MONOBANK_API_BASE_URL`) and ran 140 checks (139 pass, 1 cosmetic note, see Anti-Patterns/Notes). One further call went to the live public endpoint (no token): it returned 107 pairs and the three default pairs rendered correctly.

### Observable Truths (ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
| - | ----- | ------ | -------- |
| 1 | Current rates with no token set show each pair with alpha codes, currency names and buy/sell/cross | VERIFIED | No-token spawn: `USD/UAH (US Dollar / Ukrainian Hryvnia): buy 45.04, sell 45.4401, rate time ...` for USD/UAH, EUR/UAH, EUR/USD. Live endpoint call gave the same shape (107 pairs fetched). `src/tools/get-currency-rates.ts` never checks `deps.token`. |
| 2 | Pair filter returns only that pair; unknown ISO 4217 code gives a fallback label, not an error | VERIFIED | `pairs:["USD/UAH"]` returned exactly one rate line. `pairs:["ALL"]` with an entry of code 9998 rendered `UNKNOWN(9998)/UAH (UNKNOWN(9998) / Ukrainian Hryvnia)`, not an error. Unknown pair `XYZ/UAH` returned a non-error "Not found ... Available pairs: ..." text. |
| 3 | Repeated asks inside the cache window make no new upstream request; concurrent asks share one in-flight request | VERIFIED | Five sequential calls (default, repeat, filter, ALL, bad pair) produced 1 upstream request. Six concurrent calls against a 600 ms-delayed fake produced exactly 1 upstream request. `TtlCache.getOrLoad` shares one promise; unit tests `cache.test.ts` and `client.test.ts` (TTL boundary 299_999/300_000 ms, de-dup) pass. |
| 4 | Clear static actionable message for 429, 5xx, non-JSON and malformed responses; no raw body or stack | VERIFIED | 13 hostile cases (429 with and without Retry-After, 500, 502, 503 JSON, 418, 200 HTML, 200 truncated JSON, wrong-shape object, empty array, junk array, 2 MB body, 302 redirect), each with a body containing a marker string and stack-like text. All gave `isError: true` with constant text from `toToolError`; marker, stack lines and `<html` never appeared in results, stdout or stderr. Exactly one upstream attempt each (no retry). |
| 5 | 403 IP block gives a local cooldown, no auto retry; later calls fail fast with how long to wait | VERIFIED | First call: "Monobank has blocked requests ... (HTTP 403). This server will not call Monobank again for 86400 seconds (retryAfterSeconds: 86400)". Next three calls (incl. `ALL`) made 0 new upstream requests and repeated the wait. Cooldown also held after the fake recovered to 200. Same for 429: `retryAfterSeconds: 37` honoured and follow-up made no request. |
| 6 | Unit tests for HTTP, cache and currency layers run with injected fetch and clock, no network | VERIFIED | `MonobankClient` takes `fetch`, `now`, `baseUrl` by injection (`src/monobank/client.ts`). `vitest.config.ts` `setupFiles: test/setup/no-network.ts` stubs global fetch to reject in every test file; `http.test.ts` "no-network guard" test asserts it. 208 tests pass. Cache and cooldown tests use a manual clock. |

**Score:** 6/6 truths verified, 0 present-behavior-unverified. The cache, de-dup and cooldown truths are behaviour-dependent and are backed by both passing named unit tests and the spawned-process run above.

### Additional behaviours requested

| Check | Status | Evidence |
| ----- | ------ | -------- |
| No `X-Token` ever sent to `/bank/currency`, even with a canary token set | VERIFIED | Every fake request in every session (about 30 sessions, including `MONOBANK_TOKEN=CANARY_tok_9f3a7c21ZZ`) had no `x-token` header; path was `/bank/currency`. `HttpDeps` has no token field by design. |
| Canary never on stdout, stderr or in tool results | VERIFIED | Global scan over all tool texts, `tools/list`, and all stdout and stderr: absent. |
| stdout is JSON-RPC only | VERIFIED | Per session, every stdout line parsed as `jsonrpc: "2.0"`. |
| Stale fallback labelled, capped at 1 h, never for malformed | VERIFIED (unit) | `client.test.ts` cases at lines 132, 199, 223, 237, 244, 251, 266 pass. Not reachable in a spawn run because TTL is 300 s; covered by the injected-clock tests. |

### Required Artifacts

| Artifact | Status | Details |
| -------- | ------ | ------- |
| `src/monobank/{endpoints,schemas,http,cache,client}.ts` | VERIFIED | Substantive and wired: `index.ts` builds one `MonobankClient`, passes it as `deps.rates` to every tool. |
| `src/domain/{currency,mcc,rates}.ts`, `src/data/{currencies,mcc}.ts` | VERIFIED | Wired through `rates.ts`; `describeMcc` has unit tests (used by later phases). |
| `src/tools/get-currency-rates.ts` | VERIFIED | Registered in `src/server.ts` with `readOnlyHint: true`. |
| `src/errors.ts` typed errors and `toToolError` | VERIFIED | Single chokepoint in `define-tool.ts`; messages are constant and built from numbers only. |
| `scripts/generate-currencies.mjs`, `scripts/generate-mcc.mjs` | VERIFIED | Re-ran both against freshly downloaded SIX list-one/list-three XML and python-iso18245 CSVs, then Prettier: output is byte-identical to the committed `src/data/currencies.ts` and `src/data/mcc.ts`. |

### Key Links

| From | To | Status | Details |
| ---- | -- | ------ | ------- |
| `index.ts` | `MonobankClient` -> `ToolDeps.rates` | WIRED | Real `fetch`, `Date.now`, base URL from config (default `https://api.monobank.ua`). |
| `get-currency-rates.run` | `deps.rates.getRates()` -> `selectForQuery` -> `formatRatesText` | WIRED | Proven by spawn runs. |
| `client.#loadRates` | cooldown guards -> `getJson` -> `parseRates` | WIRED | Cooldown checks sit inside the cache loader, so fresh hits are still served first. |
| `INSTRUCTIONS` (server.ts) | `ENDPOINTS.currency.ttlSeconds` and `DOCUMENTED_LIMITS.currencyRates` | WIRED | Rates wording is derived from data, not hardcoded. |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Real data | Status |
| -------- | ---- | ------ | --------- | ------ |
| `rateLine` output | `Rate[]` | `GET /bank/currency` -> `parseRates` (zod, bounded numbers, unknown keys stripped) | Yes (live call returned 107 pairs) | FLOWING |

### Structural Checks

| Check | Result |
| ----- | ------ |
| SDK imports only in `src/index.ts`, `src/server.ts`, `src/tools/register.ts` | PASS (grep: exactly those three) |
| Exactly 2 runtime dependencies | PASS: `@modelcontextprotocol/server`, `zod` |
| No `console.log` in `src` | PASS (only a comment mentions `console.error`) |
| `process.env` only in `config.ts` and `index.ts` | PASS (other hits are comments) |
| Generated data files reproduce from scripts | PASS (byte-identical, see above) |
| Unit tests cannot reach the network | PASS (global fetch stub in `setupFiles`, itself tested). Note: it guards `fetch` only, not raw `node:http`/`net`; acceptable because the client uses `fetch` and the e2e suite uses a loopback fake. |
| PROJECT.md Key Decisions row for ISO exponents | PASS (`.planning/PROJECT.md` line 63) |
| `.claude/CLAUDE.md` untouched | PASS (no commits since the roadmap commit 747483a) |
| Debt markers in `src`, `scripts`, `test` | None (`XXX` hit is the ISO currency code row) |

### Requirements Coverage

| Requirement | Satisfied in code? | REQUIREMENTS.md currently | Notes |
| ----------- | ------------------ | ------------------------- | ----- |
| TOOL-01 (rates, filtered by pair, no token) | Yes, behaviourally proven | `[ ]` Pending | Code and behaviour satisfied. Leave pending until the manual Claude Desktop check passes, then tick it. |
| NORM-02 (ISO 4217 and MCC lookups, non-throwing fallbacks) | Yes | `[x]` Complete | `describeCurrency` / `describeMcc` never throw, `UNKNOWN(n)` fallback proven end to end. |
| RELI-02 (TTL cache with in-flight de-dup) | Yes | `[x]` Complete | Proven in spawn run and unit tests. |
| RELI-03 (403 local cooldown, never auto-retried) | Yes | `[x]` Complete | Proven in spawn run. |
| RELI-04 (text-first parse, static messages by status) | Yes | `[ ]` Pending | Fully satisfied (status decided before parse; static text; 13-case matrix). The checkbox and traceability row are stale and should be ticked. |
| TEST-01 (unit tests with injected fetch and clock) | Yes | `[x]` Complete | 208 tests, no-network guard. |

No orphaned requirements: all six IDs mapped to Phase 2 appear in plans.

### Anti-Patterns and Notes

| Item | Severity | Detail |
| ---- | -------- | ------ |
| Sub-second cache hit says "fetched now" | Info | A cache hit younger than 1 s renders `ageSeconds` 0 as "fetched now" (`src/domain/rates.ts` `header`). No upstream request is made (verified), so only the label is loose for under one second. Not a gap. |
| 403 cooldown fixed at 86400 s | Info | `IP_BLOCK_COOLDOWN_SECONDS` rests on community-reported assumption A4, and is data in `endpoints.ts`. Message states it is the local cooldown. |
| Base-URL override warning | Info, Phase 3 | `02-COVERAGE.md` carry-over: before the first token-bearing endpoint, log a stderr warning when `MONOBANK_API_BASE_URL` is set. Not needed in Phase 2 (no token sent). |
| Licence assumptions A1 and A2 | Accepted | ISO 4217 factual columns from SIX; MCC descriptions from python-iso18245 (MIT, ISO-origin text). Noted per instruction. |
| Planning bookkeeping stale | Info | STATE.md says `current_plan: 4`, `Status: Ready to execute`, `completed_phases: 1`, "Current focus: Phase 1", while 02-05 is complete (`stopped_at: Completed 02-05-PLAN.md`). ROADMAP.md progress row for Phase 2 shows "In Progress" and the Phase 2 checkbox at line 16 is unticked. REQUIREMENTS.md TOOL-01 and RELI-04 unticked (see above). Reported only, not fixed. |

### Human Verification Required

#### 1. Real Claude Desktop and Claude Code read of rates, no token

**Test:** Rebuild `dist/`, relaunch Claude Desktop, with `MONOBANK_TOKEN` unset ask "what is the dollar rate?". Repeat in Claude Code.
**Expected:** Claude calls `get_currency_rates`, shows USD/UAH buy and sell with alpha codes, names and the cache note, with no token prompt.
**Why human:** Real MCP clients cannot be automated. Known item, handled by the orchestrator.

#### Disposition (2026-12-02, orchestrator, at the user's instruction "Do by yourself it")

- **Claude Code 2.1.326, real client, headless:** `claude -p` with `MONOBANK_TOKEN` unset called `get_currency_rates` and returned the live rates block (USD/UAH buy 45.04 sell 45.4401, EUR/UAH, EUR/USD, with alpha codes, names, "fetched now" header). PASS.
- **Claude Desktop 7.37095.0:** fully quit and relaunched on the rebuilt `dist/`. `mcp-server-monobank.log` shows connect, `initialize`, `notifications/initialized` and `tools/list` answered, the no-token warning, and 0 disconnect or JSON parse errors. The in-chat reply to "what is the dollar rate?" was NOT observed (the orchestrator cannot read the Desktop chat). Accepted by the user's instruction to close the phase without it. Same code path as the Claude Code call.

### Gaps Summary

No gaps. All six success criteria and all requested behavioural and structural checks hold in the built artifact. Status is `human_needed` solely because of the known manual client check (TOOL-01). Once it passes, TOOL-01 can be ticked and the phase closed; RELI-04 should be ticked in REQUIREMENTS.md at the same time.

---

_Verified: 2026-12-02_
_Verifier: Claude (gsd-verifier)_
