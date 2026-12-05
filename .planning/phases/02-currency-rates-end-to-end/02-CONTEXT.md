# Phase 2: Currency Rates End to End - Context

**Gathered:** 2026-12-02
**Status:** Ready for planning

<domain>
## Phase Boundary

A user can ask Claude for current Monobank currency rates with no token set and get readable, cached results. This phase builds the first real tool, `get_currency_rates`, and the API-client layer it needs: HTTP wrapper, TTL cache with in-flight de-duplication, and static error mapping with a 403 cooldown. It also adds the ISO 4217 currency table (and the MCC table that NORM-02 names) as non-throwing lookups. It makes no token-requiring call (client info is Phase 3, statements Phase 4).

Requirements: TOOL-01, NORM-02, RELI-02, RELI-03, RELI-04, TEST-01.

</domain>

<decisions>
## Implementation Decisions

All decisions were auto-selected (`--auto`) from the recommended defaults in `.planning/research/`, the project CLAUDE.md and the Phase 1 CONTEXT. Each is logged as `[auto] Area: choice`.

### Tool shape
- **D-01:** [auto] Tool name `get_currency_rates`. Input is `z.object({ pairs: z.array(z.string()).optional().describe(...) })`, where each entry is a pair such as `USD/UAH` or `EUR`. A bare code means that currency against UAH. Omitting `pairs` returns the default set (USD/UAH, EUR/UAH, EUR/USD) rather than the full 100+ list. The description states that rates are public, need no token and are cached. — **Reversibility:** costly once published (renaming or reshaping an input schema breaks users' prompts), so settle it here and treat it as a published contract from Phase 6.
- **D-02:** [auto] An unknown or unsupported pair filter returns a normal (non-error) result that lists the pairs that were not found, plus the available pairs for guidance. A pair that does not exist upstream is not a failure of the tool.
- **D-03:** [auto] Output is one text block built from structured data: for each pair, alpha codes, currency names, and `buy`/`sell` when present or `cross` otherwise, plus the upstream `date` as an ISO UTC timestamp and a short "cached, age N s" note. Rate values stay decimal strings from the upstream numbers. No arithmetic on them.
- **D-04:** [auto] The tool needs no token and must work with `MONOBANK_TOKEN` unset (FOUND-03 policy still applies to token-gated tools only). It sets `readOnlyHint: true` through the existing `registerTool` seam.

### Currency lookup (NORM-02)
- **D-05:** [auto] Vendored `src/data/currencies.ts` holds the ISO 4217 numeric-to-alpha table with minor-unit exponents. Names come from `Intl.DisplayNames`. A unit test checks that `Intl.DisplayNames` resolves every alpha code. The lookup never throws: an unknown numeric code returns a fallback label `UNKNOWN(1234)`. Table source and licence are for the researcher to pick, and must be cited in the file header.
- **D-06:** [auto] `src/data/mcc.ts` and its non-throwing `describeMcc(code)` (fallback `MCC 1234`) are built in this phase because NORM-02 names MCC. Nothing in Phase 2 calls it. Phase 4 consumes it. The researcher picks the permissively licensed source and the English-only vs Ukrainian-description question.

### HTTP and API client (RELI-04)
- **D-07:** [auto] `src/monobank/` holds `endpoints.ts` (path, TTL and limit as data), `http.ts`, `cache.ts`, `schemas.ts` and `client.ts`. Domain code stays pure (no I/O, no SDK). `MonobankClient` takes `fetch`, a clock (`now`) and the base URL by injection, so tests need no network (TEST-01).
- **D-08:** [auto] Base URL defaults to `https://api.monobank.ua`. `MONOBANK_API_BASE_URL` (already validated in `config.ts`) overrides it for tests, and `index.ts` passes it through. No other env reads are added.
- **D-09:** [auto] `http.ts` reads `res.text()` first, then tries `JSON.parse`, then validates with zod. It maps by status code, never by body text. It uses `AbortSignal.timeout()` (default 10 s). It makes no automatic retries for any endpoint.
- **D-10:** [auto] Error taxonomy additions in `errors.ts` with static text only: `RateLimitedError` (429, carries `retryAfterSeconds`), `IpBlockedError` (403 cooldown), `UpstreamError` (5xx and network failure), `MalformedResponseError` (non-JSON or schema mismatch). Each maps in `toToolError` to one fixed actionable sentence. No upstream body, header value or stack ever reaches the model, and the Phase 1 `defineTool` catch-all stays the last line of defence.
- **D-11:** [auto] 429 uses `Retry-After` when present and numeric, else the documented endpoint interval, and the result states the seconds to wait. The live 429 and 403 bodies are unverified, so the code branches only on status code and treats any extra detail as unavailable.
- **D-12:** [auto] A 403 on the public currency endpoint is treated as an IP block: enter a local cooldown (default 24 h as data in `endpoints.ts`), make no call during it, and fail fast with the remaining time. Cooldown state lives in the client instance (in memory), per process.

### Cache (RELI-02)
- **D-13:** [auto] `cache.ts` is a `Map` with expiry and an in-flight promise map keyed by request key. Concurrent calls share one upstream request. A failed request is not cached, and the in-flight entry is cleared in a `finally`. Currency rates use a TTL of 300 s, held as data in `endpoints.ts`, because `/bank/currency` is documented as 1 request per 300 s.
- **D-14:** [auto] When the cache is expired and upstream fails with 429, 5xx or a network error, the last good value is served as stale only if it is younger than a fixed stale cap (1 h), and the output is labelled with its age. Beyond that, the tool returns the static error. An IP-block cooldown never serves stale data silently: it labels it.
- **D-15:** [auto] The cache stores only the validated public rates array. Nothing token-bearing or personal is ever cached in this phase.

### Wiring and documentation
- **D-16:** [auto] `createServer(deps)` builds one `MonobankClient` per server instance and registers `get_currency_rates` next to the existing `get_client_info` stub. `ToolDeps` grows a `rates` dependency, and tool logic receives it by injection.
- **D-17:** [auto] The server `instructions` and `limits.ts` are updated with a documented `/bank/currency` limit (1 request per 300 s, TTL 300 s) and the "no token needed for rates" fact. Wording stays "documented limit" until a live check confirms it (D-14 of Phase 1).

### Tests (TEST-01)
- **D-18:** [auto] Unit tests with `vi.useFakeTimers` and a stub `fetch` returning `new Response(body, { status })` cover: the cache TTL and in-flight de-duplication, 429 with and without `Retry-After`, 5xx, non-JSON body, malformed JSON shape, 403 cooldown and fail-fast, the unknown-code fallback, and pair filtering. Fixtures live under `test/fixtures/` and include a real-shaped rates response, a cross-only pair, an unknown code, an HTML 403 page and a hostile string in a field.
- **D-19:** [auto] Extend the existing e2e suite: with a local fake Monobank HTTP server on `MONOBANK_API_BASE_URL`, the built `dist/index.js` returns rates over stdio with no token, and stdout stays clean JSON-RPC. The canary-token test keeps passing.

### Claude's Discretion
- Exact file layout inside `src/monobank/` and `src/domain/`, and exact output wording, within D-03 and D-10.
- The default-pair set beyond USD/UAH and EUR/UAH.
- The stderr log lines for cache hits, misses and cooldown (redaction rules from Phase 1 apply).

### Folded Todos
None — no pending todos matched this phase.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project definition
- `.planning/PROJECT.md` — core value, Key Decisions (SDK v2 confirmed)
- `.planning/REQUIREMENTS.md` — TOOL-01, NORM-02, RELI-02, RELI-03, RELI-04, TEST-01
- `.planning/ROADMAP.md` §"Phase 2: Currency Rates End to End" — goal and six success criteria
- `.planning/STATE.md` — current position and the Phase 2 concern about live 429/403 bodies
- `.claude/CLAUDE.md` — Technology Stack, "What NOT to Use", Testing table

### Prior phase
- `.planning/phases/01-walking-skeleton-and-handshake/01-CONTEXT.md` — D-02 SDK seam, D-07 `defineTool` chokepoint, D-10 env-only config, D-11 redaction
- `.planning/phases/01-walking-skeleton-and-handshake/SPIKE.md` — SDK v2 verdict and real-client versions
- `src/tools/define-tool.ts`, `src/tools/register.ts`, `src/errors.ts`, `src/config.ts`, `src/limits.ts`, `src/server.ts` — the seams this phase extends

### Research
- `.planning/research/ARCHITECTURE.md` — layer layout (`src/monobank/*`, `src/domain/*`), error mapping table
- `.planning/research/PITFALLS.md` — pitfalls 4 and 5 (IP block, retry loops), 14 (currency and MCC tables), 16 and 18 (cache, in-flight)
- `.planning/research/STACK.md` — fetch injection, `Intl.NumberFormat`/`Intl.DisplayNames` use, testing approach

### External
- https://api.monobank.ua/docs/ — the `/bank/currency` endpoint shape (`currencyCodeA`, `currencyCodeB`, `date`, `rateBuy`, `rateSell`, `rateCross`). The researcher must read it and record the verified limit and field shapes.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/tools/define-tool.ts`: `defineTool` and `toToolHandler` give the single error chokepoint. `get_currency_rates` plugs into it unchanged.
- `src/tools/register.ts`: `registerTool` hard-wires `readOnlyHint: true`.
- `src/errors.ts`: `toToolError` is the one source of LLM-visible error text. New error classes extend it.
- `src/config.ts`: `loadConfig` already validates `MONOBANK_API_BASE_URL`; `apiBaseUrl` is unused so far.
- `src/limits.ts`: `DOCUMENTED_LIMITS` is the data home for limits.
- `test/helpers/spawn.ts` and `json-rpc.ts`: e2e helpers for the built server.

### Established Patterns
- SDK imports only in `src/index.ts`, `src/server.ts` and `src/tools/register.ts`. ESLint forbids built-in `Error` constructors in `src/tools/`.
- Only `src/config.ts` and `src/index.ts` read `process.env`. stdout is protocol-only, logging goes through the stderr logger.
- Tests are vitest with the built `dist/` as the e2e target. Unit tests live in `test/unit/`.

### Integration Points
- `src/server.ts` `createServer(deps)` gains the client and registers the new tool. `src/index.ts` passes `apiBaseUrl` into the deps.

</code_context>

<specifics>
## Specific Ideas

- The first useful ask is "what is the dollar rate?", so the default (no `pairs`) must answer that in one short block, not dump every currency.
- Cache age and cooldown time should be visible in the output so the model can tell the user why a number may be a few minutes old.

</specifics>

<deferred>
## Deferred Ideas

- Client info, jars and net worth — Phase 3. Statements and the rate limiter for them — Phase 4.
- `convert_currency` — a later phase, once rates are reliable.
- Inspector CLI smoke in CI and the full fixture set (500-item, hold, jar, credit-card) — Phase 5 (TEST-03, TEST-04).
- Verifying the live 429 and 403 bodies, `Retry-After` and the `/bank/currency` interval against the real API — a short spike inside this phase's research or Phase 3.

</deferred>

---

*Phase: 2-Currency Rates End to End*
*Context gathered: 2026-12-02*
