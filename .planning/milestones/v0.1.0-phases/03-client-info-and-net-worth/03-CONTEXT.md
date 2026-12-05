# Phase 3: Client Info and Net Worth - Context

**Gathered:** 2026-12-02
**Status:** Ready for planning

<domain>
## Phase Boundary

A user can ask Claude about their accounts and jars, and for their total net worth in UAH, with exact money values and a limiter that protects the 1-request-per-60-seconds quota. This is the first phase that sends the personal token and handles personal financial data. It builds the real `get_client_info` tool (replacing the Phase 1 stub), a new `get_net_worth` tool, the token-bearing request path, the local rate limiter, integer minor-unit money handling and the default PII omission. It makes no statement request (statements are Phase 4).

Requirements: TOOL-02, TOOL-05, NORM-01, NORM-04, RELI-01, SEC-02.

</domain>

<decisions>
## Implementation Decisions

All decisions were auto-selected (`--auto`) from the recommended defaults in `.planning/research/`, the project CLAUDE.md, the Phase 1 and Phase 2 CONTEXT files and the Phase 2 security audit (`02-SECURITY.md` follow-ups). Each is logged as `[auto] Area: choice`.

### Token-bearing request path (carry-over F4, F3, T-02-10)
- **D-01:** [auto] `getJson` sends the `X-Token` header only when the endpoint declares `auth: true`, and never otherwise. The token is held by the client (injected from `index.ts`, never read from the environment elsewhere) and is not part of the shared `HttpDeps` used by the public endpoint. The Phase 2 test "no X-Token on `/bank/currency`" must keep passing, and a new test asserts the header is present on client-info and equals the configured token, while the token never appears in any output.
- **D-02:** [auto] `MONOBANK_API_BASE_URL` validation is tightened in `config.ts`: only `https:` is accepted, plus `http:` for loopback hosts (`localhost`, `127.0.0.1`, `[::1]`) so the test fake server still works. Any other scheme (`file:`, `javascript:`, `data:`, plain `http:` to a remote host) is an `EnvValidationError` that names the variable only.
- **D-03:** [auto] When `MONOBANK_API_BASE_URL` is set, `index.ts` logs one stderr warning at startup (without the URL value if it could embed credentials; the host alone is fine). This closes the Phase 2 carry-over T-02-10. Because the token is sent to that host, the warning says so plainly.
- **D-04:** [auto] Redirects stay `redirect: 'error'` for token-bearing requests. A token must never follow a redirect.

### Tools
- **D-05:** [auto] `get_client_info` becomes real (same name as the Phase 1 stub, so nothing is renamed). Input stays `z.object({ refresh: z.boolean().optional().describe(...) })`. `refresh: true` asks for fresh data but never overrides the limiter: inside the 60 s window it returns the cached result labelled with its age instead of an error. The description states the documented limit and "do not retry in a loop".
- **D-06:** [auto] New tool `get_net_worth` (TOOL-05). Input is `z.object({ includeJars: z.boolean().optional().describe(...) })`, default `true`. It uses cached client info plus cached rates and never calls the statement endpoint. Both tools set `readOnlyHint: true` through the existing `registerTool` seam, and both are token-gated: without `MONOBANK_TOKEN` they return the existing actionable `ConfigError` (rates keeps working without a token).
- **D-07:** [auto] Output is one text block per tool built from structured data, like Phase 2, grouped per currency and readable at a glance. No `structuredContent` in this phase.

### Money (NORM-01, NORM-04)
- **D-08:** [auto] All balance math uses integers (minor units). Each amount is emitted as a decimal string (`amount`) plus the integer `minor` value and the alpha currency code. Division by 100 and floating-point formatting are forbidden. The exponent comes from the vendored ISO 4217 table (`describeCurrency`), per the PROJECT.md Key Decisions row, never from `Intl.NumberFormat`. An unknown currency code is shown as `UNKNOWN(n)` with the minor units only, never guessed to have 2 decimals.
- **D-09:** [auto] Aggregates are per currency only. Nothing is summed across currencies unless it goes through an explicit conversion (net worth), and the conversion is labelled.
- **D-10:** [auto] Credit accounts: `ownFunds = balance - creditLimit` when `creditLimit > 0`, with `balance`, `creditLimit` and `ownFunds` all emitted separately, and the output says that `balance` includes the credit limit. This semantics is flagged `[verify]` in research and needs real data, so the code and the tool description call it "documented" and the verification note records it as unconfirmed. Credit limits are never counted as own funds in net worth.
- **D-11:** [auto] `cashbackType` is shown as given (`None`, `UAH`, `Miles`). Cashback is never added to balances and `Miles` is never formatted as a currency.

