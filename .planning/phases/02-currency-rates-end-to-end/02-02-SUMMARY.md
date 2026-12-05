---
phase: 02-currency-rates-end-to-end
plan: 02
subsystem: currency-rates-tracer
tags: [monobank, get_currency_rates, fetch-injection, zod, e2e, tracer]

requires:
  - phase: 02-currency-rates-end-to-end
    provides: describeCurrency lookup and the rates-ok.json fixture (plan 02-01)
  - phase: 01-walking-skeleton-and-handshake
    provides: defineTool chokepoint, registerTool seam, stderr logger, e2e spawn helpers
provides:
  - get_currency_rates tool (default pair set) registered and working end to end over stdio with no token
  - SDK-free spine: endpoint data, per-entry zod schema, text-first getJson, MonobankClient with injected fetch and clock
  - Static UpstreamError and MalformedResponseError texts in toToolError
  - Pure rates formatter (DEFAULT_PAIRS, selectRates, formatRatesText) including the not-found and stale header wording used by later plans
  - Fake Monobank node:http server helper and the rates e2e suite
affects: [02-03, 02-04, 02-05, phase-3]

tech-stack:
  added: []
  patterns:
    - "Endpoint facts (path, auth, TTL, stale cap, min interval, forbidden meaning) are data in src/monobank/endpoints.ts"
    - "HTTP layer reads res.text() first, branches on status code only, then JSON.parse; one fetch per call, redirect error, AbortSignal.timeout"
    - "MonobankClient is built once in src/index.ts and injected as deps.rates; createServer stays side-effect free"
    - "e2e spawns dist/index.js against a switchable fake upstream via MONOBANK_API_BASE_URL"

key-files:
  created:
    - src/monobank/endpoints.ts
    - src/monobank/schemas.ts
    - src/monobank/http.ts
    - src/monobank/client.ts
    - src/domain/rates.ts
    - src/tools/get-currency-rates.ts
    - test/helpers/fake-monobank.ts
    - test/e2e/rates.test.ts
  modified:
    - src/errors.ts
    - src/tools/define-tool.ts
    - src/server.ts
    - src/index.ts
    - test/unit/define-tool.test.ts

key-decisions:
  - "The tracer slice serves only the omitted-pairs path (D-01 default set). The pairs filter, ALL and bare-code handling stay for plan 02-03; the tool already declares the full D-01 input schema with bounds (at most 20 items of at most 32 characters)."
  - "http.ts maps every non-2xx to UpstreamError (server for 500 and above, status otherwise). The 403 IP-block and 429 rate-limit signals are plan 02-04, the cache, cooldowns and stale fallback are plan 02-05."

requirements-completed: [] # TOOL-01 (pair filtering, plan 02-03), RELI-04 (429/403 mapping, plan 02-04) and TEST-01 (all plans) are advanced here but only complete in later plans; left Pending in REQUIREMENTS.md

plan_head_before: 3445295b327e977c1fb5959d6f86d8dca43dda4e66bfac609ea6c4d42920016b
plan_head_after: a5660f20af783096c95b1ca6425de076d6f938a11978eedbe8bbd53d2f25451e
commits: 3

actuals:
  tokens: 5500 # chars/4 over the 14 created and modified source and test files (about 22000 chars)
  tasks: 3
  commits: 3 # MEASURED: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD before this docs commit

status: complete
---

# Phase 2 Plan 02: get_currency_rates tracer Summary

`get_currency_rates` works end to end: a stdio MCP client with no token gets USD/UAH, EUR/UAH and EUR/USD with alpha codes, English names, buy and sell values and an ISO UTC rate time from a fake Monobank server, through an injected-fetch `MonobankClient`, a text-first HTTP layer and a per-entry zod schema.

## Accomplishments

- **Task 1 (45dfd6f, tracer part 1):** the SDK-free spine. `getJson` reads text first, branches on the status code only, uses `redirect: 'error'` and `AbortSignal.timeout`, makes one fetch and never reads a caught error. `parseRates` validates each entry (bounded integer codes and date, positive optional buy/sell/cross with at least one present), drops bad entries with a count-only warning and throws `MalformedResponseError` when nothing valid remains. `formatRatesText` builds the header, rate lines and the not-found line from enums, table lookups and formatted numbers only. The plan's in-process tracer script passed against a real local socket, including a 503 with `UPSTREAM-BODY-MARKER` mapping to `HTTP 503` text without the marker.
- **Task 2 (77ca3b7, tracer part 2):** `ToolDeps.rates`, the `get_currency_rates` definition (D-01 schema with bounds, no token check), registration in `createServer`, and one `MonobankClient` built in `src/index.ts` from `config.apiBaseUrl ?? DEFAULT_BASE_URL`, `DEFAULT_TIMEOUT_MS` and `monobank-mcp/<SERVER_VERSION>`. The Inspector `tools/list` check shows `readOnlyHint` true and a described `pairs` field; all 72 existing tests still pass.
- **Task 3 (a5660f2):** `startFakeMonobank` and `test/e2e/rates.test.ts` with six tests (default pairs with no token and exact User-Agent and Accept, tools/list contract, no `x-token` with a canary set and canary absent from result and stderr, 503, non-JSON 200, stdout purity).

Tracer gate: the interactive mode is `end-of-phase` and the tracer `<verify>` is automated-only, so it was re-run after the tracer commit and passed (no checkpoint).

## Mutation check (Task 3 acceptance)

Adding `'X-Token': 'mutant'` to the fetch headers in `src/monobank/http.ts` made `sends no x-token header even when a canary token is set` fail (1 failed, 5 passed). The mutation was reverted before the commit; `git status` was clean for `src/`.

## Verification

`npm run typecheck && npm run lint && npm run format:check && npm test && npm run build` pass: 9 test files, 78 tests (72 before plus the 6 new e2e tests). `npm run smoke` still finds `get_client_info`. Acceptance greps: no `.json()` under `src/monobank`, `redirect: 'error'` 1, `AbortSignal.timeout` 1, the URL constructor absent from `http.ts`, `current rate list` 1, no SDK import under `src/monobank` or `src/domain`, SDK imports in exactly 3 files, `new MonobankClient(` 1 in `index.ts` and 0 in `server.ts`.

## Deviations from Plan

None in behavior. One small adjustment: the explanatory comment in `joinUrl` originally contained the literal text of the URL constructor call, which tripped the plan's `grep -c "new URL("` equals 0 acceptance check, so the comment was reworded. No code change.

## Known Stubs

None. `DEFAULT_PAIRS` is passed to `selectRates` deliberately: honoring the `pairs` argument is plan 02-03, and the tool description already states the full contract. `StaleRates` and the stale header in `formatRatesText` are defined but not produced until plan 02-05.

## Threat Flags

None. The only network surface is the planned outbound GET to the configured base URL with no token header, covered by T-02-04 to T-02-09.

## Notes for follow-up plans

- `MAX_BODY_BYTES` and `IP_BLOCK_COOLDOWN_SECONDS` are exported but unused until plans 02-04 and 02-05 (as planned).
- `MonobankClientOptions.now` is injected from `index.ts` but not read yet; the cache in plan 02-05 reads it.
- Phase 3 carry-over (stderr warning when `MONOBANK_API_BASE_URL` is set) is unchanged.

## Self-Check: PASSED

All 8 created files exist and commits 45dfd6f, 77ca3b7 and a5660f2 are ancestors of HEAD.
