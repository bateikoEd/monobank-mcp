# Phase 2: Currency Rates End to End - Research

**Researched:** 2026-12-02
**Domain:** Public REST client (Monobank `/bank/currency`) behind an MCP tool: HTTP wrapper, TTL cache with in-flight de-duplication, static error mapping with a 403 cooldown, ISO 4217 / ISO 18245 lookup tables, vitest unit and e2e tests
**Confidence:** HIGH on the endpoint contract, tables and test mechanics; MEDIUM on 403 behaviour (community source); LOW (unverified) on real 429 behaviour and `Retry-After`

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

All decisions were auto-selected (`--auto`) from the recommended defaults in `.planning/research/`, the project CLAUDE.md and the Phase 1 CONTEXT. Each is logged as `[auto] Area: choice`.

#### Tool shape
- **D-01:** [auto] Tool name `get_currency_rates`. Input is `z.object({ pairs: z.array(z.string()).optional().describe(...) })`, where each entry is a pair such as `USD/UAH` or `EUR`. A bare code means that currency against UAH. Omitting `pairs` returns the default set (USD/UAH, EUR/UAH, EUR/USD) rather than the full 100+ list. The description states that rates are public, need no token and are cached. — **Reversibility:** costly once published (renaming or reshaping an input schema breaks users' prompts), so settle it here and treat it as a published contract from Phase 6.
- **D-02:** [auto] An unknown or unsupported pair filter returns a normal (non-error) result that lists the pairs that were not found, plus the available pairs for guidance. A pair that does not exist upstream is not a failure of the tool.
- **D-03:** [auto] Output is one text block built from structured data: for each pair, alpha codes, currency names, and `buy`/`sell` when present or `cross` otherwise, plus the upstream `date` as an ISO UTC timestamp and a short "cached, age N s" note. Rate values stay decimal strings from the upstream numbers. No arithmetic on them.
- **D-04:** [auto] The tool needs no token and must work with `MONOBANK_TOKEN` unset (FOUND-03 policy still applies to token-gated tools only). It sets `readOnlyHint: true` through the existing `registerTool` seam.

#### Currency lookup (NORM-02)
- **D-05:** [auto] Vendored `src/data/currencies.ts` holds the ISO 4217 numeric-to-alpha table with minor-unit exponents. Names come from `Intl.DisplayNames`. A unit test checks that `Intl.DisplayNames` resolves every alpha code. The lookup never throws: an unknown numeric code returns a fallback label `UNKNOWN(1234)`. Table source and licence are for the researcher to pick, and must be cited in the file header.
- **D-06:** [auto] `src/data/mcc.ts` and its non-throwing `describeMcc(code)` (fallback `MCC 1234`) are built in this phase because NORM-02 names MCC. Nothing in Phase 2 calls it. Phase 4 consumes it. The researcher picks the permissively licensed source and the English-only vs Ukrainian-description question.

#### HTTP and API client (RELI-04)
- **D-07:** [auto] `src/monobank/` holds `endpoints.ts` (path, TTL and limit as data), `http.ts`, `cache.ts`, `schemas.ts` and `client.ts`. Domain code stays pure (no I/O, no SDK). `MonobankClient` takes `fetch`, a clock (`now`) and the base URL by injection, so tests need no network (TEST-01).
- **D-08:** [auto] Base URL defaults to `https://api.monobank.ua`. `MONOBANK_API_BASE_URL` (already validated in `config.ts`) overrides it for tests, and `index.ts` passes it through. No other env reads are added.
- **D-09:** [auto] `http.ts` reads `res.text()` first, then tries `JSON.parse`, then validates with zod. It maps by status code, never by body text. It uses `AbortSignal.timeout()` (default 10 s). It makes no automatic retries for any endpoint.
- **D-10:** [auto] Error taxonomy additions in `errors.ts` with static text only: `RateLimitedError` (429, carries `retryAfterSeconds`), `IpBlockedError` (403 cooldown), `UpstreamError` (5xx and network failure), `MalformedResponseError` (non-JSON or schema mismatch). Each maps in `toToolError` to one fixed actionable sentence. No upstream body, header value or stack ever reaches the model, and the Phase 1 `defineTool` catch-all stays the last line of defence.
- **D-11:** [auto] 429 uses `Retry-After` when present and numeric, else the documented endpoint interval, and the result states the seconds to wait. The live 429 and 403 bodies are unverified, so the code branches only on status code and treats any extra detail as unavailable.
- **D-12:** [auto] A 403 on the public currency endpoint is treated as an IP block: enter a local cooldown (default 24 h as data in `endpoints.ts`), make no call during it, and fail fast with the remaining time. Cooldown state lives in the client instance (in memory), per process.

#### Cache (RELI-02)
- **D-13:** [auto] `cache.ts` is a `Map` with expiry and an in-flight promise map keyed by request key. Concurrent calls share one upstream request. A failed request is not cached, and the in-flight entry is cleared in a `finally`. Currency rates use a TTL of 300 s, held as data in `endpoints.ts`, because `/bank/currency` is documented as 1 request per 300 s.
- **D-14:** [auto] When the cache is expired and upstream fails with 429, 5xx or a network error, the last good value is served as stale only if it is younger than a fixed stale cap (1 h), and the output is labelled with its age. Beyond that, the tool returns the static error. An IP-block cooldown never serves stale data silently: it labels it.
- **D-15:** [auto] The cache stores only the validated public rates array. Nothing token-bearing or personal is ever cached in this phase.

#### Wiring and documentation
- **D-16:** [auto] `createServer(deps)` builds one `MonobankClient` per server instance and registers `get_currency_rates` next to the existing `get_client_info` stub. `ToolDeps` grows a `rates` dependency, and tool logic receives it by injection.
- **D-17:** [auto] The server `instructions` and `limits.ts` are updated with a documented `/bank/currency` limit (1 request per 300 s, TTL 300 s) and the "no token needed for rates" fact. Wording stays "documented limit" until a live check confirms it (D-14 of Phase 1).

#### Tests (TEST-01)
- **D-18:** [auto] Unit tests with `vi.useFakeTimers` and a stub `fetch` returning `new Response(body, { status })` cover: the cache TTL and in-flight de-duplication, 429 with and without `Retry-After`, 5xx, non-JSON body, malformed JSON shape, 403 cooldown and fail-fast, the unknown-code fallback, and pair filtering. Fixtures live under `test/fixtures/` and include a real-shaped rates response, a cross-only pair, an unknown code, an HTML 403 page and a hostile string in a field.
- **D-19:** [auto] Extend the existing e2e suite: with a local fake Monobank HTTP server on `MONOBANK_API_BASE_URL`, the built `dist/index.js` returns rates over stdio with no token, and stdout stays clean JSON-RPC. The canary-token test keeps passing.

### Claude's Discretion
- Exact file layout inside `src/monobank/` and `src/domain/`, and exact output wording, within D-03 and D-10.
- The default-pair set beyond USD/UAH and EUR/UAH.
- The stderr log lines for cache hits, misses and cooldown (redaction rules from Phase 1 apply).

### Deferred Ideas (OUT OF SCOPE)
- Client info, jars and net worth — Phase 3. Statements and the rate limiter for them — Phase 4.
- `convert_currency` — a later phase, once rates are reliable.
- Inspector CLI smoke in CI and the full fixture set (500-item, hold, jar, credit-card) — Phase 5 (TEST-03, TEST-04).
- Verifying the live 429 and 403 bodies, `Retry-After` and the `/bank/currency` interval against the real API — a short spike inside this phase's research or Phase 3.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| TOOL-01 | User can fetch current currency rates, filtered by currency pair, without a token | Verified endpoint contract (section "Live /bank/currency contract"), default pair set confirmed live, pair-parsing and output design, no-`X-Token` rule for the public endpoint |
| NORM-02 | Currency codes map ISO 4217 numeric to alpha and names, MCC to descriptions, non-throwing fallbacks | Table sources, generator scripts (tested), withdrawn-currency finding, `Intl.DisplayNames` results on Node 22/24/26, MCC source and coverage gaps |
| RELI-02 | In-memory cache with TTL and in-flight de-duplication | `TtlCache` pattern verified with a scratch vitest run (dedupe, failure not cached, no unhandled rejection, stale cap, clock going backwards) |
| RELI-03 | 403 triggers a local cooldown, never retried automatically | 403 evidence (HTML or plain-text body), cooldown state machine, fail-fast ordering, stale-labelling decision |
| RELI-04 | Upstream bodies parsed text-first and mapped to static messages by status code | Status table, `Retry-After` parsing and clamping, hostile-body test design, error text drafts |
| TEST-01 | Unit tests cover domain and client layers using injected `fetch` and clock | Module layout, test file map, manual clock vs fake timers (verified `AbortSignal.timeout` is NOT driven by fake timers), no-network guard, Validation Architecture |
</phase_requirements>

## Summary

The public endpoint is simple and its contract is now verified against the official OpenAPI document (read from the page's embedded Redoc state) and the newer official page `monobank.ua/api-docs/monobank/publichni-dani/get--bank--currency`. Response is a JSON array of objects with numeric `currencyCodeA`, `currencyCodeB`, `date` (Unix seconds) and any of `rateBuy`, `rateSell`, `rateCross`. No field is marked required. The official text about frequency is "Інформація кешується та оновлюється не частіше 1 разу на 5 хвилин." which describes how often the upstream data refreshes. It is **not** a stated per-client request limit, and no 429 or 403 is documented for this endpoint. CONTEXT D-13/D-17 word it as "documented as 1 request per 300 s"; the TTL of 300 s is still correct and sensible, but the wording in `limits.ts` and `instructions` should say "rates refresh at most every 5 minutes" rather than claim a documented per-client limit.

Two live calls (one `curl`, one Node `fetch` with `Accept` and `User-Agent: monobank-mcp/0.0.0`) both returned 200 with 107 pairs: 3 pairs carry `rateBuy`+`rateSell` (USD/UAH, EUR/UAH, EUR/USD, exactly the D-01 default set) and 104 carry only `rateCross`. Three live numeric codes (975 BGN, 191 HRK, 694 SLL) are **withdrawn** currencies that are absent from the current ISO 4217 list one, so a current-list-only table would label them `UNKNOWN(...)` in real output. The recommended table therefore merges SIX list one (current) with recently withdrawn rows from list three, generated by a script that was run and tested in this session. Real 429 and `Retry-After` behaviour on this endpoint could not be observed and stays unverified. The 403 evidence is a community document: AWS WAF block, about 24 hours, body is HTML or the plain text "glory to Ukraine! glory to the heroes!".

Most important design findings for the plan: (1) `Intl.NumberFormat` exponents differ from ISO 4217 minor units for 16 currencies, so the vendored table must be the source of exponents (STACK.md suggested Intl, which is wrong for Phase 3 money math); (2) `AbortSignal.timeout` is not driven by vitest fake timers, so the timeout test needs a real small injected timeout, and the cache/cooldown tests need an injected manual clock, not fake timers; (3) the 429 case needs a local cooldown too, otherwise a looping model hammers the endpoint; (4) the factory passed to `serveStdio` was called once per session in both protocol eras (measured), so a per-server client works, but building the client in `src/index.ts` is more robust.

**Primary recommendation:** Build the client as `getRates()` over `TtlCache.getOrLoad` with local `blockedUntil` / `rateLimitedUntil` checks inside the loader and stale fallback in the caller's `catch`; vendor SIX-derived currency rows and ISO 18245 MCC rows through two committed generator scripts; test with an injected manual clock, an injected `fetch` stub, and a local `node:http` fake server for e2e.

## Project Constraints (from CLAUDE.md)

Actionable directives from `./.claude/CLAUDE.md` (treated as locked):

- TypeScript on Node.js, official MCP SDK v2 (`@modelcontextprotocol/server ^2.4.0`) and zod `^4.6.7` imported as `import * as z from 'zod/v4'`. No other runtime dependencies. **Phase 2 adds zero packages.**
- Built-in `fetch` + `AbortSignal.timeout()`; no axios, got, node-fetch or undici as direct deps. `fetch` is injected into the client class for tests; no msw.
- Never `console.log` in `src/`; lint enforces `no-console` except `console.error`. Logging only through the stderr logger (token redacted).
- Token only from env; never in logs or tool output. The public rates call must never send `X-Token`.
- Vendored, tested ISO 4217 and MCC tables; do not depend on `currency-codes` or `merchant-category-codes`.
- Floating-point money math is forbidden; rates stay decimal strings, no arithmetic (also D-03).
- `Map` with expiry for the cache; no persistence to disk or DB; no `pino`/`winston`.
- Tests: vitest 5, injected `fetch` stub returning `new Response(json, {status})`, fake timers for TTL, spawn built `dist/index.js` against a local fake Monobank server via `MONOBANK_API_BASE_URL` for integration.
- Errors: return `{content, isError: true}` with the fix in the message; never raw upstream text.
- Every tool: `readOnlyHint: true` (hard-wired in `registerTool`), zod schema with described fields.
- `engines.node >=22`; relative imports need `.js` extensions (nodenext); `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `types: ["node"]`.
- GSD enforcement: file changes go through a GSD command (this research task writes only the RESEARCH.md artifact).

## Architectural Responsibility Map

This is a local stdio process, not a web app, so the tiers are code layers, not browser/server tiers.

| Capability | Primary Layer | Secondary Layer | Rationale |
|------------|--------------|-----------------|-----------|
| Tool name, zod input schema, description, `readOnlyHint` | `src/tools/` (via `defineTool` / `registerTool`) | — | The only layer allowed to touch the SDK (`register.ts`); input validation (ASVS V5) happens in the SDK before the handler |
| Pair parsing, filtering, default set, output text | `src/domain/` (pure) | `src/tools/get-currency-rates.ts` (thin glue) | Pure functions are unit-testable with no I/O |
| Currency and MCC lookup | `src/domain/` over `src/data/` (generated tables) | — | Non-throwing, `Map`-based, no I/O |
| Endpoint data (path, TTL, stale cap, cooldown, limits) | `src/monobank/endpoints.ts` | `src/limits.ts` (documented limits for instructions) | Limits are data, not scattered literals |
| HTTP, status mapping, text-first parse, timeout | `src/monobank/http.ts` | `src/errors.ts` (typed errors) | One place maps status to typed error |
| Response validation | `src/monobank/schemas.ts` (zod) | — | Schema = trust boundary for upstream data |
| Cache, in-flight de-dup, stale lookup | `src/monobank/cache.ts` | `client.ts` (policy) | Generic mechanism separate from policy |
| Cooldown (403) and rate-limit (429) state, stale policy | `src/monobank/client.ts` | — | Per-process in-memory state, one owner |
| LLM-visible error text | `src/errors.ts` `toToolError` | `define-tool.ts` catch-all | D-07 chokepoint, already in place |
| Composition (base URL, logger, client construction) | `src/index.ts` | `src/server.ts` | Only place that sees `Config` (see Pitfall 11 / Open Question 3) |

## Live /bank/currency contract (Open Item 1 - RESOLVED)

**How verified.** `https://api.monobank.ua/docs/` is a Redoc single-page app; `WebFetch` returned only the menu. The page embeds its full OpenAPI document in `__redoc_state` (version string `"v250818"`). I extracted it locally and read the `/bank/currency` path and the `CurrencyInfo` and `Error` schemas. `https://api.monobank.ua/docs/swagger.json` returns 403 AccessDenied (not published there). A second official page, `https://monobank.ua/api-docs/monobank/publichni-dani/get--bank--currency`, repeats the same description. [VERIFIED: api.monobank.ua/docs/ embedded OpenAPI v250818; monobank.ua/api-docs/monobank/publichni-dani/get--bank--currency]

**Official endpoint text, verbatim (Ukrainian):**

- summary: `"Отримання курсів валют"`
- description: `"Отримати базовий перелік курсів валют monobank. Інформація кешується та оновлюється не частіше 1 разу на 5 хвилин."`
- only documented response: `"200": "Інформація про курс валют"` (no 429, no 403, no 404 listed)
- server: `"url": "https://api.monobank.ua"`; the tag description for this group is `"Загальна інформація що надається без авторизації."` (general information provided without authorization)

**`CurrencyInfo` schema, verbatim from the embedded spec:**

```json
{
 "type": "array",
 "description": "Перелік курсів. Кожна валютна пара може мати одне і більше полів з  rateSell, rateBuy, rateCross.",
 "items": { "type": "object", "properties": {
   "currencyCodeA": { "type": "number", "format": "int32", "example": 840, "description": "Код валюти рахунку відповідно ISO 4217" },
   "currencyCodeB": { "type": "number", "format": "int32", "example": 980, "description": "Код валюти рахунку відповідно ISO 4217" },
   "date":          { "type": "number", "format": "int64", "example": 1552392228, "description": "Час курсу в секундах в форматі Unix time" },
   "rateSell":      { "type": "number", "format": "float", "example": 27 },
   "rateBuy":       { "type": "number", "format": "float", "example": 27.2 },
   "rateCross":     { "type": "number", "format": "float", "example": 27.1 } } }
}
```

No `required` array exists, so by the spec nothing is guaranteed. The description says "each pair may have one or more of rateSell, rateBuy, rateCross". **Do not make any rate field required in zod.** Require at least one of the three to be present per entry (an entry with none carries no information).

**`Error` schema (shared by all endpoints):** `{ "errorDescription": "<string>" }` with the description: `"Текст помилки для кінцевого користувача, для автоматичного оброблення потрібно аналізувати HTTP код відповіді (200, 404, 429 та інші)"` (error text for the end user; for automatic processing analyse the HTTP status code). This supports D-09/D-11: branch on status, never on body text. [VERIFIED: embedded OpenAPI v250818]

**Rate limit and TTL, honest reading.**

- Official: "cached and updated not more often than once per 5 minutes." That is a data-refresh cadence. [VERIFIED: official page, two locations]
- Official: no explicit per-client request limit and no 429 are documented for `/bank/currency`. The newer official page says so by omission (only a 200 tab). [VERIFIED: page read; absence of a documented limit is a governed absence, so do not read it as "no limit exists"]
- The documented limits that do exist are on the *token* endpoints: client-info `"Обмеження на використання функції не частіше ніж 1 раз у 60 секунд."` and statement the same sentence plus `"Максимальний час за який можливо отримувати виписку 31 доба + 1 година (2682000 секунд)"`. [VERIFIED: embedded OpenAPI v250818]
- A third-party summary (Jentic) claims about one per minute globally for currency; this could not be confirmed against any official source. [ASSUMED, ignore]
- **Recommended TTL: 300 s** (matches the upstream refresh cadence; D-13 is correct). Recommended wording in `limits.ts` / instructions: "Monobank refreshes public rates at most once every 5 minutes; this server caches them for 300 seconds." Do not write "documented limit of 1 request per 300 s". In `limits.ts` add e.g. `currencyRates: { requests: 1, perSeconds: 300 }` with a comment that this is the documented refresh cadence, used as the safe client interval.

**Live observations (2026-12-02, two calls, no loops).**

| Observation | Value |
|-------------|-------|
| HTTP status, content-type | `200`, `application/json; charset=utf-8` |
| Body size | 8494 and 8491 bytes (the data changed between calls) |
| Entries | 107 |
| Shape split | 104 entries have only `rateCross`; 3 entries have `rateBuy` and `rateSell` (840/980, 978/980, 978/840) and no `rateCross`; none had both buy and cross |
| `currencyCodeB` | 980 for 106 entries, 840 for one (978/840 = EUR/USD) |
| Value ranges | all rates positive, max 4 decimal places in the shortest-round-trip string, min value 0.0005, no exponent-notation strings |
| `date` | integer Unix seconds on every entry |
| Headers | no `Retry-After`, no cache headers, `access-control-allow-origin: *`, a `trace-id` header |
| Honest `User-Agent` | `monobank-mcp/0.0.0` plus `Accept: application/json` was accepted (200) |
| Distinct numeric codes | 107; 3 of them (975, 191, 694) are not in ISO 4217 list one |

[VERIFIED: two live calls this session on 2026-12-02, the first at 15:36 UTC and the second within a few minutes after it; both returned 200, so there is one weak data point that two calls inside the 5-minute cadence are not rejected]

Trimmed real-shaped fixture (values copied from the live response, for `test/fixtures/currency/rates-ok.json`):

```json
[
  { "currencyCodeA": 840, "currencyCodeB": 980, "date": 1796162473, "rateBuy": 45.04, "rateSell": 45.4401 },
  { "currencyCodeA": 978, "currencyCodeB": 980, "date": 1796206206, "rateBuy": 48.9, "rateSell": 49.4951 },
  { "currencyCodeA": 978, "currencyCodeB": 840, "date": 1796163006, "rateBuy": 1.083, "rateSell": 1.093 },
  { "currencyCodeA": 826, "currencyCodeB": 980, "date": 1796225762, "rateCross": 59.5615 },
  { "currencyCodeA": 392, "currencyCodeB": 980, "date": 1796225687, "rateCross": 0.2845 },
  { "currencyCodeA": 975, "currencyCodeB": 980, "date": 1796225700, "rateCross": 25.1 }
]
```

(The last row is illustrative: 975 is in the live feed, the value is invented for the test. Add `{ "currencyCodeA": 9999, ... }` for the unknown-code fixture.) Pair direction: `currencyCodeA` is the base, `currencyCodeB` the quote, so 840/980 means UAH per 1 USD (PITFALLS.md #14; consistent with the live values).

## Real 429 / 403 behaviour (Open Item 2 - PARTIALLY RESOLVED, unverified items marked)

| Item | Finding | Source / status |
|------|---------|-----------------|
| 429 on `/bank/currency` | Not documented. Not observed (two calls, both 200; I did not try to provoke it). | UNVERIFIED |
| 429 body shape | Official `Error` schema is `{errorDescription}`; real 429 body for this endpoint not seen. Branch on status only. | schema [VERIFIED], body for 429 UNVERIFIED |
| `Retry-After` on 429 | Not seen on 200 responses; presence on 429 unknown. Treat as optional, digits only, clamp (see Pattern 4). | UNVERIFIED |
| 429 on token endpoints | Official docs list 429 "Too many requests" for the statement method (providers docs site). | [CITED: monobank.ua/api-docs/providers, via search snippet] |
| 403 meaning | "most likely the AWS layer blocked you" ("скоріше за все вас заблокував AWS"); caused by "excessive activity from the sender's IP address" ("надмірну активність з боку IP адреси відправника"); "blocked for an interval of 24 hours" ("блокується інтервалом 24 години"); neither the bank's developers nor the community can unblock. | [CITED: github.com/andrew-demb/monobank-api-community-docs README, Troubleshooting 1], MEDIUM: community, not the bank |
| 403 body | HTML `<title>403 Forbidden</title>` / `<h1>403 Forbidden</h1>` **or** the plain text `glory to Ukraine!` / `glory to the heroes!`. Both are non-JSON. | [CITED: same README] |
| 403 on a public endpoint with no token | An auth 403 is impossible (no token is sent), so on `/bank/currency` a 403 is an IP/WAF block. Matches D-12. | reasoning from the above |
| Block duration | "about 24 hours" is community-reported, not bank-documented. Keep 24 h as data (`IP_BLOCK_COOLDOWN_SECONDS`) so it can change without code edits. | MEDIUM |
| A 1b.app forum thread (2023) | IP on the hosting blacklist; fix was a new IP. Consistent with the above. | [CITED: 1b.app forum, via search snippet], LOW |

**Consequences for the code (all branch on status only):**

- `http.ts` must check `res.status === 403` **before** attempting to parse the body as JSON (the body is HTML or plain text).
- Treat 403 on endpoints with `auth: false` as an IP block. Phase 3 will add token endpoints where 403 can mean an invalid token (JSON `errorDescription`); put the meaning in endpoint data (`forbidden: 'ip-block'` on the public endpoint) so Phase 3 does not have to rewrite the mapper.
- Other 4xx (400, 401, 404...) on the public endpoint: map to `UpstreamError` with a static "unexpected response (HTTP N)" text, N computed by us from `res.status`.

## Standard Stack

### Core

No new packages. Everything is in `src/`.

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Node built-in `fetch`, `AbortSignal.timeout`, `Intl.DisplayNames`, `node:http` (tests) | Node >=22 (verified on 22.23.5, 24.23.0, 26.13.1) | HTTP, timeout, currency names, fake server | CLAUDE.md "What NOT to Use" forbids HTTP client deps |
| `zod` | `^4.6.7` (already installed) | Validate upstream JSON and tool input | Already the project schema library; import `zod/v4` |
| `vitest` | `^5.1.2` (installed; 50 tests green at baseline, 2.4 s full run) | Unit and e2e | Project standard |
| `@modelcontextprotocol/client` | `^2.4.0` (installed) | e2e client | Already used in `test/e2e/stdio.test.ts` |

### Supporting (dev-time data sources, not installed)

| Source | Version | Purpose | Notes |
|--------|---------|---------|-------|
| SIX ISO 4217 list one (XML) | published 2026-09-17 | Current numeric, alpha, minor units | Free of charge, no explicit licence (see A1) |
| SIX ISO 4217 list three (XML) | published 2026-01-01 | Recently withdrawn currencies (BGN, HRK, SLL...) | Same |
| `jleclanche/python-iso18245` CSVs | commit 2025-09-03, MIT | ISO 18245 MCC descriptions and ranges | Data origin is ISO text (see A2) |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| SIX list one + three | `datasets/currency-codes` (CSV mirror of SIX, PDDL on the maintainers' selection) | Its own datapackage says: "No licence was found for the underlying ISO 4217 lists; their reuse terms are unclear." So it gives no better legal footing than SIX directly. Useful only as a cross-check |
| SIX | Unicode CLDR `supplementalData.xml` numeric codes | CLDR lacks SVC, XAD, XCG, ZWG, SLE, BYN numerics (checked) and its `digits` differ from ISO. Cross-check only |
| ISO 18245 list from python-iso18245 | USDA MCC list, Visa/Mastercard/Amex guides, Stripe list | Larger (720 rows) and includes private-use codes, but each is a brand/government document with its own terms; none is permissively licensed data. Not worth the extra legal surface for Phase 2 |
| `Intl.NumberFormat` for exponents | vendored ISO exponents | **Use the vendored table.** 16 currencies disagree (see Pitfall 4) |

**Installation:** none.

**Version verification:** Registry checks are not applicable (no packages added). Node versions were checked by running the official `node:22-slim` (v22.23.5), `node:24-slim` (v24.23.0) Docker images and the local Node 26.13.1. [VERIFIED: docker run output]

## Package Legitimacy Audit

No external packages are installed by this phase, so no `package-legitimacy check` was run. The generator scripts use only Node built-ins and read files that the executor downloads once with `curl` (they are data sources, not code, and are never executed).

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| (none) | — | — | — | — | — | — |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

## Architecture Patterns

### System Architecture Diagram

```
Claude (MCP client)
   |  tools/call get_currency_rates {pairs?: ["USD/UAH","EUR"]}
   v
serveStdio -> McpServer (SDK validates input against zod schema: array max 20, string max 16)
   |
   v
defineTool catch-all (src/tools/define-tool.ts)  ----- any throw ---> toToolError() -> static text, isError:true
   |
   v
get_currency_rates.run(args, deps)                      (src/tools/get-currency-rates.ts, thin)
   |  1. parsePairRequests(args.pairs) -> [{base, quote}] | default set      (src/domain/rates.ts, pure)
   |  2. result = await deps.rates.getRates()
   |  3. filterRates(result.rates, requests) -> {found[], notFound[]}        (pure)
   |  4. formatRatesText(found, notFound, result, now) -> one text block      (pure; uses domain/currency.ts)
   v
MonobankClient.getRates()                               (src/monobank/client.ts, per process)
   |
   +--> TtlCache.getOrLoad('rates', ttl=300s, loader)   (src/monobank/cache.ts)
   |        fresh hit  ---------------------------------> return {rates, ageSeconds, stale:false}
   |        in-flight  ---> await the same promise -----> (concurrent callers share ONE upstream request)
   |        miss ------> loader():
   |             if now < blockedUntil      -> throw IpBlockedError(remaining)     (no network)
   |             if now < rateLimitedUntil  -> throw RateLimitedError(remaining)   (no network)
   |             http.getJson(endpoint) ----------------> fetch(baseUrl + '/bank/currency', {signal: timeout})
   |                  fetch throws/timeout -> UpstreamError
   |                  403 -> set blockedUntil=now+24h -> IpBlockedError
   |                  429 -> Retry-After digits? clamp : 300 -> set rateLimitedUntil -> RateLimitedError
   |                  5xx / other non-2xx -> UpstreamError
   |                  2xx: text -> JSON.parse (fail => MalformedResponseError) -> zod (fail => MalformedResponseError)
   |             on success cache.set (validated public array only)
   |
   +--> on 429/5xx/network/timeout/403-cooldown failure:
            cache.peek('rates', staleCap=1h) ? return {..., stale:true, notice} : rethrow typed error
```

### Recommended Project Structure

```
scripts/                       # dev only; NOT in package.json "files" (files is ["dist"])
├── generate-currencies.mjs    # SIX list one + three -> src/data/currencies.ts  (tested this session)
└── generate-mcc.mjs           # python-iso18245 CSVs -> src/data/mcc.ts          (tested this session)
src/
├── data/
│   ├── currencies.ts          # GENERATED: CURRENCIES rows {numeric, alpha, exponent, withdrawn}
│   └── mcc.ts                 # GENERATED: MCC_DESCRIPTIONS Map<string,string> + MCC_RANGES
├── domain/                    # pure: no I/O, no SDK, no process.env
│   ├── currency.ts            # describeCurrency(numeric), findCurrencyByAlpha(alpha); Map lookups; never throws
│   ├── mcc.ts                 # describeMcc(code) -> "Groceries and supermarkets" | "MCC 1234"
│   └── rates.ts               # parsePairRequest, DEFAULT_PAIRS, filterRates, formatRatesText, formatRate
├── monobank/
│   ├── endpoints.ts           # ENDPOINTS.currency {path, auth:false, ttlSeconds:300, staleMaxSeconds:3600, forbidden:'ip-block'}, IP_BLOCK_COOLDOWN_SECONDS
│   ├── schemas.ts             # RateEntrySchema, parseRates(unknown) -> Rate[]  (per-entry safeParse)
│   ├── http.ts                # getJson(deps, endpoint) -> unknown | throws typed errors
│   ├── cache.ts               # TtlCache<V> {peek, getOrLoad}
│   └── client.ts              # MonobankClient {getRates()}; owns blockedUntil / rateLimitedUntil
├── errors.ts                  # + RateLimitedError, IpBlockedError, UpstreamError, MalformedResponseError; toToolError maps them
├── limits.ts                  # + currencyRates {requests:1, perSeconds:300}
├── server.ts                  # INSTRUCTIONS updated; registers get_currency_rates
├── index.ts                   # builds MonobankClient(fetch, Date.now, apiBaseUrl ?? default, logger) -> deps.rates
└── tools/
    ├── define-tool.ts         # ToolDeps gains `rates: RatesSource`
    └── get-currency-rates.ts  # defineTool({...})
test/
├── unit/{currency,mcc,rates,cache,http,client,get-currency-rates,errors}.test.ts
├── helpers/{fetch-stub.ts, fake-monobank.ts}
├── fixtures/currency/{rates-ok.json, rates-unknown-code.json, rates-hostile-string.json, rates-wrong-shape.json, forbidden.html, forbidden-plain.txt}
└── e2e/rates.test.ts
```

### Pattern 1: TtlCache with in-flight de-dup (VERIFIED by a scratch vitest run)

**What:** one promise chain per key; the stored promise is the one every caller awaits; the entry is deleted in `finally` inside that same chain; failures are never stored. The clock is injected.
**When to use:** the rates loader now; client-info and statements in Phases 3/4.
**Evidence:** I ran this file with three tests under vitest 5.1.2 in a scratch directory outside the repo: dedupe of two concurrent callers (one `load` call), TTL boundary using a manual clock, failure rejects all joiners and is not cached and raises no `unhandledRejection`, stale cap boundary and a clock that goes backwards. All 3 passed.

```typescript
// src/monobank/cache.ts  (shape verified in scratch; add JSDoc and project lint cleanups)
export interface Cached<V> {
  readonly value: V;
  readonly ageMs: number;
}

export class TtlCache<V> {
  readonly #entries = new Map<string, { value: V; storedAt: number }>();
  readonly #inflight = new Map<string, Promise<V>>();
  readonly #now: () => number;

  constructor(now: () => number) {
    this.#now = now;
  }

  /** Entry no older than maxAgeMs, else undefined. Never throws. */
  peek(key: string, maxAgeMs: number): Cached<V> | undefined {
    const entry = this.#entries.get(key);
    if (entry === undefined) return undefined;
    const ageMs = this.#now() - entry.storedAt;
    return ageMs >= 0 && ageMs < maxAgeMs ? { value: entry.value, ageMs } : undefined;
  }

  async getOrLoad(key: string, ttlMs: number, load: () => Promise<V>): Promise<Cached<V>> {
    const fresh = this.peek(key, ttlMs);
    if (fresh !== undefined) return fresh;
    let pending = this.#inflight.get(key);
    if (pending === undefined) {
      // One promise chain only: the stored promise is the one every caller awaits.
      pending = (async () => {
        try {
          const value = await load();
          this.#entries.set(key, { value, storedAt: this.#now() });
          return value;
        } finally {
          this.#inflight.delete(key);
        }
      })();
      this.#inflight.set(key, pending);
    }
    const value = await pending;
    return { value, ageMs: 0 };
  }
}
```

### Pattern 2: Client policy around the cache

```typescript
// src/monobank/client.ts (sketch; names are suggestions)
async getRates(): Promise<RatesResult> {
  const ep = ENDPOINTS.currency;
  try {
    const hit = await this.#cache.getOrLoad('rates', ep.ttlSeconds * 1000, () => this.#loadRates());
    return { rates: hit.value, ageSeconds: Math.floor(hit.ageMs / 1000), stale: false };
  } catch (err) {
    // Stale fallback only for the failures D-14 names, plus the local cooldowns.
    if (err instanceof RateLimitedError || err instanceof IpBlockedError || err instanceof UpstreamError) {
      const old = this.#cache.peek('rates', ep.staleMaxSeconds * 1000);
      if (old !== undefined) {
        return { rates: old.value, ageSeconds: Math.floor(old.ageMs / 1000), stale: true, notice: noticeFor(err) };
      }
    }
    throw err;
  }
}

async #loadRates(): Promise<Rate[]> {
  const t = this.#now();
  if (t < this.#blockedUntil) throw new IpBlockedError(Math.ceil((this.#blockedUntil - t) / 1000));
  if (t < this.#rateLimitedUntil) throw new RateLimitedError(Math.ceil((this.#rateLimitedUntil - t) / 1000));
  try {
    return parseRates(await getJson(this.#http, ENDPOINTS.currency));
  } catch (err) {
    if (err instanceof IpBlockedError) this.#blockedUntil = this.#now() + IP_BLOCK_COOLDOWN_SECONDS * 1000;
    if (err instanceof RateLimitedError) this.#rateLimitedUntil = this.#now() + err.retryAfterSeconds * 1000;
    throw err;
  }
}
```

Key points: (a) the stale value is never written back to the cache as fresh; (b) the stale fallback runs in each caller's `catch`, so all joiners of a failed in-flight request get the same answer; (c) all cooldown checks sit inside the loader, so a fresh cache hit still short-circuits first; (d) a `MalformedResponseError` is **not** stale-served (D-14 lists 429, 5xx, network only; a bad shape means we cannot trust the pipeline), flag as a decision in Open Question 2.

### Pattern 3: Text-first HTTP mapping (D-09)

```typescript
// src/monobank/http.ts (sketch)
export interface HttpDeps {
  fetch: typeof fetch;
  baseUrl: string;      // 'https://api.monobank.ua' or the test override
  timeoutMs: number;    // default 10_000; tests pass ~20 ms (see Pitfall 3)
  userAgent: string;    // 'monobank-mcp/<version>'
}

export async function getJson(deps: HttpDeps, ep: Endpoint): Promise<unknown> {
  let res: Response;
  let text: string;
  try {
    // Never add X-Token when ep.auth === false.
    res = await deps.fetch(joinUrl(deps.baseUrl, ep.path), {
      method: 'GET',
      headers: { Accept: 'application/json', 'User-Agent': deps.userAgent },
      signal: AbortSignal.timeout(deps.timeoutMs),
    });
    text = await readTextCapped(res, MAX_BODY_BYTES); // body read is covered by the same signal
  } catch {
    throw new UpstreamError('network'); // fetch rejection, abort, timeout: never forward err.message
  }
  if (res.status === 403) throw new IpBlockedError(IP_BLOCK_COOLDOWN_SECONDS); // before any JSON.parse
  if (res.status === 429) throw new RateLimitedError(parseRetryAfter(res.headers.get('retry-after'), ep.minIntervalSeconds));
  if (res.status >= 500) throw new UpstreamError('server', res.status);
  if (!res.ok) throw new UpstreamError('status', res.status);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new MalformedResponseError();
  }
}
```

`joinUrl`: trim trailing slashes from `baseUrl` and concatenate `path` (do not use `new URL(path, base)`; verified it drops a base path prefix: `new URL('/bank/currency','http://127.0.0.1:5000/prefix').href` is `http://127.0.0.1:5000/bank/currency`).

### Pattern 4: `Retry-After` parsing (D-11)

Accept only `^\d{1,6}$` (delta-seconds); anything else (an HTTP-date, junk, negative, empty, huge) falls back to the endpoint interval (300 s for rates). Clamp the result to `[1, 3600]` so a hostile or odd value cannot set a day-long local cooldown or a 0-second hot loop. Do not echo the raw header into any message.

### Pattern 5: Pair parsing and filtering (D-01, D-02)

- Entry normalisation: trim, upper-case, split a single entry on `[,;\s]+` (models sometimes send `"USD/UAH, EUR"` as one string), then split each token on `/`, `-` or `_`. One part = base with quote UAH (980). Two parts = base/quote. Each part is a 3-letter alpha (looked up in `findCurrencyByAlpha`) or a 3-digit numeric. Anything else becomes a "not found" entry (cap its echoed text at 16 chars and strip non-printable characters).
- Match on numeric codes against the upstream array. `UAH/USD` (reverse) is not present upstream; report it as not found with a hint that pairs are quoted as base/quote like `USD/UAH`. Do no arithmetic to invert it (D-03).
- Default set when `pairs` is omitted or empty: USD/UAH, EUR/UAH, EUR/USD. Verified: these are exactly the three pairs that carry buy+sell in the live response.
- Not-found output (D-02): list the unmatched requests, then the available pairs compactly (`USD/UAH, EUR/UAH, ...`; about 1 KB for 107 pairs), as a normal non-error result.
- Zod input schema recommendation (SDK rejects out-of-range input before the handler, ASVS V5): `z.array(z.string().max(32)).max(20).optional().describe('...')`. Keep D-01's shape; the bounds are an addition that does not change the contract.

### Pattern 6: Output text (D-03), one block

```
Monobank currency rates (public data, no token needed). Fetched 142 s ago from a 5-minute cache.
USD/UAH (US Dollar / Ukrainian Hryvnia): buy 45.04, sell 45.4401, rate time 2026-12-01T10:41:13Z
EUR/UAH (Euro / Ukrainian Hryvnia): buy 48.9, sell 49.4951, rate time 2026-12-02T08:30:06Z
GBP/UAH (British Pound / Ukrainian Hryvnia): cross 59.5615, rate time 2026-12-02T14:56:02Z
Not found: ABC/UAH. Available pairs: USD/UAH, EUR/UAH, ...
```

When stale: prefix `STALE: Monobank could not be reached (reason class); showing rates fetched N s ago. Retry after M s.` Unknown numeric code label: `UNKNOWN(9999)` for both alpha and name.

Rate formatting helper (no arithmetic): `String(n)`; if the result contains `e` (only possible below 1e-6; none seen live, minimum 0.0005), use `n.toFixed(12).replace(/0+$/, '')`.

### Anti-Patterns to Avoid

- **`await res.json()`** anywhere: a 403 body is HTML/plain text and 200 can carry a WAF page. Read text first.
- **Mapping on body text** (e.g. matching "Too many requests"): the official docs say to use the status code.
- **Automatic retry or sleeping inside a tool call** (RELI-03, REQUIREMENTS "Out of Scope").
- **Caching the stale fallback as fresh**, or caching a failure.
- **Throwing `new Error(...)` in `src/tools/`** (lint-banned; typed errors only). The new `src/monobank/` code may construct the typed errors from `errors.ts`.
- **Reading `process.env` outside `config.ts` / `index.ts`** (lint-enforced). The base URL arrives by injection from `index.ts`.
- **Sending `X-Token` to the public endpoint.** Encode `auth: false` in `endpoints.ts` and assert it in an e2e test.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Currency names | a name table | `Intl.DisplayNames(['en'], {type:'currency', fallback:'none'})` | Verified on Node 22.23.5, 24.23.0, 26.13.1: resolves every alpha code except XAD (see Pitfall 5). Fall back to the alpha code when it returns `undefined` |
| Numeric to alpha, exponent | hand-typed 180-row table | the generated `src/data/currencies.ts` | Hand typing is the hallucination vector PITFALLS #14 warns about; the script is deterministic and the test cross-checks it |
| MCC descriptions | hand-typed list | the generated `src/data/mcc.ts` | Same |
| ISO timestamps | manual date math | `new Date(seconds * 1000).toISOString()` after bounding `date` | See Pitfall 7 |
| URL validation of the base override | custom regex | already done by `z.url()` in `config.ts` (verified to accept `http://127.0.0.1:5000`) | Already present |
| Fake HTTP server for e2e | any mocking library | `node:http` `createServer` on port 0 | No dependency; the child process makes a real request |
| Timeout | `setTimeout` race | `AbortSignal.timeout()` | CLAUDE.md |
| Cache | `lru-cache` | the 40-line `TtlCache` above | One key now; STACK.md says a `Map` is enough |

**Key insight:** every "deceptively complex" part here (currency names, exponents, MCC text) is data, and the safe handling is generation from a cited source plus an invariant test, not memory.

## Currency table (Open Item 3 - RESOLVED)

**Source chosen:** SIX Group as the ISO 4217 Maintenance Agency, lists one and three, XML.

- List one XML: `https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml` (200, 47,491 bytes, `<ISO_4217 Pblshd="2026-09-17">`, 280 `<CcyNtry>` blocks of which 178 distinct currencies with a code).
- List three XML (historic denominations): `.../lists/list-three.xml` (200, 30,638 bytes, `Pblshd="2026-01-01"`, 169 historic entries).
- Download page: `https://www.six-group.com/en/products-services/financial-information/market-reference-data/data-standards.html`.
[VERIFIED: downloaded and parsed this session]

**Licence, stated honestly.** The SIX page says only: "We maintain the code lists, update them and make them available online and free of charge." It contains no licence or terms-of-use statement for redistribution. No permissively licensed source for ISO 4217 data exists: the `datasets/currency-codes` mirror (ODC-PDDL on the maintainers' own selection) says verbatim in its `datapackage.json`: "No licence was found for the underlying ISO 4217 lists; their reuse terms are unclear." [VERIFIED: both pages read]. Mitigation recommended: vendor only the three **factual** columns (numeric code, alpha code, minor-unit exponent), not ISO's names or text; cite the source and publication date in the file header. Names come from `Intl.DisplayNames`, which is ICU/CLDR data under its own permissive terms. The residual legal risk is low but non-zero and is recorded as assumption A1 for user confirmation. [ASSUMED: that factual code lists are safe to vendor with attribution]

**Vendoring: generation script, not hand-written.** Commit `scripts/generate-currencies.mjs` and its generated output. The script below was executed in this session against the downloaded files; output was 192 rows (178 current + 14 withdrawn), formatted cleanly with the repo's Prettier config, no duplicate alpha or numeric codes.

```javascript
// scripts/generate-currencies.mjs  (dev only, not shipped; run: node scripts/generate-currencies.mjs list-one.xml list-three.xml > src/data/currencies.ts)
import { readFileSync } from 'node:fs';

const [, , oneFile, threeFile] = process.argv;
if (oneFile === undefined || threeFile === undefined) {
  console.error('usage: generate-currencies.mjs <list-one.xml> <list-three.xml>');
  process.exit(2);
}
const WITHDRAWN_SINCE = '2010-01'; // list three is historic; keep only recent withdrawals

const oneXml = readFileSync(oneFile, 'utf8');
const threeXml = readFileSync(threeFile, 'utf8');

function entries(xml, tag) {
  return [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => {
    const get = (t) => new RegExp(`<${t}>([^<]*)</${t}>`).exec(m[1])?.[1];
    return { alpha: get('Ccy'), num: get('CcyNbr'), minor: get('CcyMnrUnts'), withdrawn: get('WthdrwlDt') };
  });
}

const byNumeric = new Map();
for (const e of entries(oneXml, 'CcyNtry')) {
  if (e.alpha === undefined || e.num === undefined) continue; // "No universal currency" rows
  const row = { numeric: Number(e.num), alpha: e.alpha, exponent: e.minor === 'N.A.' ? null : Number(e.minor), withdrawn: false };
  const prev = byNumeric.get(row.numeric);
  if (prev !== undefined && JSON.stringify(prev) !== JSON.stringify(row)) throw new Error(`conflicting rows for ${row.alpha}`);
  byNumeric.set(row.numeric, row);
}
const latest = new Map();
for (const e of entries(threeXml, 'HstrcCcyNtry')) {
  if (e.alpha === undefined || e.num === undefined || e.withdrawn === undefined) continue;
  const numeric = Number(e.num);
  if (byNumeric.has(numeric) || e.withdrawn < WITHDRAWN_SINCE) continue;
  const prev = latest.get(numeric);
  if (prev === undefined || prev.when < e.withdrawn) {
    latest.set(numeric, { when: e.withdrawn, row: { numeric, alpha: e.alpha, exponent: null, withdrawn: true } });
  }
}
for (const { row } of latest.values()) byNumeric.set(row.numeric, row);

const rows = [...byNumeric.values()].sort((a, b) => a.numeric - b.numeric);
if (new Set(rows.map((r) => r.alpha)).size !== rows.length) throw new Error('duplicate alpha code');
const published = /Pblshd="([^"]+)"/.exec(oneXml)?.[1] ?? 'unknown';
const publishedThree = /Pblshd="([^"]+)"/.exec(threeXml)?.[1] ?? 'unknown';
const body = rows
  .map((r) => `  { numeric: ${r.numeric}, alpha: '${r.alpha}', exponent: ${r.exponent}, withdrawn: ${r.withdrawn} },`)
  .join('\n');
console.log(`// GENERATED by scripts/generate-currencies.mjs. Do not edit by hand.
// Source: ISO 4217 list one (published ${published}) and list three (published ${publishedThree}),
// maintained by SIX Group as the ISO 4217 Maintenance Agency, "free of charge":
// https://www.six-group.com/en/products-services/financial-information/market-reference-data/data-standards.html
// Only factual columns are kept (numeric code, alpha code, minor-unit exponent). Names are NOT stored:
// they come from Intl.DisplayNames. "withdrawn" rows are currencies withdrawn since ${WITHDRAWN_SINCE}
// that Monobank's feed still lists (for example 975 BGN, 191 HRK, 694 SLL); their exponent is unknown (null).
// exponent null = "N.A." in ISO (funds and precious-metal codes) or unknown for withdrawn rows.

export interface CurrencyRow {
  readonly numeric: number;
  readonly alpha: string;
  readonly exponent: number | null;
  readonly withdrawn: boolean;
}

export const CURRENCIES: readonly CurrencyRow[] = [
${body}
];
`);
```

Download commands for the executor (data files only; put them in a throwaway directory, never execute them):

```bash
mkdir -p /tmp/iso && cd /tmp/iso   # or the session scratchpad
curl -sSL -o list-one.xml   https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml
curl -sSL -o list-three.xml https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-three.xml
node /path/to/repo/scripts/generate-currencies.mjs list-one.xml list-three.xml > /path/to/repo/src/data/currencies.ts
npx prettier --write src/data/currencies.ts
```

**Observed table properties (tests should assert invariants, not exact counts, because SIX amends the list):**

- Withdrawn rows in this run: HRK191, EEK233, LVL428, LTL440, MRO478, STD678, SLL694, ZMK894, CUC931, ZWL932, VEF937, BYR974, BGN975, USS998. Exponent for these is `null` (unknown).
- Rows with exponent other than 2: BHD3 IQD3 JOD3 KWD3 LYD3 OMR3 TND3, BIF0 CLP0 DJF0 GNF0 ISK0 JPY0 KMF0 KRW0 PYG0 RWF0 UGX0 UYI0 VND0 VUV0 XAF0 XOF0 XPF0, CLF4 UYW4, and `null` for XBA XBB XBC XBD XAU XDR XAG XPT XTS XPD XUA XSU XXX.
- All 107 numeric codes in the live response are present in the generated table (checked: zero missing). Without the withdrawn rows, 975, 191 and 694 would be missing.
- CLDR cross-check: every SIX numeric matches CLDR's `currencyCodes numeric=` except six codes CLDR does not list (SVC, XAD, XCG, ZWG, SLE, BYN), no disagreements on values. [VERIFIED: compared in this session]

**`Intl.DisplayNames` check (Open Item 3, second half).** Script run against every alpha in the generated table, `fallback: 'none'`:

| Runtime | ICU / CLDR | Unresolved alpha codes | Samples |
|---------|-----------|------------------------|---------|
| Node 22.23.5 (docker `node:22-slim`) | ICU 78.3 / CLDR 48.0 | `XAD` only | `USD` "US Dollar", `UAH` "Ukrainian Hryvnia", `ZWG` "Zimbabwean Gold", `XCG` "Caribbean guilder"; `uk`: "долар США", "українська гривня" |
| Node 24.23.0 (docker `node:24-slim`) | ICU 78.3 / CLDR 48.0 | `XAD` only | same |
| Node 26.13.1 (local) | ICU 79.1 / CLDR 49.0 | `XAD` only | same |

[VERIFIED: docker run and local run of the script]. Consequences for D-05's test: "resolves every alpha code" must allow `XAD` (a code from a recent ISO amendment) or it fails on all three Node lines. Recommended test: every row resolves to a non-empty string **except** an explicit `KNOWN_UNRESOLVED = new Set(['XAD'])`, and `describeCurrency` falls back to the alpha code when `of()` returns `undefined`. Older Node 22.x patch releases with an older ICU were not tested; if CI ever pins an older 22.x, the allowlist may need to grow (A5).

**Lookup design.** Build `Map<number, CurrencyRow>` and `Map<string, CurrencyRow>` once at module load. Use `Map.get`, never object indexing with an untrusted value. `describeCurrency(code: number): { numeric: number; alpha: string; name: string; known: boolean; withdrawn: boolean }` returns `alpha: 'UNKNOWN(1234)'`, `name: 'UNKNOWN(1234)'`, `known: false` for non-integer, negative, NaN or unlisted input; it never throws. Cache `Intl.DisplayNames` per alpha (the constructor is the expensive part; create one instance at module scope).

## MCC table (Open Item 4 - RESOLVED with a licence caveat)

**Source chosen:** `jleclanche/python-iso18245` (MIT licence, verified from its `LICENSE`; last commit 2025-09-03), data files `iso18245/data/iso18245_official_list.csv` (280 rows) and `iso18245_ranges.csv` (18 range rows). [VERIFIED: repository files downloaded and parsed]

- `https://raw.githubusercontent.com/jleclanche/python-iso18245/master/iso18245/data/iso18245_official_list.csv`
- `https://raw.githubusercontent.com/jleclanche/python-iso18245/master/iso18245/data/iso18245_ranges.csv`

**Properties found:** 280 unique 4-digit codes, all ASCII, longest description 153 characters, several quoted fields containing commas (the generator has a minimal quoted-CSV parser). Coverage of commonly seen codes: present: 5411 "Groceries and supermarkets", 5812 "Eating places and restaurants", 5814 "Fast food restaurants", 5499, 4829 "Wire transfers and money orders", 6011 "Financial institutions -- automated cash disbursements", 4111, 4121 "Taxi-cabs and limousines", 5912, 5541, 5542, 4900, 7399, 7011, 4899, 7832. **Absent from the ISO list:** 5815, 5817, 5818 (digital goods), 6538, 6540, and the whole 3000-3999 private-use range (airlines, car rental, lodging brands). These are real card-network codes that Monobank statements can carry, so Phase 4 will meet them. Per D-06 the fallback is `MCC 1234`. Optional enhancement (Claude's discretion): fall back to the ISO *range* description (for example 5815 sits in 5000-5599 "Retail outlets") as `Retail outlets (MCC 5815)`; the ranges are generated in the file for that reason.

**English-only vs Ukrainian: recommend English only.** The only permissively packaged data found is English. No Ukrainian MCC dataset with a clear licence was found. The consuming model translates to the user's language, and `Intl.DisplayNames` gives Ukrainian currency names for free if ever wanted (`uk` locale verified). Revisit only if Phase 4 testing shows users wanting Ukrainian category text. [ASSUMED: that no better-licensed Ukrainian source exists; search was a standard web search only]

**Licence, stated honestly.** The MIT licence covers the repository's code and its compilation. The description text originates in ISO 18245, which is ISO-copyrighted; the repo README does not claim otherwise. Code-to-short-description pairs are widely republished, but this is not a permissive-source guarantee. Recorded as assumption A2 for user confirmation. A lower-risk fallback exists (write short own-wording descriptions from the 18 range names plus the ~30 codes actually seen in Monobank data), at the cost of fidelity.

```javascript
// scripts/generate-mcc.mjs  (dev only; run: node scripts/generate-mcc.mjs official_list.csv ranges.csv > src/data/mcc.ts)
import { readFileSync } from 'node:fs';

const [, , listFile, rangesFile] = process.argv;
if (listFile === undefined || rangesFile === undefined) {
  console.error('usage: generate-mcc.mjs <official_list.csv> <ranges.csv>');
  process.exit(2);
}

// Minimal CSV: fields may be wrapped in double quotes and then contain commas.
function parseCsv(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const fields = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { fields.push(cur); cur = ''; }
      else cur += ch;
    }
    fields.push(cur);
    rows.push(fields);
  }
  return rows.slice(1); // drop header
}

const codes = parseCsv(readFileSync(listFile, 'utf8')).map(([mcc, description]) => {
  if (!/^\d{4}$/.test(mcc) || description === undefined || description.trim() === '') throw new Error(`bad row ${mcc}`);
  return [mcc, description.trim()];
});
const ranges = parseCsv(readFileSync(rangesFile, 'utf8')).map(([start, end, description]) => [Number(start), Number(end), description.trim()]);
if (new Set(codes.map(([c]) => c)).size !== codes.length) throw new Error('duplicate MCC');

const q = (s) => JSON.stringify(s);
console.log(`// GENERATED by scripts/generate-mcc.mjs. Do not edit by hand.
// Source: ISO 18245 code list as transcribed in jleclanche/python-iso18245 (MIT licence),
// files iso18245_official_list.csv and iso18245_ranges.csv. English descriptions only.
// The code descriptions originate in ISO 18245 (copyright ISO); see RESEARCH.md assumption A2.
// Codes outside this list (for example 5815-5818 digital goods, 3000-3999 private-use) are not described.

export const MCC_DESCRIPTIONS: ReadonlyMap<string, string> = new Map([
${codes.map(([c, d]) => `  [${q(c)}, ${q(d)}],`).join('\n')}
]);

export interface MccRange {
  readonly start: number;
  readonly end: number;
  readonly description: string;
}

export const MCC_RANGES: readonly MccRange[] = [
${ranges.map(([s, e, d]) => `  { start: ${s}, end: ${e}, description: ${q(d)} },`).join('\n')}
];
`);
```

This script was also run in this session (output about 17 KB before formatting, Prettier-clean after `prettier --write`). `describeMcc(code: string | number): string` normalises with `String(code).padStart(4, '0')` only for integers 0-9999, looks up the Map, returns `MCC 1234` otherwise (also for NaN, negatives, strings with junk), never throws.

## Runtime State Inventory

Not a rename/refactor/migration phase: omitted. (Greenfield addition of modules; the only existing runtime state is the in-memory process, nothing persisted.)

## Common Pitfalls

### Pitfall 1: Treating the 5-minute sentence as a client rate limit
**What goes wrong:** `limits.ts`/instructions claim a "documented limit of 1 request per 300 s" that the official docs do not state; the model may then tell the user a limit exists that cannot be sourced.
**Why:** CONTEXT D-13/D-17 paraphrase "cached and refreshed at most once per 5 minutes".
**How to avoid:** word it as refresh cadence; keep TTL 300 s; keep the number as data.
**Warning signs:** instructions text says "documented limit" for rates.

### Pitfall 2: `JSON.parse` before the status check
**What goes wrong:** a 403 (HTML or plain text) raises `SyntaxError`, which falls into the catch-all as "internal error", and the IP-block cooldown never starts.
**How to avoid:** read text, branch on `res.status` for 403/429/5xx, only then parse. Fixtures: `forbidden.html` and `forbidden-plain.txt` ("glory to Ukraine!"), both asserting `IpBlockedError`.

### Pitfall 3: Fake timers do not drive `AbortSignal.timeout`
**What goes wrong:** a timeout test written with `vi.useFakeTimers()` + `advanceTimersByTimeAsync` never aborts (or hangs).
**Evidence:** run in this session with vitest 5.1.2 (scratch, Node 26): with fake timers on, `AbortSignal.timeout(30)` still fires in real time (the race was won by the abort, not by a faked `setTimeout(...,1000)`), and `advanceTimersByTimeAsync(10_000)` does not abort `AbortSignal.timeout(5000)`. [VERIFIED: scratch vitest run]
**How to avoid:** inject `timeoutMs` and use a real 10 to 20 ms timeout in the one timeout test, with a stub `fetch` that rejects when `init.signal` aborts. Drive TTL, stale cap and cooldown with an injected manual clock (`let t = 0; const now = () => t`), which needs no fake timers at all. D-18 mentions `vi.useFakeTimers`; the manual clock is stricter and simpler, use fake timers only if some code ends up calling `setTimeout`.

### Pitfall 4: `Intl.NumberFormat` exponents are not ISO 4217 exponents
**What goes wrong:** STACK.md recommends `Intl.NumberFormat(...).resolvedOptions().maximumFractionDigits` for the minor-unit exponent. It disagrees with ISO for 16 currencies. Measured on Node 22.23.5 and 24.23.0 (ISO/Intl): ALL 2/0, MMK 2/0, COP 2/0, HUF 2/0, IDR 2/0, IRR 2/0, IQD 3/0, KPW 2/0, LAK 2/0, LBP 2/0, PKR 2/0, SOS 2/0, SYP 2/0, YER 2/0, MGA 2/0, AFN 2/0 (Node 26 lists the same minus PKR). Monobank amounts for these would be mis-scaled in Phase 3.
**How to avoid:** use the vendored ISO exponent from `src/data/currencies.ts` (D-05 already says the table holds exponents). Flag to Phase 3: the STACK.md "use Intl for exponent" advice should be dropped.

### Pitfall 5: Withdrawn currencies in the live feed, and `XAD`
**What goes wrong:** a table built from the current ISO list alone labels 975 (BGN), 191 (HRK), 694 (SLL) as `UNKNOWN(...)` in real output, and a "every code resolves" test fails on `XAD`.
**How to avoid:** the generator merges recent withdrawn rows; the Intl test allowlists `XAD` and falls back to the alpha code.

### Pitfall 6: 429 without a local cooldown
**What goes wrong:** the model retries the tool; each call re-hits upstream and may extend a block (INSTRUCTIONS already warn "Do not retry in a loop", but the server must enforce it).
**How to avoid:** after a 429 set `rateLimitedUntil = now + retryAfter` and fail fast without a network call until then (still serving a labelled stale value if one exists).

### Pitfall 7: `toISOString()` throws `RangeError` on an absurd `date`
**What goes wrong:** `new Date(1e20 * 1000).toISOString()` throws a built-in `RangeError`, which would land in the catch-all as "Internal error" and hide the real data.
**How to avoid:** in `schemas.ts` bound `date` (`z.number().int().min(0).max(4_102_444_800)`, year 2100) so out-of-range entries fail validation instead.

### Pitfall 8: Hostile or odd upstream values reaching the model
**What goes wrong:** a string in a numeric field (the "hostile string" fixture) being echoed.
**How to avoid:** rate and code fields are zod numbers; output is built only from table lookups and `String(number)`. A string in any field makes that entry invalid; the hostile text can never appear in output. Test: fixture with a prompt-injection string in `rateBuy`; assert output and error text do not contain it.

### Pitfall 9: One bad entry poisoning the whole response
**What goes wrong:** `z.array(RateEntry)` rejects all 107 pairs if one entry is odd (for example a future `rateBuy: 0`).
**How to avoid:** `z.array(z.unknown())` at the top, then `safeParse` each entry; drop invalid ones (log a count to stderr, never the content); if the top level is not an array, or the array is non-empty and **every** entry is invalid, throw `MalformedResponseError`. An empty array is also malformed (the live feed is never empty).

### Pitfall 10: Lint rules that bite new code
`@typescript-eslint/restrict-template-expressions` (strictTypeChecked) rejects numbers in template literals: the existing code uses `String(requests)` (see `src/limits.ts` consumers in `server.ts`). Use `String(n)`. `noUncheckedIndexedAccess` means `arr[0]` is `T | undefined`. `no-console` (only `console.error` allowed) applies to `src/` but not `scripts/*.mjs`. The generated data files must pass `prettier --check` (run `npm run format`). `eslint.config.js` ignores only `dist/ coverage/ node_modules/ .planning/ .claude/`, so `scripts/` is linted with type-checking disabled (`**/*.mjs`).

### Pitfall 11: Where the client is constructed
**What goes wrong:** D-16 says `createServer(deps)` builds the client. `serveStdio` is documented to need a fresh server per connection, and the existing comment in `server.ts` warns the factory may run for a discarded discovery probe. If a future SDK version invoked the factory per request, per-server state (cache, cooldown) would reset on every call and RELI-02/03 would silently fail.
**Measured:** with a counting factory, one session in the legacy era and one in the modern era each called the factory exactly **once** across 2 `tools/list` and 3 `tools/call` requests. [VERIFIED: scratch script against the built `dist/server.js`]
**Recommendation:** construct `MonobankClient` once in `src/index.ts` (the composition root, which already owns `config.apiBaseUrl` and the logger) and pass it in as `deps.rates`. `createServer(deps)` stays side-effect free and tests can hand it a stub. This satisfies D-16's intent (one client, injected) and is robust to a changed factory cadence. See Open Question 3.

### Pitfall 12: Unit-only runs still build `dist/`
`vitest.config.ts` has `globalSetup: ['./test/global-setup.ts']` which runs `npm run build` on every run, so `npx vitest run test/unit` takes about 1.3 s, not instant. Fine, but a type error in `src/` fails even unit-only runs. Measured baseline: unit 40 tests in 1.3 s, full 50 tests in 2.4 s. [VERIFIED: ran in this session]

### Pitfall 13: Existing tests that construct `ToolDeps`
`test/unit/define-tool.test.ts` builds `{ token: CANARY, logError }`. Making `rates` a required `ToolDeps` field breaks its typecheck (`npm run typecheck` includes `test`). Update that helper in the same task that changes `ToolDeps`, with a stub `rates`.

### Pitfall 14: Existing e2e instruction assertions
`test/e2e/stdio.test.ts` asserts the instructions contain `'1 request per 60 seconds'`, `'Documented'`, `'retryAfterSeconds'`. Keep those substrings when adding the rates sentence. It also asserts every tool property has a non-empty `description`: the `pairs` field needs `.describe(...)`.

## Code Examples

### Manual-clock client test (no fake timers, no network)

```typescript
// test/unit/client.test.ts (sketch)
import { describe, expect, it, vi } from 'vitest';

const body = (v: unknown, status = 200, headers?: Record<string, string>) =>
  new Response(typeof v === 'string' ? v : JSON.stringify(v), { status, headers });

function setup(responses: Response[]) {
  let t = 1_000_000;
  const queue = [...responses];
  const fetchStub = vi.fn(async () => queue.shift() ?? body('no more', 500));
  const client = new MonobankClient({ fetch: fetchStub, now: () => t, baseUrl: 'http://x.test', timeoutMs: 20, logger, userAgent: 'test' });
  return { client, fetchStub, advance: (ms: number) => { t += ms; } };
}

it('serves from cache for 300 s then refetches', async () => {
  const { client, fetchStub, advance } = setup([body(ratesOk), body(ratesOk)]);
  await client.getRates();
  advance(299_000);
  await client.getRates();
  expect(fetchStub).toHaveBeenCalledTimes(1);
  advance(1_000);
  await client.getRates();
  expect(fetchStub).toHaveBeenCalledTimes(2);
});

it('403 starts a 24 h cooldown with no further fetch, never retries, text is static', async () => {
  const { client, fetchStub, advance } = setup([body('<html><h1>403 Forbidden</h1></html>', 403)]);
  await expect(client.getRates()).rejects.toBeInstanceOf(IpBlockedError);
  advance(3_600_000);
  await expect(client.getRates()).rejects.toMatchObject({ retryAfterSeconds: 82_800 });
  expect(fetchStub).toHaveBeenCalledTimes(1);
});
```

### Timeout test (real small timeout; the stub honours the signal)

```typescript
it('maps a hung request to UpstreamError via the injected timeout', async () => {
  const hung = vi.fn((_url: unknown, init?: RequestInit) =>
    new Promise<Response>((_res, rej) => {
      init?.signal?.addEventListener('abort', () => { rej(new DOMException('aborted', 'AbortError')); });
    }));
  const client = new MonobankClient({ ...baseDeps, fetch: hung, timeoutMs: 15 });
  await expect(client.getRates()).rejects.toBeInstanceOf(UpstreamError);
});
```

### Fake Monobank server for e2e (`node:http`, port 0, switchable mode)

```typescript
// test/helpers/fake-monobank.ts (sketch)
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';

export type Mode = { status: number; body: string; headers?: Record<string, string> };
export async function startFakeMonobank(initial: Mode) {
  let mode = initial;
  const seen: { url: string; headers: IncomingHttpHeaders }[] = [];
  const server = createServer((req, res) => {
    seen.push({ url: req.url ?? '', headers: req.headers });
    res.writeHead(mode.status, { 'content-type': 'application/json', ...mode.headers });
    res.end(mode.body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${String(port)}`,
    seen,
    setMode: (m: Mode) => { mode = m; },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
```

E2E assertions (spawned `dist/index.js`, `env: { MONOBANK_API_BASE_URL: fake.baseUrl }` and, in one test, `MONOBANK_TOKEN: CANARY`): two consecutive `get_currency_rates` calls produce `fake.seen.length === 1`; no request carried an `x-token` header even with the canary token set; the result text contains `USD/UAH`; a second connection with a 403 HTML mode gives `isError: true`, then a repeat call stays `isError` while `fake.seen.length` is still 1; `assertStdoutIsJsonRpc` still passes via `runRawSession`; the canary never appears in any channel including stderr. Each scenario spawns its own process, so cache and cooldown state are fresh.

### Error text drafts (static; only locally computed numbers are interpolated)

```typescript
// src/errors.ts additions (sketch)
export class RateLimitedError extends Error { readonly retryAfterSeconds: number; constructor(s: number) { super('Monobank rate limit.'); this.name = 'RateLimitedError'; this.retryAfterSeconds = s; } }
export class IpBlockedError   extends Error { readonly retryAfterSeconds: number; constructor(s: number) { super('Monobank IP block cooldown.'); this.name = 'IpBlockedError'; this.retryAfterSeconds = s; } }
export class UpstreamError    extends Error { readonly kind: 'server' | 'network' | 'status'; readonly status: number | undefined; constructor(kind: 'server' | 'network' | 'status', status?: number) { super('Monobank upstream failure.'); this.name = 'UpstreamError'; this.kind = kind; this.status = status; } }
export class MalformedResponseError extends Error { constructor() { super('Malformed Monobank response.'); this.name = 'MalformedResponseError'; } }

// toToolError:
// RateLimitedError  -> `Monobank is rate limiting requests (HTTP 429). retryAfterSeconds: ${String(e.retryAfterSeconds)}. Do not retry before then and never in a loop; tell the user or answer from earlier results.`
// IpBlockedError    -> `Monobank has blocked this machine's IP address (HTTP 403), which usually lasts about a day. This server will not call Monobank again for ${String(e.retryAfterSeconds)} seconds (retryAfterSeconds). Do not retry; tell the user.`
// UpstreamError     -> `Monobank's API is unavailable right now (${e.kind === 'network' ? 'network error or timeout' : `HTTP ${String(e.status)}`}). Try again in a minute; do not retry in a loop.`
// MalformedResponseError -> `Monobank returned a response this server could not understand. Details are in the server's stderr log. Try again later.`
```

Tests assert each text with `not.toContain` of the hostile marker and the canary, and that `message` strings are constants (no interpolation of `err.message`).

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `currency-codes` / `merchant-category-codes` packages | vendored generated tables | CLAUDE.md decision | zero deps, cited source |
| `Intl` for minor-unit exponent | ISO 4217 exponent from the vendored table | this research | avoids 16 mis-scaled currencies |
| Mocking HTTP with msw/nock | injected `fetch` for units, `node:http` fake server for e2e | CLAUDE.md | no dependency |

**Deprecated/outdated:** `https://api.monobank.ua/docs/swagger.json` (403 AccessDenied; the spec is only embedded in the page). The community-docs and PITFALLS advice of "one bounded retry for the public currency call" is superseded by D-09 and RELI-03 (no automatic retries).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Vendoring only the factual columns (numeric, alpha, exponent) of the SIX ISO 4217 lists with attribution is acceptable; SIX states "free of charge" but publishes no licence, and no permissively licensed ISO 4217 source exists | Currency table | A rights holder objects; mitigation: columns are facts, no ISO text kept, easy to regenerate or replace. **Needs user confirmation** |
| A2 | Vendoring ISO 18245 code-to-description text via the MIT-licensed python-iso18245 repo is acceptable though the descriptions originate in ISO's copyrighted standard | MCC table | Takedown risk on the MCC file; fallback: own-wording descriptions. **Needs user confirmation** |
| A3 | A real 429 on `/bank/currency` returns status 429 with an optional digits-only `Retry-After` and a JSON `{errorDescription}` body or an arbitrary body; code branches on status only | 429/403 section | Low: handled by status-only mapping and a 300 s default |
| A4 | 24 h is the right IP-block cooldown (community-reported, not bank-documented) | 429/403 section | Cooldown too long (rates unavailable until restart; state is in memory so a server restart clears it) or too short (extra blocked calls) |
| A5 | Older Node 22.x patch releases resolve the same names via `Intl.DisplayNames` (only 22.23.5, 24.23.0, 26.13.1 were tested; all ICU 78/79) | Currency table | The "resolves every code" test fails on an old 22.x; widen the allowlist or restrict the test to the codes seen in Monobank data |
| A6 | A third-party claim (Jentic) that currency is limited to about 1 request per minute globally is wrong or irrelevant; the official text is a 5-minute refresh cadence | Live contract | If a stricter real limit exists, 300 s TTL still satisfies it |
| A7 | No better-licensed Ukrainian MCC dataset exists (standard web search only) | MCC table | Missed a source; English-only remains acceptable |
| A8 | Treating `date` > year 2100 as invalid never drops legitimate data | Pitfall 7 | A real entry dropped; very unlikely |

## Open Questions (RESOLVED)

> Resolved by the orchestrator under `--auto`: the researcher's recommendation is adopted for every item below, and each is repeated as a locked planning decision in the planner prompt. Items 1-6 below carry inline RESOLVED notes.

1. **Stale data while an IP block is active (D-14 vs success criterion 5).**
   - Known: D-14 ends "An IP-block cooldown never serves stale data silently: it labels it." Success criterion 5 says later calls "fail fast with how long to wait".
   - Unclear: whether a stale (within 1 h) value should be returned during cooldown, or the error always.
   - Recommendation: return the labelled stale value (it states the cooldown remaining) when one exists within the 1 h cap, else throw `IpBlockedError`. Both paths state the seconds to wait, and tests must cover both. Planner should confirm; the alternative (always throw) is simpler and also meets criterion 5.
   - **RESOLVED:** adopt the recommendation (labelled stale value within 1 h, else `IpBlockedError`).

2. **Should a `MalformedResponseError` serve stale data?**
   - Known: D-14 lists 429, 5xx, network only.
   - Recommendation: no (keep D-14 literal); a changed shape is a signal to surface, not hide.
   - **RESOLVED:** no stale serving for `MalformedResponseError`.

3. **Construct `MonobankClient` in `createServer` (D-16 literal) or in `index.ts`?**
   - Known: measured once-per-session factory calls in both eras; the factory comment says probes are possible.
   - Recommendation: `index.ts` builds it and injects `deps.rates`; `createServer(deps)` stays side-effect free. Same intent as D-16, more robust, and `createServer` tests need no client.
   - **RESOLVED:** `index.ts` builds the client and injects `deps.rates`.

4. **Support an "all pairs" request?**
   - D-01 defines only the default set and filters. 107 pairs is about 8 to 9 KB of text (roughly 3k tokens).
   - Recommendation (Claude's discretion): treat `pairs: ["ALL"]` (case-insensitive) as the full list; mention it in the field description and in the not-found guidance. Skip if the planner wants the contract minimal.
   - **RESOLVED:** support `pairs: ["ALL"]` (case-insensitive) and document it in the field description.

5. **Include the ISO range-level fallback for MCC (`Retail outlets (MCC 5815)`) or only `MCC 5815`?**
   - D-06 says `MCC 1234`. Range fallback is more useful for Phase 4 categories; the ranges are already generated. Recommendation: implement the range fallback only if Phase 4 asks; keep Phase 2 to D-06 exactly and keep `MCC_RANGES` exported but unused.
   - **RESOLVED:** Phase 2 implements D-06 exactly (`MCC 1234` fallback).

6. **Honest `User-Agent` and `Accept` headers.** Verified accepted by the live endpoint. Recommend sending `User-Agent: monobank-mcp/<version>`; version must come from a constant (not `process.env`); `SERVER_VERSION` in `server.ts` already equals `package.json` version and is test-enforced.
   - **RESOLVED:** send `User-Agent: monobank-mcp/<SERVER_VERSION>`.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | everything | ✓ | 26.13.1 local (engines `>=22`) | CI matrix 22 and 24 |
| npm / npx | scripts, tests | ✓ | with Node | — |
| vitest | tests | ✓ | 5.1.2 | — |
| Docker | optional Node 22/24 checks | ✓ | images `node:22-slim` (v22.23.5), `node:24-slim` (v24.23.0) pulled | `npx`-style node version managers are not installed locally |
| Network to `api.monobank.ua` | live verification only; **tests never need it** | ✓ (2 calls made) | HTTP 200 | tests use stubs and a local fake server |
| Network to six-group.com and raw.githubusercontent.com | one-time table generation | ✓ | HTTP 200 | executor can paste downloaded files; generated files are committed so CI needs no network |
| jq / curl / python3 | optional | ✓ | — | — |

**Missing dependencies with no fallback:** none.
**Missing dependencies with fallback:** none.

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | vitest 5.1.2 (`@vitest/coverage-v8` 5.1.2 installed) |
| Config file | `/Users/eduardbateiko/Projects/monobank-mcp/vitest.config.ts` (`include: ['test/**/*.test.ts']`, `globalSetup: ['./test/global-setup.ts']` which runs `npm run build`, `testTimeout: 15_000`) |
| Quick run command | `npx vitest run test/unit` (about 1.3 s including the build) |
| Full suite command | `npm run typecheck && npm run lint && npm run format:check && npm test` (`npm test` is `vitest run`; baseline 50 tests, about 2.4 s) |

### Phase Requirements to Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| TOOL-01 | Default pairs, `USD/UAH`/`EUR`/numeric filters, reverse and unknown pair reported not found (non-error), output shape with names, buy/sell vs cross, ISO date, cache age note | unit | `npx vitest run test/unit/rates.test.ts test/unit/get-currency-rates.test.ts` | ❌ Wave 0 |
| TOOL-01 | Built server returns rates over stdio with no token; tools/list shows `get_currency_rates` with `readOnlyHint` and described `pairs` | e2e | `npx vitest run test/e2e/rates.test.ts` | ❌ Wave 0 |
| TOOL-01 | No `X-Token` header ever sent to `/bank/currency`, even with a canary token set | e2e (fake server records headers) | `npx vitest run test/e2e/rates.test.ts -t "no x-token"` | ❌ Wave 0 |
| NORM-02 | Table invariants: unique numeric and alpha, `^[A-Z]{3}$`, 980/840/978 map to UAH/USD/EUR with exponent 2, 392 JPY exponent 0, 975/191/694 present and `withdrawn`, every numeric from `test/fixtures/currency/rates-ok.json` resolves | unit | `npx vitest run test/unit/currency.test.ts` | ❌ Wave 0 |
| NORM-02 | `Intl.DisplayNames` resolves every alpha except an explicit `XAD` allowlist; fallback to alpha code | unit | `npx vitest run test/unit/currency.test.ts -t "DisplayNames"` | ❌ Wave 0 |
| NORM-02 | `describeCurrency` never throws and returns `UNKNOWN(1234)` for unknown, NaN, negative, float, `__proto__`-style input | unit | `npx vitest run test/unit/currency.test.ts -t "fallback"` | ❌ Wave 0 |
| NORM-02 | `describeMcc`: 5411/5812/4829 resolve, 5815 and `abc` and NaN give `MCC ...` fallback, never throws | unit | `npx vitest run test/unit/mcc.test.ts` | ❌ Wave 0 |
| RELI-02 | TTL boundary at 299.999 s and 300 s via manual clock; concurrent calls produce one `fetch`; failure not cached; in-flight cleared; no unhandled rejection | unit | `npx vitest run test/unit/cache.test.ts test/unit/client.test.ts` | ❌ Wave 0 |
| RELI-02 | Stale served only within 1 h and labelled with age; beyond that the static error | unit | `npx vitest run test/unit/client.test.ts -t "stale"` | ❌ Wave 0 |
| RELI-02 | Two tool calls through the built server hit the fake upstream once | e2e | `npx vitest run test/e2e/rates.test.ts -t "cache"` | ❌ Wave 0 |
| RELI-03 | 403 (HTML and plain-text bodies) gives `IpBlockedError`, sets a 24 h cooldown, no fetch during cooldown, remaining time reported and decreasing with the clock, no retry | unit | `npx vitest run test/unit/client.test.ts -t "403"` | ❌ Wave 0 |
| RELI-03 | Built server: 403 then repeat call is `isError` and the fake server saw exactly 1 request | e2e | `npx vitest run test/e2e/rates.test.ts -t "403"` | ❌ Wave 0 |
| RELI-04 | 429 with `Retry-After: 42`, without it, with junk/HTTP-date/negative/huge values (default 300 s, clamped); 429 sets a local cooldown | unit | `npx vitest run test/unit/http.test.ts -t "429"` | ❌ Wave 0 |
| RELI-04 | 5xx, network rejection, timeout (real 15 ms), 4xx other, 200 with non-JSON, 200 with wrong shape, hostile string in a field: each maps to the right typed error | unit | `npx vitest run test/unit/http.test.ts test/unit/schemas.test.ts` | ❌ Wave 0 |
| RELI-04 | `toToolError` texts are static: contain `retryAfterSeconds`, never contain the hostile marker, canary, response body or stack; `isError: true` through `toToolHandler` | unit | `npx vitest run test/unit/errors.test.ts test/unit/get-currency-rates.test.ts` | ✅ errors.test.ts exists (extend); get-currency-rates ❌ Wave 0 |
| TEST-01 | Domain and client layers covered with injected fetch and clock and no network: a guard that makes the global `fetch` throw during unit tests, plus coverage on the new modules | unit | `npx vitest run test/unit --coverage --coverage.include='src/domain/**' --coverage.include='src/monobank/**'` (verify flag syntax at Wave 0; threshold optional) | ❌ Wave 0 |
| (regression) | Existing 50 tests incl. canary and stdout purity still pass | e2e | `npm test` | ✅ |

### Sampling Rate

- **Per task commit:** `npx vitest run test/unit` plus `npm run typecheck`
- **Per wave merge:** `npm run typecheck && npm run lint && npm run format:check && npm test`
- **Phase gate:** full suite green before `/gsd-verify-work`, plus one manual check that the generated tables carry the source header and the live feed's 107 codes all resolve (scratch script or a test using `rates-ok.json`)

### Wave 0 Gaps

- [ ] `test/unit/{currency,mcc,rates,cache,http,schemas,client,get-currency-rates}.test.ts`: new files covering the rows above; extend `test/unit/errors.test.ts`
- [ ] `test/helpers/fetch-stub.ts` (builds `Response` stubs, records calls) and `test/helpers/fake-monobank.ts` (node:http server, switchable mode, records request headers)
- [ ] `test/fixtures/currency/`: `rates-ok.json`, `rates-unknown-code.json`, `rates-hostile-string.json`, `rates-wrong-shape.json` (object instead of array), `forbidden.html`, `forbidden-plain.txt`
- [ ] `test/e2e/rates.test.ts` (new file rather than growing `stdio.test.ts`)
- [ ] `scripts/generate-currencies.mjs`, `scripts/generate-mcc.mjs` and the generated `src/data/*.ts` (data must exist before the table tests can pass)
- [ ] Update `test/unit/define-tool.test.ts` for the new required `ToolDeps.rates`
- [ ] No framework install needed (vitest and coverage-v8 already present)

## Security Domain

`security_enforcement` is enabled (absent = enabled, `security_asvs_level: 1`).

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no (public endpoint; no token used in this phase) | enforce `auth: false` means no `X-Token` is attached; e2e asserts it |
| V3 Session Management | no | — |
| V4 Access Control | no (single local user, read-only) | `readOnlyHint` already hard-wired |
| V5 Input Validation | yes | zod: `pairs` array bounded (`max(20)`, strings `max(32)`), tokens normalised, unknown tokens echoed capped and stripped; upstream JSON validated by zod with bounded numbers |
| V6 Cryptography | no | TLS is Node's default for `https://api.monobank.ua`; no custom crypto |
| V7 Errors and Logging | yes | static error texts only; log names and counts, never bodies or headers; redaction already in `logger.ts`; stderr only |
| V8 Data Protection | yes (light) | cache holds only the public rates array (D-15); nothing persisted |
| V12/V13 API and Web Services | yes (client side) | timeout, body-size cap, status-based mapping, no redirects followed blindly (see below) |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Prompt injection via upstream text (a field containing instructions) | Tampering | numeric-only schema; output built only from table lookups and `String(number)`; fixture test with an injection string in a field |
| Raw upstream body or header leaking to the model (HTML 403 page, `errorDescription`) | Information disclosure | map by status; typed errors with constant messages; `defineTool` logs only `err.name` |
| Retry loop or hammering leading to an IP block | Denial of service | no auto retries, local 403/429 cooldowns, in-flight de-dup, 300 s TTL |
| Oversized or endless response body | DoS | `readTextCapped(res, 1 MiB)` (stream and abort over the cap) plus the abort timeout; the rates payload is about 8.5 KB |
| Token sent to the wrong host via `MONOBANK_API_BASE_URL` override | Information disclosure | Phase 2 sends no token at all; keep the rule "public endpoint never attaches `X-Token`"; Phase 3 should document the override as test-only and log a stderr warning when it is set |
| Environment/Config logging | Information disclosure | `Config` already masks the token via `toJSON`/inspect; client logger takes strings only |
| Redirect to another host (3xx) | Spoofing | `fetch` follows redirects by default; set `redirect: 'error'` (or `'manual'` and map 3xx to `UpstreamError`) since the API never redirects; low cost, removes a class of surprises |

## Sources

### Primary (HIGH confidence)
- `https://api.monobank.ua/docs/` (the page's embedded OpenAPI document, `info.version "v250818"`, extracted from `__redoc_state`): `/bank/currency` description, `CurrencyInfo` and `Error` schemas, client-info and statement limit sentences
- `https://monobank.ua/api-docs/monobank/publichni-dani/get--bank--currency`: same description, only a 200 response documented
- Live calls to `https://api.monobank.ua/bank/currency` (2 calls, 2026-12-02): shape, size, headers, codes
- `https://www.six-group.com/.../list-one.xml` and `list-three.xml` (downloaded, parsed) and the SIX data-standards page (quote: "make them available online and free of charge")
- `https://raw.githubusercontent.com/jleclanche/python-iso18245/master/LICENSE` and the data CSVs (downloaded, parsed)
- Local runs: vitest 5.1.2 scratch tests (cache pattern, `AbortSignal.timeout` under fake timers), Docker `node:22-slim` and `node:24-slim` (`Intl.DisplayNames`), counting `serveStdio` factory script, baseline `npx vitest run`
- Repo files read this session: `src/errors.ts`, `src/config.ts`, `src/limits.ts`, `src/server.ts`, `src/index.ts`, `src/logger.ts`, `src/tools/define-tool.ts`, `src/tools/register.ts`, `src/tools/get-client-info.ts`, `test/helpers/spawn.ts`, `test/helpers/json-rpc.ts`, `test/e2e/stdio.test.ts`, `test/unit/define-tool.test.ts`, `vitest.config.ts`, `eslint.config.js`, `package.json`, `tsconfig.json`, `tsconfig.build.json`, `.prettierrc`

### Secondary (MEDIUM confidence)
- `https://github.com/andrew-demb/monobank-api-community-docs` README, Troubleshooting 1 (403, AWS, 24 h, HTML and plain-text bodies): community, not the bank
- `https://vitest.dev/api/vi.html` (what fake timers wrap; `AbortSignal.timeout` not mentioned, confirmed empirically)
- `https://github.com/datasets/currency-codes` `datapackage.json` (licence statement about unclear ISO reuse terms)
- Unicode CLDR `supplementalData.xml` (cross-check only)

### Tertiary (LOW confidence)
- Search snippets: the providers docs site listing 429 "Too many requests" for statement; Jentic's third-party rate-limit summary (A6); 1b.app forum thread about an IP blacklist; PyPI `monobankua` client notes. Used only as context, never as a requirement source.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH, no new packages, everything verified in the repo
- Architecture: HIGH for cache, http, client policy (pattern executed), MEDIUM for stale-on-cooldown semantics (Open Question 1)
- Endpoint contract: HIGH (official spec plus two live calls)
- 403 behaviour: MEDIUM (community source); 429 and `Retry-After`: LOW (unobserved)
- Tables: HIGH for data correctness (cross-checked with CLDR and the live feed), MEDIUM for licensing (A1, A2)
- Pitfalls: HIGH (most were reproduced locally)

**Research date:** 2026-12-02
**Valid until:** 2026-12-30 for the contract and tables (SIX amends the ISO list a few times a year; regenerate if a new `Pblshd` date appears); re-check 403/429 behaviour whenever a real block is observed