### Net worth (TOOL-05)
- **D-12:** [auto] Net worth is the sum of own funds across accounts and jars (jars optional via `includeJars`), grouped by currency into subtotals, then converted to UAH with the cached public rates. UAH balances are not converted. Conversion rule for a foreign currency X: use `rateBuy` of the X/UAH pair when present (the rate the bank pays for X), else `rateCross` when present, else the currency is listed under "not converted" and excluded from the total. Never invert or chain a rate without saying so. The output states which rate was used for each currency and the rate time.
- **D-13:** [auto] The conversion is deterministic integer math (BigInt or scaled integers) with one documented rounding rule applied once per currency subtotal (round half away from zero to the minor unit of UAH). No float arithmetic.
- **D-14:** [auto] If rates are unavailable (error or stale beyond the cap), the tool still returns the per-currency subtotals with a clear line that the UAH total could not be computed and why, as a normal (non-error) result. If client info itself cannot be obtained, the tool returns the static error.

### Default PII omission (SEC-02)
- **D-15:** [auto] Fields omitted from all output by default: `iban`, `maskedPan`, `sendId`, `clientId`, TIN (`taxId` or equivalent) and `webHookUrl`. The client `name` and `permissions` are omitted too. There is no argument, env var or option to reveal them in this phase (nothing the model can ask for), which also removes a prompt-injection lever. If the owner wants an opt-in later, it is a deliberate new decision. — **Reversibility:** reversible while unpublished; adding an opt-in later is additive.
- **D-16:** [auto] The account and jar `id` (opaque identifiers) are kept, because Phase 4 statements need them. They are not on the SEC-02 list. Parsing uses a zod schema that picks only the fields the tool needs, so omitted fields are dropped at the boundary and cannot leak through a later code path.
- **D-17:** [auto] Free-text fields that reach the model (jar title and description, any account `type` string) go through a small shared `sanitizeText` helper in the domain layer: strip control and bidi characters, collapse whitespace, cap length (80 characters). This is the foundation for SEC-03 in Phase 4, which reuses it for statement text. Add a hostile-title fixture.

### Rate limiter and cache (RELI-01)
- **D-18:** [auto] A local limiter `src/monobank/rate-limiter.ts` enforces a per-endpoint minimum interval from `endpoints.ts` data (client-info: 60 s). It uses the injected clock, never sleeps and never queues. A call that cannot be served from cache and would break the interval fails fast with `RateLimitedError` carrying `retryAfterSeconds`. The limiter is keyed by a bucket name (default one bucket per endpoint), so Phase 4 can share a bucket with a one-line change if live verification shows the 60 s limit is shared across endpoints. The budget lives as data, not env, to keep the env surface small.
- **D-19:** [auto] Client info is cached in memory with a 60 s TTL and in-flight de-duplication (reusing `TtlCache`), so `get_client_info` and `get_net_worth` share one upstream call. A stale value up to 15 minutes old may be served, labelled with its age, when upstream returns 429, 5xx or a network error. It is never served for a malformed response and never for an auth error. Personal data is held in process memory only and never written to disk or logs.
- **D-20:** [auto] The limiter stamps the attempt time when a request starts (success or failure), so a failing upstream cannot be hammered. A 429 from upstream sets a local cooldown from `Retry-After` (bounded, as in Phase 2) and later calls fail fast, with the stale fallback from D-19 where allowed.

### Errors (RELI-01, security)
- **D-21:** [auto] New static error texts in `errors.ts` for personal endpoints. A 403 whose body is JSON (Monobank's `errorDescription` shape) is an `AuthError`: "the token was rejected, check `MONOBANK_TOKEN`" with the fix, no cooldown beyond the limiter. A 403 whose body is not JSON is the IP-block case (the same `IpBlockedError` and 24 h cooldown as Phase 2). The branch uses status plus "is the body JSON" only, never the body text, and nothing from the body is forwarded. Live bodies are unverified, so these are labelled as such in the code comments and the verification note.
- **D-22:** [auto] Every error and log line remains token-free: the canary-token suite is extended to cover `get_client_info` and `get_net_worth` on stdout, stderr, results and error text, for success and failure paths.

### Phase 2 follow-ups folded in
- **D-23:** [auto] F1 (security follow-up): add a sane upper bound to the rate fields in `schemas.ts` and fix `formatRate` so extreme values print correctly. Net worth now does arithmetic with rates, so this moves from "nice to have" to required here.
- **D-24:** [auto] F2: `scripts/generate-currencies.mjs` validates `^[A-Z]{3}$` and `^\d{3}$` (and `JSON.stringify`s the strings) before writing the data file, matching the MCC generator. The committed output must not change.
- **D-25:** [auto] Update the server `instructions`, `limits.ts` and the tool descriptions: client info is limited to 1 request per 60 s (documented), net worth needs no statement, a rate-limit error carries `retryAfterSeconds` and must not be retried in a loop. Wording stays "documented limit" where unverified.

### Tests
- **D-26:** [auto] Unit tests with the injected `fetch` and clock cover: limiter boundary (59.999 s and 60 s), cache TTL and in-flight de-dup shared by both tools, stale rules, 429, 5xx, non-JSON and malformed bodies, both 403 shapes, header presence only on authenticated endpoints, token absent from every output, per-currency grouping, credit-card own funds, jars, exponent-0 and 3-digit currencies, unknown currency code, hostile jar title, integer-only conversion with an explicit rounding case, "not converted" currency, and rates-unavailable net worth. No test uses the network (the Phase 2 guard stays).
- **D-27:** [auto] Fixtures under `test/fixtures/client-info/`: normal multi-currency (UAH, USD, EUR), credit card, jar with goal, hostile text, an account with an unknown currency code, malformed shape, 429 body, 403 JSON, 403 HTML. Extend the e2e suite against the local fake Monobank server: both tools over stdio with a token, both without a token, the limiter fail-fast path, and stdout staying JSON-RPC only.
- **D-28:** [auto] The Phase 1 stub tests for `get_client_info` (the "not implemented yet" path) are updated or removed as the stub is replaced. The canary and stdout-purity tests must keep passing.

### Live verification (cannot be automated)
- **D-29:** [auto] The real 429 and 403 bodies, `Retry-After`, whether the 60 s limit is per endpoint or per token, and the credit-card `balance` semantics can only be confirmed with a real token. The plans must not block on them. Phase 3 ships with the behaviour documented as unverified, plus one optional manual spike task that the user can run with their own token (a single `get_client_info` call, never looped) and a place to record the result. Do not request or handle the user's token in the chat.

### Claude's Discretion
- File layout inside `src/monobank/` and `src/domain/` (for example `money.ts`, `client-info.ts`, `net-worth.ts`), output wording within D-07 to D-14, and log lines (redaction rules apply).
- The exact upper bound for rates in D-23 and the default stale window details, within D-19.

### Folded Todos
None — no pending todos matched this phase.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project definition
- `.planning/PROJECT.md` — core value, Key Decisions (SDK v2, ISO exponents from the vendored table)
- `.planning/REQUIREMENTS.md` — TOOL-02, TOOL-05, NORM-01, NORM-04, RELI-01, SEC-02
- `.planning/ROADMAP.md` §"Phase 3: Client Info and Net Worth" — goal and five success criteria
- `.planning/STATE.md` — Blockers/Concerns for Phase 3 (60 s limit scope, credit-card semantics)
- `.claude/CLAUDE.md` — Technology Stack, "What NOT to Use" (note: its `Intl.NumberFormat` exponent row is superseded by the PROJECT.md decision)

### Prior phases
- `.planning/phases/01-walking-skeleton-and-handshake/01-CONTEXT.md` — SDK seam, `defineTool` chokepoint, env-only token, redaction, canary test
- `.planning/phases/02-currency-rates-end-to-end/02-CONTEXT.md` and `02-SECURITY.md` — client, cache, cooldown design, and follow-ups F1 to F4
- `.planning/phases/02-currency-rates-end-to-end/02-COVERAGE.md` — the "Carry-over to Phase 3" section
- `.planning/phases/02-currency-rates-end-to-end/02-VERIFICATION.md` — what Phase 2 proved and what stayed manual

### Research
- `.planning/research/PITFALLS.md` — pitfall 8 (hold, cashback, balance, creditLimit), pitfalls 3, 4, 5, 7 (limits, IP block, money), data-minimization notes
- `.planning/research/ARCHITECTURE.md` — layers, error mapping, composition root
- `.planning/research/FEATURES.md` — client-info fields and net-worth behaviour

### Code seams this phase extends
- `src/monobank/{endpoints,http,client,cache,schemas}.ts`, `src/errors.ts`, `src/config.ts`, `src/limits.ts`, `src/server.ts`, `src/index.ts`, `src/tools/{define-tool,get-client-info,get-currency-rates,register}.ts`, `src/domain/{currency,rates}.ts`, `test/helpers/{fetch-stub,fake-monobank}.ts`, `test/setup/no-network.ts`

### External
- https://api.monobank.ua/docs/ — `/personal/client-info` response shape (`clientId`, `name`, `webHookUrl`, `permissions`, `accounts[]` with `id`, `sendId`, `balance`, `creditLimit`, `type`, `currencyCode`, `cashbackType`, `maskedPan`, `iban`, and `jars[]` with `id`, `sendId`, `title`, `description`, `currencyCode`, `balance`, `goal`) and the documented 1-per-60-seconds limit. The researcher must read it and record verified field names, optionality and the limit text.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `TtlCache` (`src/monobank/cache.ts`): TTL plus in-flight de-duplication with an injected clock. Reuse for client info.
- `getJson` and the typed errors (`src/monobank/http.ts`, `src/errors.ts`): text-first status mapping, 1 MiB body cap, `redirect: 'error'`, no retries. Extend with the token header and the personal-endpoint error cases.
- `ENDPOINTS` data table (`src/monobank/endpoints.ts`): already has `auth` and `forbidden: 'ip-block' | 'auth'` fields that the Phase 2 client does not use yet.
- `describeCurrency` (`src/domain/currency.ts`): vendored ISO 4217 table with exponents and the `UNKNOWN(n)` fallback.
- `defineTool` / `registerTool` (`src/tools/`): single error chokepoint and hard-wired `readOnlyHint`.
- `test/helpers/fake-monobank.ts`, `fetch-stub.ts`, `test/setup/no-network.ts`: the fake upstream, response stubs and the no-network guard.

### Established Patterns
- SDK imports only in `src/index.ts`, `src/server.ts`, `src/tools/register.ts`. `process.env` only in `config.ts` and `index.ts`. ESLint forbids built-in `Error` constructors in `src/tools/`. No `console.log`. Relative imports use `.js`.
- Static LLM-visible error text from `toToolError`, with only locally computed numbers interpolated.
- The client is built once in `src/index.ts` and injected as deps. `createServer(deps)` stays side-effect free.
- Executors run in a git worktree without `node_modules`, so plans say to run `npm ci` first.

### Integration Points
- `src/index.ts` passes the token and base URL into a client that now also serves personal endpoints. `src/server.ts` registers `get_client_info` (real) and `get_net_worth`. `src/tools/get-client-info.ts` replaces the stub body.

</code_context>

<specifics>
## Specific Ideas

- The first useful asks are "what are my balances?" and "what's my net worth in hryvnia?". Output should answer the first in one short grouped block and make clear which numbers are own funds versus credit.
- Make the "cached, age N s" and "limit reached, retry in N s" cases visible, so the model can explain a delay instead of retrying.
- Never put the user's real token in a plan, fixture, log or chat. The fake-server tests use a made-up canary value.

</specifics>

<deferred>
## Deferred Ideas

- Statements, `hold` handling, the statement limiter and date ranges — Phase 4.
- `convert_currency`, spending summaries, MCC grouping — later phases.
- An opt-in to reveal PII fields (IBAN, masked PAN and so on) — not in this phase; a deliberate future decision if ever wanted.
- Webhook management (setting `webHookUrl`) — out of scope: the server is read-only.
- Inspector CLI smoke in CI, packed-tarball check and the full fixture set — Phase 5.
- Live confirmation of 429 and 403 bodies, the shared-versus-per-endpoint 60 s limit and credit-card balance semantics — an optional manual spike with the user's own token, recorded when done.

</deferred>

---

*Phase: 3-Client Info and Net Worth*
*Context gathered: 2026-12-02*
