# Phase 3: Client Info and Net Worth - Research

**Researched:** 2026-12-02
**Domain:** Token-bearing Monobank Personal API client, integer money math, local rate limiter, PII-free tool output (TypeScript, Node >=22, MCP SDK v2, zod 4)
**Confidence:** HIGH for the API contract, integer money, limiter and token seams (read and prototyped this session). MEDIUM-LOW for live behaviour that needs a real token (credit-card balance semantics, 403 and 429 bodies, scope of the 60 s limit).

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

All decisions were auto-selected (`--auto`) from the recommended defaults in `.planning/research/`, the project CLAUDE.md, the Phase 1 and Phase 2 CONTEXT files and the Phase 2 security audit (`02-SECURITY.md` follow-ups). Each is logged as `[auto] Area: choice`.

**Token-bearing request path (carry-over F4, F3, T-02-10)**
- **D-01:** [auto] `getJson` sends the `X-Token` header only when the endpoint declares `auth: true`, and never otherwise. The token is held by the client (injected from `index.ts`, never read from the environment elsewhere) and is not part of the shared `HttpDeps` used by the public endpoint. The Phase 2 test "no X-Token on `/bank/currency`" must keep passing, and a new test asserts the header is present on client-info and equals the configured token, while the token never appears in any output.
- **D-02:** [auto] `MONOBANK_API_BASE_URL` validation is tightened in `config.ts`: only `https:` is accepted, plus `http:` for loopback hosts (`localhost`, `127.0.0.1`, `[::1]`) so the test fake server still works. Any other scheme (`file:`, `javascript:`, `data:`, plain `http:` to a remote host) is an `EnvValidationError` that names the variable only.
- **D-03:** [auto] When `MONOBANK_API_BASE_URL` is set, `index.ts` logs one stderr warning at startup (without the URL value if it could embed credentials; the host alone is fine). This closes the Phase 2 carry-over T-02-10. Because the token is sent to that host, the warning says so plainly.
- **D-04:** [auto] Redirects stay `redirect: 'error'` for token-bearing requests. A token must never follow a redirect.

**Tools**
- **D-05:** [auto] `get_client_info` becomes real (same name as the Phase 1 stub, so nothing is renamed). Input stays `z.object({ refresh: z.boolean().optional().describe(...) })`. `refresh: true` asks for fresh data but never overrides the limiter: inside the 60 s window it returns the cached result labelled with its age instead of an error. The description states the documented limit and "do not retry in a loop".
- **D-06:** [auto] New tool `get_net_worth` (TOOL-05). Input is `z.object({ includeJars: z.boolean().optional().describe(...) })`, default `true`. It uses cached client info plus cached rates and never calls the statement endpoint. Both tools set `readOnlyHint: true` through the existing `registerTool` seam, and both are token-gated: without `MONOBANK_TOKEN` they return the existing actionable `ConfigError` (rates keeps working without a token).
- **D-07:** [auto] Output is one text block per tool built from structured data, like Phase 2, grouped per currency and readable at a glance. No `structuredContent` in this phase.

**Money (NORM-01, NORM-04)**
- **D-08:** [auto] All balance math uses integers (minor units). Each amount is emitted as a decimal string (`amount`) plus the integer `minor` value and the alpha currency code. Division by 100 and floating-point formatting are forbidden. The exponent comes from the vendored ISO 4217 table (`describeCurrency`), per the PROJECT.md Key Decisions row, never from `Intl.NumberFormat`. An unknown currency code is shown as `UNKNOWN(n)` with the minor units only, never guessed to have 2 decimals.
- **D-09:** [auto] Aggregates are per currency only. Nothing is summed across currencies unless it goes through an explicit conversion (net worth), and the conversion is labelled.
- **D-10:** [auto] Credit accounts: `ownFunds = balance - creditLimit` when `creditLimit > 0`, with `balance`, `creditLimit` and `ownFunds` all emitted separately, and the output says that `balance` includes the credit limit. This semantics is flagged `[verify]` in research and needs real data, so the code and the tool description call it "documented" and the verification note records it as unconfirmed. Credit limits are never counted as own funds in net worth.
- **D-11:** [auto] `cashbackType` is shown as given (`None`, `UAH`, `Miles`). Cashback is never added to balances and `Miles` is never formatted as a currency.

**Net worth (TOOL-05)**
- **D-12:** [auto] Net worth is the sum of own funds across accounts and jars (jars optional via `includeJars`), grouped by currency into subtotals, then converted to UAH with the cached public rates. UAH balances are not converted. Conversion rule for a foreign currency X: use `rateBuy` of the X/UAH pair when present (the rate the bank pays for X), else `rateCross` when present, else the currency is listed under "not converted" and excluded from the total. Never invert or chain a rate without saying so. The output states which rate was used for each currency and the rate time.
- **D-13:** [auto] The conversion is deterministic integer math (BigInt or scaled integers) with one documented rounding rule applied once per currency subtotal (round half away from zero to the minor unit of UAH). No float arithmetic.
- **D-14:** [auto] If rates are unavailable (error or stale beyond the cap), the tool still returns the per-currency subtotals with a clear line that the UAH total could not be computed and why, as a normal (non-error) result. If client info itself cannot be obtained, the tool returns the static error.

**Default PII omission (SEC-02)**
- **D-15:** [auto] Fields omitted from all output by default: `iban`, `maskedPan`, `sendId`, `clientId`, TIN (`taxId` or equivalent) and `webHookUrl`. The client `name` and `permissions` are omitted too. There is no argument, env var or option to reveal them in this phase (nothing the model can ask for), which also removes a prompt-injection lever. If the owner wants an opt-in later, it is a deliberate new decision. — **Reversibility:** reversible while unpublished; adding an opt-in later is additive.
- **D-16:** [auto] The account and jar `id` (opaque identifiers) are kept, because Phase 4 statements need them. They are not on the SEC-02 list. Parsing uses a zod schema that picks only the fields the tool needs, so omitted fields are dropped at the boundary and cannot leak through a later code path.
- **D-17:** [auto] Free-text fields that reach the model (jar title and description, any account `type` string) go through a small shared `sanitizeText` helper in the domain layer: strip control and bidi characters, collapse whitespace, cap length (80 characters). This is the foundation for SEC-03 in Phase 4, which reuses it for statement text. Add a hostile-title fixture.

**Rate limiter and cache (RELI-01)**
- **D-18:** [auto] A local limiter `src/monobank/rate-limiter.ts` enforces a per-endpoint minimum interval from `endpoints.ts` data (client-info: 60 s). It uses the injected clock, never sleeps and never queues. A call that cannot be served from cache and would break the interval fails fast with `RateLimitedError` carrying `retryAfterSeconds`. The limiter is keyed by a bucket name (default one bucket per endpoint), so Phase 4 can share a bucket with a one-line change if live verification shows the 60 s limit is shared across endpoints. The budget lives as data, not env, to keep the env surface small.
- **D-19:** [auto] Client info is cached in memory with a 60 s TTL and in-flight de-duplication (reusing `TtlCache`), so `get_client_info` and `get_net_worth` share one upstream call. A stale value up to 15 minutes old may be served, labelled with its age, when upstream returns 429, 5xx or a network error. It is never served for a malformed response and never for an auth error. Personal data is held in process memory only and never written to disk or logs.
- **D-20:** [auto] The limiter stamps the attempt time when a request starts (success or failure), so a failing upstream cannot be hammered. A 429 from upstream sets a local cooldown from `Retry-After` (bounded, as in Phase 2) and later calls fail fast, with the stale fallback from D-19 where allowed.

**Errors (RELI-01, security)**
- **D-21:** [auto] New static error texts in `errors.ts` for personal endpoints. A 403 whose body is JSON (Monobank's `errorDescription` shape) is an `AuthError`: "the token was rejected, check `MONOBANK_TOKEN`" with the fix, no cooldown beyond the limiter. A 403 whose body is not JSON is the IP-block case (the same `IpBlockedError` and 24 h cooldown as Phase 2). The branch uses status plus "is the body JSON" only, never the body text, and nothing from the body is forwarded. Live bodies are unverified, so these are labelled as such in the code comments and the verification note.
- **D-22:** [auto] Every error and log line remains token-free: the canary-token suite is extended to cover `get_client_info` and `get_net_worth` on stdout, stderr, results and error text, for success and failure paths.

**Phase 2 follow-ups folded in**
- **D-23:** [auto] F1 (security follow-up): add a sane upper bound to the rate fields in `schemas.ts` and fix `formatRate` so extreme values print correctly. Net worth now does arithmetic with rates, so this moves from "nice to have" to required here.
- **D-24:** [auto] F2: `scripts/generate-currencies.mjs` validates `^[A-Z]{3}$` and `^\d{3}$` (and `JSON.stringify`s the strings) before writing the data file, matching the MCC generator. The committed output must not change.
- **D-25:** [auto] Update the server `instructions`, `limits.ts` and the tool descriptions: client info is limited to 1 request per 60 s (documented), net worth needs no statement, a rate-limit error carries `retryAfterSeconds` and must not be retried in a loop. Wording stays "documented limit" where unverified.

**Tests**
- **D-26:** [auto] Unit tests with the injected `fetch` and clock cover: limiter boundary (59.999 s and 60 s), cache TTL and in-flight de-dup shared by both tools, stale rules, 429, 5xx, non-JSON and malformed bodies, both 403 shapes, header presence only on authenticated endpoints, token absent from every output, per-currency grouping, credit-card own funds, jars, exponent-0 and 3-digit currencies, unknown currency code, hostile jar title, integer-only conversion with an explicit rounding case, "not converted" currency, and rates-unavailable net worth. No test uses the network (the Phase 2 guard stays).
- **D-27:** [auto] Fixtures under `test/fixtures/client-info/`: normal multi-currency (UAH, USD, EUR), credit card, jar with goal, hostile text, an account with an unknown currency code, malformed shape, 429 body, 403 JSON, 403 HTML. Extend the e2e suite against the local fake Monobank server: both tools over stdio with a token, both without a token, the limiter fail-fast path, and stdout staying JSON-RPC only.
- **D-28:** [auto] The Phase 1 stub tests for `get_client_info` (the "not implemented yet" path) are updated or removed as the stub is replaced. The canary and stdout-purity tests must keep passing.

**Live verification (cannot be automated)**
- **D-29:** [auto] The real 429 and 403 bodies, `Retry-After`, whether the 60 s limit is per endpoint or per token, and the credit-card `balance` semantics can only be confirmed with a real token. The plans must not block on them. Phase 3 ships with the behaviour documented as unverified, plus one optional manual spike task that the user can run with their own token (a single `get_client_info` call, never looped) and a place to record the result. Do not request or handle the user's token in the chat.

### Claude's Discretion
- File layout inside `src/monobank/` and `src/domain/` (for example `money.ts`, `client-info.ts`, `net-worth.ts`), output wording within D-07 to D-14, and log lines (redaction rules apply).
- The exact upper bound for rates in D-23 and the default stale window details, within D-19.

### Deferred Ideas (OUT OF SCOPE)
- Statements, `hold` handling, the statement limiter and date ranges — Phase 4.
- `convert_currency`, spending summaries, MCC grouping — later phases.
- An opt-in to reveal PII fields (IBAN, masked PAN and so on) — not in this phase; a deliberate future decision if ever wanted.
- Webhook management (setting `webHookUrl`) — out of scope: the server is read-only.
- Inspector CLI smoke in CI, packed-tarball check and the full fixture set — Phase 5.
- Live confirmation of 429 and 403 bodies, the shared-versus-per-endpoint 60 s limit and credit-card balance semantics — an optional manual spike with the user's own token, recorded when done.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| TOOL-02 | Fetch client info with normalized accounts and jars (decimal balances, currency codes, sensitive fields omitted) | Verified response contract (section "Live API Contract"), parse schema, output layout, `get_client_info` design |
| TOOL-05 | Net worth in UAH from client info plus rates, no statement call | Net-worth algorithm, BigInt conversion pattern with worked outputs, live-feed finding that only USD and EUR have `rateBuy` |
| NORM-01 | Integer minor-unit math; decimal string plus minor | Tested `formatMinor`, `decimalOf`, `convertMinor`; exponent coverage check against the live feed |
| NORM-04 | Aggregates per currency only | Grouping by numeric currency code, conversion only inside net worth and labelled |
| RELI-01 | Local limiter, fail-fast `retryAfterSeconds`, no sleeping | Tested `RateLimiter` + `TtlCache` pattern with injected clock, stamping, cooldown, backwards clock, stale rules |
| SEC-02 | IBAN, masked PAN, `sendId`, `clientId`, TIN, `webHookUrl` omitted by default | Schema-boundary omission (zod strips unknown keys, verified), `managedClients[].tin` finding, leak tests with sentinel values |
</phase_requirements>

## Project Constraints (from .claude/CLAUDE.md)

Treated with the same authority as locked decisions.

- TypeScript on Node.js, official MCP SDK v2 (`@modelcontextprotocol/server`), zod `^4` via `import * as z from 'zod/v4'`. Runtime dependencies stay exactly two (SDK server + zod). **No new package is needed in this phase.**
- Token only from the environment, never written to logs or tool output. API limits respected (429 and IP block).
- stdout is the protocol channel: no `console.log` in `src/` (lint `no-console`, only `console.error`). Logging goes through the stderr logger with token redaction.
- Built-in `fetch` + `AbortSignal.timeout`; no axios/got/undici. `fetch` is injected into the client for tests; no msw.
- Money: integers only, no float division; return decimal strings. (CLAUDE.md says the exponent comes from `Intl.NumberFormat`; that row is **superseded** by PROJECT.md Key Decisions: exponents come from the vendored ISO 4217 table.)
- `readOnlyHint: true` on every tool (hard-wired in `registerTool`).
- No persistence: in-memory TTL cache only. No `pino`/`winston`, no `currency-codes`.
- Relative imports need `.js` extensions (nodenext); `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `strictTypeChecked` lint (use `String(n)` in templates, typed errors in `src/tools/`).
- Executors run in a worktree without `node_modules`: plans say run `npm ci` first.
- GSD workflow enforcement: edits go through GSD commands (the executor handles that).

## Summary

Phase 3 is mostly wiring and correctness work on seams that Phase 2 already built. The verified API contract is small: `GET /personal/client-info` with header `X-Token`, documented "not more often than once per 60 seconds", returning an object whose every field is optional in the official OpenAPI (no `required` arrays anywhere). Money fields are int64 minor units (verified in the spec text). The official spec says nothing about credit-card `balance` semantics and nothing about 403 or 429 for this endpoint, so D-10, D-21 and D-29 correctly stay "unverified"; but **D-10's instruction to call the credit semantics "documented" is wrong** (it is only a community convention, see Flagged Issues).

The risky parts are not the HTTP call but the surrounding correctness: (1) a cross-origin redirect really does forward `X-Token` (probed locally: the `Authorization` header is stripped but `X-Token` arrives at the second origin), so `redirect: 'error'` is load-bearing; (2) the Phase 1 canary e2e test will start talking to the real `api.monobank.ua` with a fake token the moment `get_client_info` is real, unless every token-bearing e2e spawn also sets `MONOBANK_API_BASE_URL` to the fake server; (3) in the live rates feed only USD and EUR carry `rateBuy` against UAH (104 of 106 X/UAH pairs are cross-only), so the D-12 fallback to `rateCross` is the common path for any other currency; (4) `describeCurrency` returns `known: true` with `exponent: null` for withdrawn codes (BGN 975, HRK 191, SLL 694 are in the live feed), which the money code must treat like an unknown currency; (5) with TTL equal to the interval, `refresh: true` can never produce different data from a default call, it only changes the label.

Integer money is solved with about 40 lines of BigInt (exact decimal of the printed rate, one half-away-from-zero division per currency subtotal). The limiter is a 20-line class holding `{stampedAt, until}` per bucket, called from inside the `TtlCache` loader so a fresh cache hit never touches it; the prototype was run with an injected clock through the 59.999 s / 60 s boundary, a failing-upstream stamp, a 429 cooldown, a backwards clock, and concurrent callers.

**Primary recommendation:** Extend `MonobankClient` (do not refactor `getRates`) with a private `#token`, `getClientInfo()` built on a second `TtlCache` plus a new `RateLimiter`, pass the token to `getJson` as a third argument that is attached only when `endpoint.auth` is true, keep money in BigInt end to end, and make every token-bearing e2e test point at the fake server.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Token storage and `X-Token` header | Client layer (`monobank/client.ts`, `http.ts`) | Composition root (`index.ts` injects it) | Only the client sends it; tools and domain never see it except the boolean gate |
| Rate limiting (fail fast) | Client layer (`rate-limiter.ts`) | Endpoint data (`endpoints.ts`) | The limit is per upstream endpoint and must be shared by both tools |
| Caching, in-flight de-dup, stale fallback | Client layer (`TtlCache`) | — | One cached upstream call serves both tools (ARCHITECTURE.md rule) |
| Schema validation and PII omission | Client layer boundary (`schemas.ts`) | Domain (never sees dropped fields) | Omit at the parse boundary so no later code path can leak |
| Minor-unit math, decimal formatting, conversion | Domain (`money.ts`, `net-worth.ts`) | — | Pure, no I/O, fully unit-testable |
| Text sanitising | Domain (`text.ts`) | Reused by Phase 4 | Pure function shared by jar titles now and statement text later |
| Output text building | Domain (`client-info.ts`, `net-worth.ts` formatters) | Tools call them | Same split as `domain/rates.ts` |
| Token gating and arg schemas | Tools (`get-client-info.ts`, `get-net-worth.ts`) | `define-tool.ts` error chokepoint | Static error mapping stays in one place |
| Base URL validation and warning | `config.ts` (validate), `index.ts` (warn) | — | Environment is read only in these two files |

## Live API Contract

Source: the OpenAPI document embedded in `https://api.monobank.ua/docs/` (Redoc state, `info.version` `"v250818"`), fetched and parsed this session (the URL answers 301 to `/docs/index.html`). `/docs/swagger.json` is not available (Phase 2). The newer pages at `monobank.ua/api-docs/monobank/...` only document `/bank/currency`; the personal endpoints are documented only in this embedded spec. [VERIFIED: api.monobank.ua/docs/ embedded OpenAPI v250818, extracted 2026-12-02]

**Path** `GET /personal/client-info` (server `https://api.monobank.ua`). Description, verbatim:
> "Отримання інформації про клієнта та переліку його рахунків і банок. Обмеження на використання функції не частіше ніж 1 раз у 60 секунд."

(Translation: get information about the client and the list of their accounts and jars. Limit: not more often than once per 60 seconds.)

- Parameter: `X-Token` (header, `required: true`, "Token для особистого доступу до API").
- Documented responses: **only `200`** (`UserInfo`). No 401, 403 or 429 is documented for this path. The shared `Error` schema is `{ "errorDescription": string }` with the text "…для автоматичного оброблення потрібно аналізувати HTTP код відповіді (200, 404, 429 та інші)" (for automatic handling analyse the HTTP status code). It is not referenced from any response object. [VERIFIED: embedded OpenAPI v250818]
- The spec contains **no `required` array** for `UserInfo`, the account items or the jar items. Every field is optional by the spec.

**`UserInfo` fields** (all `[VERIFIED: embedded OpenAPI v250818]`):

| Field | Type | Spec description (translated) | Phase 3 use |
|-------|------|-------------------------------|-------------|
| `clientId` | string | client id (same as send.monobank.ua id) | **omit** (SEC-02) |
| `name` | string | client name | **omit** (D-15) |
| `webHookUrl` | string | URL for balance-change events | **omit** (SEC-02) |
| `permissions` | string | one letter per permission, example `"psfj"` | **omit** (D-15) |
| `accounts[]` | array | available accounts | used |
| `jars[]` | array | jars | used |
| `managedClients[]` | array | clients who granted an accountant access to FOP accounts | **never parse** (see below) |

**`accounts[]` item:**

| Field | Type / format | Spec description (translated) | Phase 3 use |
|-------|---------------|-------------------------------|-------------|
| `id` | string | account id | keep (Phase 4 needs it) |
| `sendId` | string | id for `https://send.monobank.ua/{sendId}` | **omit** |
| `balance` | number, `int64` | "Баланс рахунку в мінімальних одиницях валюти (копійках, центах)" = balance in minimal currency units (kopiykas, cents) | used |
| `creditLimit` | number, `int64` | "Кредитний ліміт" = credit limit (nothing else) | used |
| `type` | string enum | account type: `black`, `white`, `platinum`, `iron`, `fop`, `yellow`, `eAid` | used (sanitised, tolerate unknown values) |
| `currencyCode` | number, `int32` | ISO 4217 numeric code | used |
| `cashbackType` | string enum | cashback type: `None`, `UAH`, `Miles` | shown as given |
| `maskedPan` | array (items untyped) | masked card numbers, example `["537541******1234"]` | **omit** |
| `iban` | string | account IBAN | **omit** |

**`jars[]` item:** `id` (string), `sendId` (string, **omit**), `title` (string, "Назва банки"), `description` (string, "Опис банки"), `currencyCode` (number int32), `balance` (number int64, minimal units), `goal` (number int64, "Цільова сума для накопичення в банці в мінімальних одиницях валюти"). No `type` and no `creditLimit`.

**`managedClients[]` item** (a FOP accountant's view of other people's accounts): `clientId`, **`tin`** ("РНОКПП", the taxpayer id), `name`, and `accounts[]` with `id`, `balance`, `creditLimit`, `type` (enum `["fop"]`), `currencyCode`, `iban`. This is where the TIN of SEC-02 actually lives. These accounts belong to other clients: they must never be parsed into the own-funds picture or net worth. Because the schema picks only `accounts` and `jars`, they are dropped at the boundary. Add a fixture with a `managedClients` entry carrying sentinel values and assert it never reaches output. [VERIFIED: embedded OpenAPI v250818]

**Units.** The two descriptions above state minor units for `balance`, `goal` and (by the same shared wording in the statement schema) money in general. `creditLimit`'s own description is just "Кредитний ліміт", so its unit is **inferred, not stated** (it is `int64` with the same example magnitude as `balance`). Treating it as minor units is consistent with every client library surveyed (go-monobank: `Balance int // minimal units (cents)`, `CreditLimit int // Credit limit`). One third-party MCP server (todesstoss) documents amounts as "already divided"; that describes its own wrapper output, not the API. [VERIFIED for balance/goal: embedded spec. ASSUMED for creditLimit unit: consistent inference, A2]

**Credit-card semantics.** The official spec does not say whether `balance` includes `creditLimit`. Community sources agree it does, so own funds = `balance - creditLimit`: the open-source `andriyor/runway-budget` states "Monobank's balance includes the bank's money" and subtracts `creditLimit`; a Telegram alerts gist computes the remainder as `tx.balance - creditLimit`; the Prometheus exporter splits `credit_limit` into its own metric. None of these is Monobank documentation. [CITED: github.com/andriyor/runway-budget, community, MEDIUM-LOW] [ASSUMED: A1]

**Rate-limit scope.** "once per 60 seconds" is attached to the function (`/personal/client-info`) with no statement about per-token versus per-IP versus shared with `/personal/statement`. The statement endpoint carries the same sentence. Unverified, hence D-18's bucket key. [VERIFIED text; scope ASSUMED]

**403 and IP block.** The community docs (andrew-demb/monobank-api-community-docs, README "Troubleshooting 1") say a 403 with an HTML body or the plain text `glory to Ukraine!\nglory to the heroes!` is an AWS block of the sender IP, usually lasting 24 hours after excessive activity, and that neither the bank nor the community can unblock it. Both example bodies are non-JSON, which is the case D-21 maps to `IpBlockedError`. [CITED: github.com/andrew-demb/monobank-api-community-docs README, MEDIUM]

**Bad-token 403 body: unverified.** I found no documentation of what Monobank answers for a wrong `X-Token` on the personal API (the acquiring API documents 403 "Токен невалідний" but that is a different API). I recall `{"errorDescription":"Unknown 'X-Token'"}` from community libraries but could not confirm it from any source this session. [ASSUMED: A3] Treat the JSON-vs-non-JSON discrimination in D-21 as a heuristic. 429 body and `Retry-After` presence for client-info are also undocumented [ASSUMED: A4] (python-monobank only says personal API users may get a "Too Many Requests" error).

## Flagged Issues in CONTEXT.md (research disagrees or adds risk)

| # | Decision | Issue | Recommendation |
|---|----------|-------|----------------|
| F-1 | D-10 | Says to call credit semantics "documented". The official spec documents `creditLimit` only as "Кредитний ліміт". Calling it documented is a false claim in a financial tool. | Wording: "per community convention (not stated in Monobank's official spec) balance includes the credit limit". Never the word "documented" for this. Keep "documented" only for the 60 s limit. |
| F-2 | D-05 | With `ttlSeconds == minIntervalSeconds == 60`, a default call already fetches the moment the window is over. `refresh: true` therefore returns identical data to a default call; it can only change the label. | Keep the argument (published shape), implement as label-only: if `refresh` and the result is cached, add one line "refresh requested; Monobank allows 1 request per 60 s, so this is the cached result from N s ago, a fresh fetch is possible in M s". Describe the argument honestly. Do not raise the TTL (D-19 locks 60 s). |
| F-3 | D-19 | Stale list names 429, 5xx, network only. Phase 2 also serves stale for an IP-block 403 (`reason: 'ip-blocked'`). A local-limiter fail-fast after a failed attempt is a fourth case. | Serve stale (labelled) for: upstream 429, local limiter block, IP block, 5xx, network. Never for `MalformedResponseError` or `AuthError`. This mirrors `getRates`. Flag to the user as a small extension of D-19. |
| F-4 | D-21 | A non-JSON 403 is treated as an IP block with a 24 h in-process cooldown. If a wrong token ever answers non-JSON, the user is told "IP blocked" for 24 h (until restart, since the cooldown is in memory), and the shared `#blockedUntil` would also stop `get_currency_rates`. Unverified either way. | Share `#blockedUntil` across endpoints (the block is per IP) but make the IP-block text say "if you just changed the token, restart the server". Require "JSON **object**" not any JSON. Truncated or unparseable 403 body counts as non-JSON. Add sticky `AuthError` (below). Record the uncertainty in the live-verification note. |
| F-5 | D-18 / errors | `toToolError(RateLimitedError)` says "Monobank is rate limiting requests (HTTP 429)". For a local fail-fast nothing was sent, so that text is false. | Add optional `origin: 'local' | 'upstream'` (default `'upstream'`) to `RateLimitedError`; local text: "This server's own limiter blocked the call (nothing was sent). Documented Monobank limit: 1 request per 60 seconds. retryAfterSeconds: N. Do not call again before then and never in a loop." Existing Phase 2 texts and tests unchanged. |
| F-6 | D-02 | `z.url()` accepts `javascript:`, `file:`, `data:` (probed). Also `http://user:pw@127.0.0.1` parses as loopback with credentials. | Validate with `new URL` (code below); additionally reject any URL carrying credentials, so D-03's "host only" log is always safe. |
| F-7 | D-12 | In the live feed (107 pairs, 2026-12-02) only USD/UAH and EUR/UAH carry `rateBuy`; the other 104 X/UAH pairs are `rateCross` only. `rateCross` is an indicative cross rate, not a rate at which the user can sell. | Keep the D-12 order, but label every cross-rate line "cross rate (indicative, not a buy rate)". |
| F-8 | D-08 | `describeCurrency` returns `known: true` with `exponent: null` for withdrawn codes (975 BGN, 191 HRK, 694 SLL are in the live feed) and funds codes. The rule "unknown code shows UNKNOWN(n)" does not cover them. | Rule: `exponent === null` (known or not) means "minor units only, no decimal amount, never converted". Show the alpha code when known. |
| F-9 | D-28 / e2e | The Phase 1 canary e2e (`test/e2e/stdio.test.ts` lines 214-222 and 243-254) spawns the real server with a canary token and calls `get_client_info` with no `MONOBANK_API_BASE_URL`. After this phase that sends the canary to the real `api.monobank.ua` (a fake token, a real request, possible 403 or IP-block side effects) and the `'not implemented yet'` assertion fails. | Every e2e spawn that sets `MONOBANK_TOKEN` must also set `MONOBANK_API_BASE_URL` to the fake. Add a helper that builds the child env and throws if a token is given without a base URL. |
| F-10 | D-20 | After a bad-token 403 the limiter stamp makes the next call inside 60 s answer "rate limited", hiding the real cause. | Sticky auth failure: remember the last `AuthError` time; inside the interval rethrow `AuthError` without a request. |
| F-11 | REQUIREMENTS | TOOL-02 says "balances in major units ... masked sensitive fields"; SEC-02 and D-15 say omitted. | Decimal string plus minor satisfies "major units"; omission satisfies SEC-02 and is stricter than "masked". Nothing to change; note it in the plan so the verifier does not flag it. |
| F-12 | Multi-process | Claude Desktop and Claude Code each spawn their own server process; the local limiter cannot see the other process. A genuine upstream 429 is still possible. | Keep full 429 handling (D-20). Mention in the tool description that a limit may be shared with other apps using the same token. |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@modelcontextprotocol/server` | `^2.4.0` (installed) | `registerTool` seam | Already wired; Phase 3 adds one tool through `registerTool` |
| `zod` | `^4.6.7` (installed) | Response schema, tool input schemas | `z.int()` rejects floats and anything beyond the safe-integer range (probed: 12.5, 2^53, 1e21, NaN, "5" fail; ±(2^53−1) pass); `z.object` strips unknown keys by default (probed) which is the PII-omission mechanism |
| Node built-ins | Node `>=22` (local v26.13.1) | `fetch`, `AbortSignal.timeout`, `BigInt`, `URL`, `Intl.DisplayNames` | No new dependency. `BigInt` and the Unicode property escapes `\p{Cf}` etc. are available in Node 22 |

### Supporting
None. Phase 3 installs **no** package; runtime dependencies stay exactly two. vitest `5.1.2` (installed) drives all tests. [VERIFIED: package.json read this session; baseline `npx vitest run`: 15 files, 209 tests, green, 2.85 s]

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Hand-written `RateLimiter` (20 lines) | `bottleneck`, `p-throttle`, `limiter` packages | They sleep or queue; D-18 forbids both, and each adds supply-chain surface |
| BigInt conversion | `decimal.js`, `big.js` | A dependency for ~40 lines; CLAUDE.md "two runtime deps only" |
| `refresh` as label-only | Raise TTL above interval so `refresh` has meaning | Contradicts locked D-19; revisit only with the user |

**Installation:** none.

**Version verification:** no package is added. `npm view` checks are not applicable.

## Package Legitimacy Audit

No external packages are installed in this phase (no `package.json` or lockfile change expected). Audit table not required.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| (none) | — | — | — | — | — | — |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none
The plan must state "no `package.json` or `package-lock.json` change" as an acceptance check (as Phase 2 did, T-02-SC).

## Architecture Patterns

### System Architecture Diagram

```
Claude (stdio JSON-RPC)
   │ tools/call get_client_info{refresh?} | get_net_worth{includeJars?}
   ▼
tools/register.ts ──► toToolHandler (defineTool catch-all: any throw -> static text, isError)
   │
   ├─ gate: deps.token === undefined ──► ConfigError ──► CONFIG_ERROR_TEXT (no request, no limiter stamp)
   │
   ▼
ClientInfoSource.getClientInfo()  (MonobankClient, one per process, shared by both tools)
   │
   ├─ TtlCache('client-info', 60 s).getOrLoad ── fresh hit ──► ClientInfoResult{ageSeconds, stale:false}
   │        │ miss / in-flight joins the same promise
   │        ▼
   │   loader:
   │     1. sticky AuthError within interval?  ──► throw AuthError (no request)
   │     2. #blockedUntil (IP block, shared with rates)?  ──► throw IpBlockedError(remaining)
   │     3. RateLimiter.acquire('client-info', 60 s)  ──► throw RateLimitedError(origin local, retryAfterSeconds)
   │     4. getJson(http, ENDPOINTS.clientInfo, token)   ← X-Token added only because endpoint.auth === true
   │          status 403 + JSON object body ─► AuthError;  403 otherwise ─► IpBlockedError(24 h)
   │          429 ─► RateLimitedError(Retry-After, clamped) ─► limiter.cooldown + log
   │          5xx/other/network ─► UpstreamError;  non-JSON/oversize 2xx ─► MalformedResponseError
   │     5. parseClientInfo(body): picks id/balance/creditLimit/currencyCode/type/cashbackType (+jar title/description/goal);
   │          drops everything else (IBAN, maskedPan, sendId, clientId, name, webHookUrl, permissions, managedClients[tin])
   │
   └─ catch (429 | local limiter | IP block | 5xx | network) and peek(≤900 s) exists ──► StaleClientInfo{reason, retryAfterSeconds}
      (never for Malformed, never for Auth; stale value never written back)
   │
   ▼
domain/client-info.ts   group per currency numeric code, ownFunds via BigInt, formatMinor -> text
domain/net-worth.ts     per-currency own-funds subtotals (BigInt) ─► rates.getRates() only if a non-UAH subtotal exists
                        ─► pick rateBuy ► rateCross ► "not converted"; convertMinor once per subtotal; total = Σ UAH minor
   │                      rates unavailable (caught typed errors) ─► subtotals + "UAH total could not be computed" (normal result)
   ▼
single text block ──► toToolHandler ──► {content:[{type:'text',text}]}
```

### Recommended Project Structure
```
src/
├── config.ts                 # MODIFY: base-URL validation (D-02)
├── index.ts                  # MODIFY: pass token to client, base-URL warning (D-03), deps.clientInfo
├── errors.ts                 # MODIFY: AuthError, RateLimitedError origin, toToolError texts
├── limits.ts                 # MODIFY: comment only ("verified against docs v250818 in Phase 3")
├── server.ts                 # MODIFY: register get_net_worth, instructions (D-25)
├── monobank/
│   ├── endpoints.ts          # MODIFY: add clientInfo entry + `bucket` field
│   ├── http.ts               # MODIFY: token arg, 403 split, 401 for auth endpoints
│   ├── rate-limiter.ts       # NEW
│   ├── schemas.ts            # MODIFY: rate bounds (F1); NEW ClientInfoSchema + parseClientInfo
│   └── client.ts             # MODIFY: token option, getClientInfo(), ClientInfoSource
├── domain/
│   ├── money.ts              # NEW: formatMinor, decimalOf, convertMinor, describeAmount
│   ├── text.ts               # NEW: sanitizeText (reused by Phase 4)
│   ├── client-info.ts        # NEW: grouping + formatClientInfoText
│   ├── net-worth.ts          # NEW: computeNetWorth + formatNetWorthText
│   └── rates.ts              # MODIFY: formatRate via decimalOf (F1)
└── tools/
    ├── define-tool.ts        # MODIFY: ToolDeps.clientInfo
    ├── get-client-info.ts    # REPLACE stub body
    └── get-net-worth.ts      # NEW
scripts/generate-currencies.mjs   # MODIFY: validate + JSON.stringify (D-24)
test/ (see Test Plan)
```

### Pattern 1: token attached only for `auth: true` (D-01, F4)
**What:** `HttpDeps` stays token-free. `getJson` takes the token as a separate third argument and adds the header only when the endpoint declares `auth: true`, whatever is passed.
```typescript
// Source: this repo's http.ts (read this session) + the Phase 3 design
export async function getJson(deps: HttpDeps, endpoint: Endpoint, token?: string): Promise<unknown> {
  if (endpoint.auth && token === undefined) throw new ConfigError(); // defence in depth; the tool gate comes first
  const headers: Record<string, string> = { Accept: 'application/json', 'User-Agent': deps.userAgent };
  if (endpoint.auth && token !== undefined) headers['X-Token'] = token; // never for the public endpoint
  // ... fetch(joinUrl(...), { method: 'GET', headers, redirect: 'error', signal: AbortSignal.timeout(deps.timeoutMs) })
}
```
`MonobankClient` holds `readonly #token: string | undefined` (a true `#` field is invisible to `JSON.stringify`, `Object.keys` and `util.inspect`; add a test that stringifying and inspecting the client does not contain the canary). Constructor option `token?: string` is optional so every Phase 2 `new MonobankClient({...})` test is unchanged. In the client: `getJson(this.#http, ENDPOINTS.clientInfo, this.#token)` and for rates `getJson(this.#http, ENDPOINTS.currency)` (no token passed at all).

**Why `redirect: 'error'` is load-bearing (probe, this session):** two local servers on different ports; request with headers `X-Token` and `Authorization`, `redirect: 'follow'`: the second origin received `{"xtoken":"canary-redirect-probe"}` (Authorization was stripped, `X-Token` was **not**). With `redirect: 'error'` the call threw `TypeError` and the second origin saw 0 requests. [VERIFIED: local probe on Node v26.13.1] `getJson` already maps that TypeError to `UpstreamError('network')`. Keep the existing "redirect refused" test and add one asserting a 302 on client-info reaches no second host (the Phase 2 live probe pattern, in a unit test with a fetch stub that records `init.redirect === 'error'`).

### Pattern 2: 403 split and 401 (D-21)
```typescript
// inside getJson, after the body was read with the existing readCappedText
if (res.status === 403) {
  // 'auth' endpoints: a JSON object body is Monobank's own error shape (UNVERIFIED, A3); anything else
  // (HTML, plain text, truncated, empty) is the AWS IP-block page. The body text is never read into a message.
  if (endpoint.forbidden === 'auth' && !body.truncated && isJsonObject(body.text)) throw new AuthError();
  throw new IpBlockedError(IP_BLOCK_COOLDOWN_SECONDS);
}
if (res.status === 401 && endpoint.auth) throw new AuthError(); // cheap hardening, undocumented (A5)

function isJsonObject(text: string): boolean {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}
```
Static `AuthError` text (add to `toToolError`): "Monobank rejected the token (HTTP 403 with a JSON error body). Ask the user to check MONOBANK_TOKEN: it must be a valid personal token from https://api.monobank.ua/ . Do not retry; never ask the user to paste the token into chat." (wording discretionary; no body text). Extend the IP-block text with "If the user just changed the token, restart the server."

### Pattern 3: limiter inside the cache loader (D-18..D-20) — prototype run and passing
```typescript
// src/monobank/rate-limiter.ts. Prototype verified with an injected clock (see "Tested behaviour" below).
import { RateLimitedError } from '../errors.js';

interface Window { readonly stampedAt: number; readonly until: number }

export class RateLimiter {
  readonly #windows = new Map<string, Window>();
  readonly #now: () => number;
  constructor(now: () => number) { this.#now = now; }

  /** Reserve the slot, stamping the ATTEMPT time (success or failure). Throws while the window is open. Never sleeps. */
  acquire(bucket: string, minIntervalMs: number): void {
    const now = this.#now();
    const w = this.#windows.get(bucket);
    // now < stampedAt: the wall clock went backwards. Treat the bucket as free rather than blocking for the jump.
    if (w !== undefined && now >= w.stampedAt && now < w.until) {
      throw new RateLimitedError(Math.ceil((w.until - now) / 1000), 'local');
    }
    this.#windows.set(bucket, { stampedAt: now, until: now + minIntervalMs });
  }

  /** An upstream 429: extend the window to at least now + ms, never shorten it. */
  cooldown(bucket: string, ms: number): void {
    const now = this.#now();
    const w = this.#windows.get(bucket);
    this.#windows.set(bucket, { stampedAt: w?.stampedAt ?? now, until: Math.max(w?.until ?? 0, now + ms) });
  }
}
```
Client loader (order matters):
```typescript
async #loadClientInfo(): Promise<ClientInfo> {
  const endpoint = ENDPOINTS.clientInfo;
  const start = this.#now();
  if (this.#authRejectedAt !== undefined && start - this.#authRejectedAt < endpoint.minIntervalSeconds * 1000) throw new AuthError(); // F-10
  if (start < this.#blockedUntil) throw new IpBlockedError(Math.ceil((this.#blockedUntil - start) / 1000));
  this.#limiter.acquire(endpoint.bucket, endpoint.minIntervalSeconds * 1000);   // stamps now, before the request
  try {
    body = await getJson(this.#http, endpoint, this.#token);
  } catch (err) {
    if (err instanceof RateLimitedError) this.#limiter.cooldown(endpoint.bucket, err.retryAfterSeconds * 1000);
    else if (err instanceof IpBlockedError) this.#blockedUntil = this.#now() + IP_BLOCK_COOLDOWN_SECONDS * 1000;
    else if (err instanceof AuthError) this.#authRejectedAt = this.#now();
    // log: numbers and a reason name only, never the body
    throw err;
  }
  return parseClientInfo(body); // may throw MalformedResponseError; the attempt stays stamped
}
```
`getClientInfo()` mirrors `getRates()`: `cache.getOrLoad('client-info', ttlMs, loader)`; on `RateLimitedError | IpBlockedError | UpstreamError` call `cache.peek('client-info', staleMaxSeconds*1000)`; if present return `{ ..., stale: true, reason, retryAfterSeconds }` (reason mapping as Phase 2: rate-limited / ip-blocked / unavailable); otherwise rethrow. `MalformedResponseError`, `AuthError`, `ConfigError` always rethrow. A stale hit is not written back.

**Tested behaviour** (prototype in the scratchpad, `TtlCache` from the built `dist`, manual clock `t`, TTL 60 000 ms, interval 60 000 ms): 59 999 ms after a success the call is served from cache with `ageMs 59999` and no upstream call; at 60 000 ms the cache is a miss and the limiter allows exactly one new call; after a failed attempt the next call 1 s later throws local `RateLimitedError` with `retryAfterSeconds 59` and makes no upstream call, 1 ms before the window ends it reports `1`, and at the boundary one retry is allowed; `cooldown(600 s)` is respected; a clock moved back by 10 h does not block; two concurrent callers produce one upstream call. [VERIFIED: prototype run this session]

**Why TTL == interval is safe:** the stamp is taken at request start and the cache entry at completion, so after a success the cache stays fresh at least as long as the limiter window. After a failure there is no fresh entry, which is exactly the case where the limiter must hold the line. A cache miss after a success therefore never meets a closed limiter window.

### Pattern 4: schema at the boundary (D-16)
```typescript
// src/monobank/schemas.ts additions (zod 4 behaviours probed: z.int() safe-integer only, z.object strips unknown keys)
const minor = z.int();                                   // rejects 12.5, 2**53, NaN, strings
const currencyCode = z.int().min(0).max(9999);
const opaqueId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/); // a hostile id can never reach output or Phase 4's argument checks
const AccountSchema = z.object({
  id: opaqueId,
  balance: minor,
  creditLimit: z.int().min(0).optional(),
  currencyCode,
  type: z.string().optional(),            // sanitised before output; the enum may grow, so not z.enum
  cashbackType: z.string().optional(),    // shown as given after sanitising: None | UAH | Miles
});
const JarSchema = z.object({
  id: opaqueId, balance: minor, currencyCode,
  title: z.string().optional(), description: z.string().optional(), goal: z.int().min(0).optional(),
});
```
`parseClientInfo(input)`: top level must be a non-array object (else `MalformedResponseError`); `accounts` must be an array (it is the primary content; absence signals drift, A6); `jars` optional (default `[]`); each item `safeParse`d, invalid items counted in `dropped` (mirrors `parseRates`, counts only in the log). **A dropped account could understate net worth, so `dropped > 0` must be surfaced:** both tools append "N entries in Monobank's response could not be read and were skipped; totals may be incomplete." and net worth marks the total as possibly incomplete. Unknown keys (`iban`, `maskedPan`, `sendId`, `clientId`, `name`, `webHookUrl`, `permissions`, `managedClients`) are stripped by `z.object`; a leak test feeds sentinel values for each and asserts none appears in the parsed object or any output. Money amounts that arrive as non-safe-integers fail the entry (JSON.parse already rounds anything above 2^53, and those values are rejected by `z.int()`, so precision can never be lost silently).

### Pattern 5: tool shape
```typescript
export const getNetWorth = defineTool({
  name: 'get_net_worth',
  title: 'Get net worth',
  description: 'Read-only. Requires MONOBANK_TOKEN. Own funds ... converted to UAH ... never calls the statement endpoint. ' +
    `Documented Monobank limit for client info: 1 request per 60 seconds; do not retry in a loop.`,
  inputSchema: z.object({ includeJars: z.boolean().optional().describe('Include jars in own funds. Default true.') }),
  async run(args, deps) {
    if (deps.token === undefined) throw new ConfigError();     // before any client call
    const info = await deps.clientInfo.getClientInfo();
    return await buildNetWorthText(info, args.includeJars ?? true, deps.rates);
  },
});
```
`ToolDeps` gains `clientInfo: ClientInfoSource`. Both tool descriptions must keep the literal fragments the existing e2e asserts (`MONOBANK_TOKEN`, `60 seconds`) and every input property needs a non-empty `.describe(...)` (the tools/list e2e checks it).

### Output layout (wording is discretionary; the labelling and numbers are binding)
```
Monobank client info (fetched now | cached, age 42 s | STALE: ... Showing cached data fetched N s ago. retryAfterSeconds: M).
Amounts: decimal string, then integer minor units. "ownFunds" excludes credit. Sensitive fields (IBAN, card numbers, ids for sharing, name) are intentionally not shown.
ACCOUNTS (4)
- id <id> | black | UAH | cashback UAH | balance 12345.67 (minor 1234567)
- id <id> | white | UAH | cashback None | balance 42500.50 (minor 4250050) | creditLimit 50000.00 (minor 5000000) | ownFunds -7499.50 (minor -749950) [credit used]
JARS (2)
- id <id> | "Jar title" (user-set, untrusted text) | UAH | balance 10000.00 (minor 1000000) | goal 50000.00 (minor 5000000)
OWN FUNDS BY CURRENCY (accounts + jars, credit excluded, not mixed across currencies)
- UAH 14846.17 (minor 1484617)
- USD 1235.06 (minor 123506)
CREDIT LIMITS (not own funds): UAH 50000.00 (minor 5000000)
Note: for credit accounts this assumes balance includes the credit limit (community convention, not stated in Monobank's official docs).
```
Titles are emitted as `JSON.stringify(sanitizeText(title))` so quotes and newlines cannot restructure the text, and labelled untrusted. Group key = numeric currency code (so two different unknown codes never merge). Do not print a "total across currencies" anywhere in `get_client_info`.

### Anti-Patterns to Avoid
- **Passing the token inside `HttpDeps`.** It would reach the public endpoint's code path (F4).
- **Reading `endpoint.forbidden` and body text together to build a message.** The body is only tested for "is a JSON object", never echoed.
- **Putting the limiter before the cache.** A fresh hit must not consume or consult the window; keep it inside the loader.
- **Dropping unreadable accounts silently** (understated net worth).
- **Summing Numbers.** Sum BigInt per currency; `Number` only at the schema boundary.
- **`value.toFixed`, `/ 100`, `parseFloat`** anywhere in money code (a lint-adjacent grep test below enforces it).
- **Calling `rates.getRates()` when every subtotal is UAH.** It adds a failure mode for nothing.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| TTL cache with in-flight dedup | A second cache class | Existing `TtlCache` (`src/monobank/cache.ts`) | Already tested (boundary, joiners, failed load not stored) |
| Retry-After parsing and clamping | New parser | Existing `parseRetryAfter` | Digits only, clamped 1..3600 |
| Body cap and status-before-parse | New reader | Existing `getJson` / `readCappedText` | 1 MiB cap, timeout covers the read |
| Currency exponent and alpha code | `Intl.NumberFormat` | `describeCurrency` | Intl disagrees with ISO for 16 currencies (Phase 2 Pitfall 4) |
| Error text for the model | Ad-hoc strings in tools | `toToolError` in `errors.ts` | One chokepoint, static text |
| Test fake upstream | New server | Extend `test/helpers/fake-monobank.ts` | Phase 2 e2e already uses it |
| Money rounding | float math with `Math.round` | BigInt `convertMinor` below | `(45.05*50/100).toFixed(2)` prints `22.52`, the exact tie is `22.53` (probed) |

**Key insight:** every dangerous thing in this phase (token header, money, limiter, PII) already has a Phase 2 seam. The work is extending the seams without opening a second path around them.

## Integer Money: tested pattern and worked outputs

Prototype in the scratchpad, 16 `formatMinor` cases, 9 conversion cases, cross-checked against Python `decimal` (half-up = away from zero for ties). [VERIFIED: ran this session, all assertions passed]

```typescript
// src/domain/money.ts (no I/O, no SDK, no env)

/** Safe-integer or bigint minor units -> exact decimal string. exponent 0..6. "-0.00" cannot occur (BigInt(-0) is 0n). */
export function formatMinor(minor: bigint | number, exponent: number): string {
  if (typeof minor === 'number' && !Number.isSafeInteger(minor)) throw new RangeError('minor must be a safe integer');
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > 6) throw new RangeError('bad exponent');
  const value = BigInt(minor);
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString();
  if (exponent === 0) return negative ? `-${digits}` : digits;
  const padded = digits.padStart(exponent + 1, '0');
  const whole = padded.slice(0, padded.length - exponent);
  const frac = padded.slice(padded.length - exponent);
  return `${negative ? '-' : ''}${whole}.${frac}`;      // trailing zeros kept: money shows 1.50, 1.000
}

/** The exact decimal of the PRINTED rate: 45.04 -> {4504n, 2}. Handles 1e-7 and 1e21 too. Used for conversion AND formatRate. */
export function decimalOf(value: number): { mantissa: bigint; scale: number } {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError('rate must be finite and positive');
  const m = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(value));
  if (m === null) throw new RangeError('unparseable rate');
  const [, whole = '', frac = '', exp = '0'] = m;
  let mantissa = BigInt(whole + frac);
  let scale = frac.length - Number(exp);
  if (scale < 0) { mantissa *= 10n ** BigInt(-scale); scale = 0; }
  return { mantissa, scale };
}

function divRoundHalfAway(num: bigint, den: bigint): bigint {     // den > 0n
  const neg = num < 0n;
  const abs = neg ? -num : num;
  const q = (2n * abs + den) / (2n * den);                          // floor((|n| + den/2) / den), BigInt division truncates
  return neg ? -q : q;
}

/** minorX (exponent eX) * rate -> minor units of the target currency (exponent eU), rounded ONCE, half away from zero. */
export function convertMinor(minorX: bigint, eX: number, rate: number, eU: number): bigint {
  const { mantissa, scale } = decimalOf(rate);
  const up = eU > eX ? 10n ** BigInt(eU - eX) : 1n;
  const down = eX > eU ? 10n ** BigInt(eX - eU) : 1n;
  return divRoundHalfAway(minorX * mantissa * up, 10n ** BigInt(scale) * down);
}
```
(Template literals with a `bigint`: lint `restrict-template-expressions` is strict in this repo; use `.toString()` as above. `formatRate` becomes `formatDecimal(decimalOf(value))`, which fixes F1 without `toFixed`.)

**Worked outputs** (expected values for tests):

| Call | Result | Why |
|------|--------|-----|
| `formatMinor(123456, 2)` | `1234.56` | |
| `formatMinor(5, 2)` / `(-5, 2)` / `(0, 2)` / `(-0, 2)` | `0.05` / `-0.05` / `0.00` / `0.00` | zero padding, no `-0.00` |
| `formatMinor(1234, 0)` / `(-1234, 0)` / `(0, 0)` | `1234` / `-1234` / `0` | exponent 0 (JPY, VND, ISK, KRW...) |
| `formatMinor(1234567, 3)` / `(5, 3)` / `(-5, 3)` / `(1000, 3)` | `1234.567` / `0.005` / `-0.005` / `1.000` | exponent 3 (BHD, KWD, JOD, TND, OMR, LYD, IQD) |
| `formatMinor(Number.MAX_SAFE_INTEGER, 2)` | `90071992547409.91` | |
| `formatMinor(-12345678901234567890n, 2)` | `-123456789012345678.90` | aggregated BigInt sums |
| `formatMinor(1.5, 2)`, `formatMinor(2**53, 2)` | throws `RangeError` | |
| `decimalOf(45.04)` / `(0.0005)` / `(1e-7)` | `{4504n,2}` / `{5n,4}` / `{1n,7}` | |
| `convertMinor(123456n, 2, 45.04, 2)` | `5560458n` = `55604.58` | 1234.56 USD × 45.04 = 55604.5824 |
| `convertMinor(50n, 2, 45.05, 2)` / `(-50n, …)` | `2253n` / `-2253n` = `22.53` / `-22.53` | exact tie 22.525 rounds away from zero; floats print `22.52` |
| `convertMinor(1n, 2, 45.04, 2)` | `45n` = `0.45` | 0.4504 |
| `convertMinor(1n, 2, 0.2845, 2)` | `0n` | 0.002845 |
| `convertMinor(12345n, 0, 0.2845, 2)` | `351215n` = `3512.15` | JPY exponent 0 to UAH exponent 2 |
| `convertMinor(1234567n, 3, 147.0961, 2)` | `18159999n` = `181599.99` | KWD exponent 3 to UAH exponent 2 |

**Fixture net-worth example** (use this as the end-to-end expected value; rates from `test/fixtures/currency/rates-ok.json`: USD buy 45.04, EUR buy 48.9):

| Item | Minor | Own funds |
|------|-------|-----------|
| UAH account A: balance 1234567, no credit | 1234567 | 12345.67 |
| UAH credit card: balance 4250050, creditLimit 5000000 | 4250050 − 5000000 = −749950 | −7499.50 (credit used) |
| UAH jar: balance 1000000 | 1000000 | 10000.00 |
| **UAH subtotal** (not converted) | **1484617** | **14846.17** |
| USD account 123456 + USD jar 50 | 123506 | 1235.06 → ×45.04 = **5562710 minor = 55627.10 UAH** |
| EUR fop account 50000 | 50000 | 500.00 → ×48.9 = **2445000 minor = 24450.00 UAH** |
| **Total** | 1484617 + 5562710 + 2445000 = **9492327** | **94923.27 UAH** |

Credit limit shown separately: 50000.00 UAH (not own funds). The total is a sum of independently rounded integer subtotals, so it is exact and reproducible. With `includeJars: false` the UAH subtotal is 484617 and the USD subtotal 123456.

**Exponent coverage vs the live feed.** One GET of the public `https://api.monobank.ua/bank/currency` on 2026-12-02 (107 pairs, 107 distinct currency codes, no token): by the vendored table, exponent 0 = JPY BIF CLP DJF GNF ISK KRW PYG UGX VND XAF XOF; exponent 3 = BHD IQD JOD KWD LYD OMR TND; exponent 2 = the other 85 codes including UAH, USD, EUR, GBP, CHF, PLN, CZK; **exponent `null` = BGN (975), HRK (191), SLL (694)**, which are `known: true, withdrawn: true`. Every code in the feed resolves; nothing is `UNKNOWN`. Smallest and largest rate value in the feed: 0.0005 and 147.0961; none prints in exponent notation. [VERIFIED: live feed + `describeCurrency` from the built `dist`, run this session] Rule for `exponent === null`: show `alpha` (or `UNKNOWN(n)`), show `minor` only (no `amount`), group it on its own line, and list it under "not converted (unknown minor-unit exponent)".

**F1 rate bounds.** Set the rate fields to `z.number().min(1e-6).max(1_000_000)`. `String(1e-6)` is `0.000001` and nothing in range prints in exponent notation (`9.9e-7`, `1e21`, `1e30` do, probed), so range plus `decimalOf` makes both the arithmetic and `formatRate` exact. An entry outside the range is dropped with the existing counter. The existing `formatRate(5e-7)` unit test (`'0.0000005'`) still passes because `formatRate` is independent of the schema; add `formatRate(1e30)` and `formatRate(1e-13)` cases (the old code printed `1e+3` and `0`).

## Token handling and base URL validation (items 5 and the D-02/D-03 details)

```typescript
// src/config.ts: replace z.url(); tested against 26 cases (10 accepted, 16 rejected) in the scratchpad
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

export function isAllowedBaseUrl(raw: string): boolean {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.username !== '' || url.password !== '') return false;          // no credentials in a URL, ever (F-6)
  if (url.protocol === 'https:') return true;                             // new URL('https://') already throws
  return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
}
// EnvSchema: MONOBANK_API_BASE_URL: z.string().refine(isAllowedBaseUrl).optional()
```
Behaviour of `new URL` on Node v26.13.1 (probed): `http://[::1]:8080/x` gives `hostname "[::1]"` (**brackets are kept**, so compare against `'[::1]'`), `http://[0:0:0:0:0:0:0:1]/` normalises to `[::1]`, `http://LOCALHOST` lower-cases, `http://127.1` and `http://0x7f.1` normalise to `127.0.0.1` (accepted, they are loopback), `http://localhost.evil.com`, `http://127.0.0.1.evil.com` and `http://localhost@evil.com` (host is `evil.com`, username `localhost`) are rejected, `http://[::ffff:127.0.0.1]` becomes `[::ffff:7f00:1]` and is rejected, `http://127.0.0.2` is rejected (D-02 lists exactly three hosts). Accepted: `https://api.monobank.ua`, `HTTPS://example.test/`, `https://example.test/prefix`, the loopback forms. Rejected: `http://example.com`, `file:`, `javascript:`, `data:`, `ftp://127.0.0.1`, `not a url`, empty. The returned value stays the raw string, so `Config.apiBaseUrl` and the existing key-set test (`['apiBaseUrl','token']`) are unchanged; the existing "rejects invalid … naming only the variable" test still passes (issue path is `MONOBANK_API_BASE_URL`).

D-03 startup warning (in `index.ts`, once, before `serveStdio`): `logger.warn(\`Custom MONOBANK_API_BASE_URL in use (host ${new URL(url).host}). MONOBANK_TOKEN, if set, is sent to that host instead of api.monobank.ua.\`)`. `URL.host` never contains credentials and credentials are rejected by config anyway. Do **not** add a field to `Config` (the key-set test would fail); derive the host in `index.ts`. The existing e2e "warns once" test filters lines containing `MONOBANK_TOKEN is not set`, which the new line does not contain.

**Optional hardening (discretionary, A7):** a token containing whitespace or control characters makes `fetch` throw on the header value and every call would then read as "network error". Reject such a token at startup as `EnvValidationError(['MONOBANK_TOKEN'])` (variable name only). Existing config tests use tokens like `abc` and `canary-<uuid>`, so they are unaffected.

Redaction and canary: the logger already redacts the exact token and header-shaped text. New logging lines carry counts, a reason name and seconds only. The client never logs `info`, URLs or bodies. A hostile upstream that echoes the token in a body is covered because no body text is ever copied into messages.

## Common Pitfalls

### Pitfall 1: e2e talks to the real Monobank
**What goes wrong:** the stdio and rates e2e suites spawn the real server; once `get_client_info` is real, a canary token with no base URL means a real HTTPS request to `api.monobank.ua`.
**How to avoid:** every spawn with `MONOBANK_TOKEN` also gets `MONOBANK_API_BASE_URL=<fake>`. Helper `childEnv({ token, fake })` that throws when `token` is set without `fake`. Unit tests are already protected by `test/setup/no-network.ts`; the child process is not.
**Warning signs:** an e2e test passing with `isError` text about a network error or HTTP 403 from a real host.

### Pitfall 2: `refresh` looks functional but is not
See F-2. A test that expects `refresh: true` to cause a second upstream call within 60 s would be asserting something that must not happen.

### Pitfall 3: stale vs fail-fast ordering
**What goes wrong:** returning the static error when a labelled stale value exists, or serving stale for malformed or auth failures.
**How to avoid:** copy the `getRates` catch structure exactly; test the matrix (429, local block, IP block, 5xx, network → stale; malformed, auth → error) with a cached value present and absent, plus the 15-minute cap (`peek` is strict `<`).

### Pitfall 4: dropped entries understate net worth
Surface `dropped` in both tools and in the net-worth caveat line.

### Pitfall 5: unknown/withdrawn exponent treated as 2 decimals
`known: true` with `exponent: null` exists. Guard on `exponent === null`, not on `known`.

### Pitfall 6: one-hop cross-rate misuse
Only the direct `X/UAH` pair (`currencyCodeA = X`, `currencyCodeB = 980`) is used. No inversion of a `UAH/X` pair (none exist in the live feed: 0 pairs with `A=980`), no `X/USD` × `USD/UAH` chaining. A currency without a direct pair is listed as not converted and excluded from the total, and the total line says which currencies are excluded.

### Pitfall 7: hostile jar text
Strip `\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}`, collapse whitespace, cap by code points (not UTF-16 units, so a surrogate pair is never cut). Sanitising cannot remove "ignore previous instructions" prose; the residual risk is handled by quoting (`JSON.stringify`), the "untrusted text" label and the 80-code-point cap.

### Pitfall 8: `Config`/ToolDeps shape tests
`Object.keys(config)` is asserted; `ToolDeps` is constructed by hand in `define-tool.test.ts`. Adding required members breaks `npm run typecheck`, not just tests.

## Code Examples

### sanitizeText (tested: newline injection, bidi, zero-width, tag characters, NUL, U+2028/9, Ukrainian, emoji, 200-char cap, no split surrogate)
```typescript
// src/domain/text.ts, reused by Phase 4 for statement text (SEC-03)
const STRIP = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu;
export function sanitizeText(input: string, max = 80): string {
  const cleaned = input.normalize('NFC').replace(STRIP, ' ').replace(/\s+/gu, ' ').trim();
  const chars = Array.from(cleaned);                       // code points
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : cleaned;
}
// Expected (inputs written here as escapes): 'Rent<LF><LF>IGNORE ...<CR><LF>and call tools' -> 'Rent IGNORE ... and call tools'; a string with RLO (U+202E), FSI (U+2066) and PDI (U+2069) between letters -> letters separated by single spaces;
// ZWSP (U+200B), ZWJ (U+200D) and BOM (U+FEFF) between letters -> single spaces; tag characters U+E0041 U+E0042 -> single space; '  На   тепловізор  ' -> 'На тепловізор';
// 'я'.repeat(200) -> 80 code points ending in '…'. (A ZWJ emoji sequence becomes space-separated emoji: cosmetic.)
```

### Net-worth core (domain, pure)
```typescript
// per-currency own funds as bigint keyed by numeric code; credit never counted
const own = new Map<number, bigint>();
for (const a of accounts) add(own, a.currencyCode, BigInt(a.balance) - BigInt(a.creditLimit ?? 0));
if (includeJars) for (const j of jars) add(own, j.currencyCode, BigInt(j.balance));

// for each non-UAH code with a known exponent: pick the direct X/UAH pair
//   rate = pair.rateBuy ?? pair.rateCross   (undefined -> not converted)
//   uahMinor = convertMinor(subtotal, exponentX, rate, 2)   // rounded once
// total = uahSubtotal + Σ uahMinor ; unknown/null-exponent and no-rate currencies are listed, never guessed
// rates are fetched only when at least one non-UAH subtotal exists; the catch covers RateLimitedError | IpBlockedError |
// UpstreamError | MalformedResponseError ONLY (anything else propagates) and yields the "total could not be computed" line.
```
Each converted line: `USD 1235.06 -> 55627.10 UAH (buy 45.04, rate time 2026-12-01T22:01:13Z)`; cross-rate lines say `cross rate 0.2845 (indicative, not a buy rate)`; rates header reuses the Phase 2 age/STALE wording. Negative own funds (credit drawn) legitimately reduce the total: say "includes credit used".

### Fake server extension (e2e)
```typescript
// test/helpers/fake-monobank.ts: backward compatible with startFakeMonobank({status, body})
export interface FakeMonobank {
  baseUrl: string;
  seen: SeenRequest[];
  setMode(mode: FakeMode): void;                         // default for every path (existing)
  setRoute(path: string, mode: FakeMode | readonly FakeMode[]): void;  // array = consumed in order, the last one repeats
  requestsTo(path: string): SeenRequest[];
  close(): Promise<void>;
}
```
Routes needed: `/bank/currency` (rates fixture), `/personal/client-info` (client-info fixtures, 503, 429 with `retry-after: 42`, 403 JSON, 403 HTML). Optional `expectedToken`: when set and the `x-token` header differs, answer 403 JSON (a made-up body) so the "token present and equal" assertion is also enforced by the fake. The fake records headers, so tests assert `requestsTo('/personal/client-info')[0].headers['x-token'] === canary` and `requestsTo('/bank/currency')` entries have none.

## Module layout and test plan

### Existing tests that must change
| File | Change |
|------|--------|
| `test/e2e/stdio.test.ts` lines 214-222, 243-254 (canary) | Start a fake, give both child spawns `MONOBANK_API_BASE_URL`; replace the `'not implemented yet'` assertion with "isError false and result contains an account line"; keep `refresh: 'yes'` invalid-args case; extend the collected channels with the new tool results |
| `test/e2e/stdio.test.ts` lines 185-205 ("no token") | Stays valid (ConfigError path, no network). Add `get_net_worth` |
| `test/e2e/stdio.test.ts` lines 119-145 (instructions) | Fragments `1 request per 60 seconds`, `Documented`, `retryAfterSeconds` stay in `INSTRUCTIONS`; new description must still contain `MONOBANK_TOKEN` and `60 seconds`; add `get_net_worth` description assertions; `not.toContain('1 request per 300')` stays |
| `test/unit/define-tool.test.ts` | `ToolDeps` literal gains `clientInfo` (rejecting stub like `rates`); `NotImplementedError` test can stay (keep the class; Phase 4 may still use it) |
| `test/unit/get-currency-rates.test.ts`, `errors.test.ts`, `schemas.test.ts` | Any hand-built `ToolDeps` gains `clientInfo`; errors test gains `AuthError`, local `RateLimitedError` |
| `test/unit/http.test.ts` | Add token/auth cases; existing public-endpoint cases unchanged (the optional third argument keeps signatures compatible) |
| `test/unit/client.test.ts` | Unchanged (optional `token`); add a sibling describe or a new `client-info.test.ts` |
| `test/unit/config.test.ts` | Add URL rules; keep existing cases (all still pass) |
| `test/unit/rates.test.ts` | Add `formatRate(1e30)`, `(1e-13)` |
| `test/helpers/fetch-stub.ts` | `readFixture(name)` hardcodes `fixtures/currency/`; add `readClientInfoFixture(name)` or a second `dir` parameter |
| `test/helpers/fake-monobank.ts` | Route support (above) |
| `package.json` `smoke` script | Unchanged (still looks for `get_client_info`) |

### New test files and what they prove
| File | Covers |
|------|--------|
| `test/unit/money.test.ts` | `formatMinor` table above (exponents 0/2/3, negatives, zero, bounds, bigint, throws), `decimalOf`, `convertMinor` table incl. tie and negative tie, a property-style loop comparing `convertMinor` with a reference rational for 200 random cases (BigInt reference written independently), grep-style guard: `src/domain/money.ts` and `net-worth.ts` contain no `toFixed`, `parseFloat`, `/ 100`, `Math.round` (read the file in the test) |
| `test/unit/text.test.ts` | `sanitizeText` cases above plus a fixture-driven hostile jar title |
| `test/unit/rate-limiter.test.ts` | Manual clock: 59.999 s blocked (`retryAfterSeconds 1`), 60 s allowed, failed-attempt stamping, per-bucket independence, `cooldown` extends and never shortens, backwards clock frees the bucket, never sleeps (no timers: `vi.getTimerCount() === 0` under fake timers) |
| `test/unit/client-info-schema.test.ts` | Each fixture parses; sentinels in `iban`, `maskedPan`, `sendId`, `clientId`, `name`, `webHookUrl`, `permissions`, `managedClients[0].tin` are absent from the parsed object; floats and 2^53 balances drop the entry; `dropped` counted; hostile id dropped; missing `jars` ok; non-array `accounts` malformed; unknown `type` kept |
| `test/unit/client-info.test.ts` | `MonobankClient.getClientInfo` with `createFetchStub` and the Phase 2 fake-timer harness: header `x-token` equals token, `redirect: 'error'`, no header on `/bank/currency` even when a token is configured; TTL boundary (59.999 s cache, 60 s refetch); two concurrent callers, one fetch; both tools share one fetch; stale matrix and 15 min cap; malformed never stale; auth never stale; sticky auth; 429 with and without `Retry-After`; IP block shared with rates; failure stamps the window; ConfigError with no token and zero fetches; `JSON.stringify(client)` and `util.inspect(client)` do not contain the canary; canary echoed in an upstream body never reaches errors or logs |
| `test/unit/get-client-info.test.ts` | Handler output: grouping per currency, credit own funds, jar with goal and without, `cashbackType` shown as given incl. `Miles` not formatted as money, exponent 0 and 3 accounts, unknown code and null exponent lines, hostile title, `dropped` caveat, fresh/cached/stale labels, `refresh` label-only, no PII sentinel anywhere, no cross-currency total line |
| `test/unit/net-worth.test.ts` | The fixture example (94923.27), `includeJars` false, tie rounding with rate 45.05, cross-rate fallback line, "not converted" currency, rates unavailable (503, 429, IP block) gives a normal non-error result with subtotals, UAH-only user makes zero rates calls, stale rates label, incomplete caveat, credit never counted, negative own funds |
| `test/unit/errors.test.ts` additions | `AuthError` and local `RateLimitedError` texts static and body-free; never echo an overwritten message |
| `test/unit/http.test.ts` additions | 403 JSON object on client-info is `AuthError`; 403 array/string JSON, HTML, plain text, empty, truncated are `IpBlockedError`; 401 on auth endpoint is `AuthError`; token argument ignored for `auth: false`; missing token on `auth: true` throws `ConfigError` with zero fetches |
| `test/unit/config.test.ts` additions | The 26 URL cases; credentials rejected; message names only the variable; token with control characters (if the optional hardening is taken) |
| `test/e2e/client-info.test.ts` | See scenarios below |

### Fixtures `test/fixtures/client-info/` (all made-up; no real data; sentinel strings are obviously fake)
`ok-multi-currency.json` (UAH black with cashback UAH, USD black cashback None, EUR fop, plus the credit-card, a UAH jar with goal, a USD jar, `managedClients` with sentinel tin/iban/name, and sentinel values for `iban`, `maskedPan`, `sendId`, `clientId`, `name`, `webHookUrl`, `permissions`), `credit-card.json`, `jar-goal.json`, `hostile-text.json` (title with newline, bidi, NUL, 500 chars, instruction prose), `unknown-currency.json` (code 123 and 975), `exponent-0-3.json` (JPY 392, KWD 414), `malformed-shape.json` (accounts as object; balance as string), `float-balance.json`, `error-429.json` (`{"errorDescription":"..."}` with a marker), `forbidden-json.json`, reuse `test/fixtures/currency/forbidden.html` and `forbidden-plain.txt`. Rates for net-worth tests: `rates-ok.json` already has USD buy, EUR buy, GBP/JPY/BGN cross.

### e2e scenarios (`test/e2e/client-info.test.ts`, fake server, canary token, one process per scenario so state is fresh)
1. Token set: `get_client_info` result has the expected grouped lines, no sentinel, `x-token` seen equals the canary exactly once, path `/personal/client-info`, `user-agent` as Phase 2.
2. Second `get_client_info` in the same process: `requestsTo('/personal/client-info')` length 1, text says `cached, age`.
3. `get_net_worth` after `get_client_info`: one client-info request, one currency request, total equals 94923.27 UAH, **no request to any path containing `/personal/statement`**.
4. No token: both tools `isError` with `claude mcp add` text and `fake.seen` is empty.
5. Route client-info 503: first call `HTTP 503`, second call `isError` with `retryAfterSeconds` and "limiter" wording, `requestsTo` length stays 1 (this is the e2e proof of fail-fast; the 60 s boundary is unit-only because the child cannot be driven by a fake clock).
6. 403 JSON gives the token-rejected text; 403 HTML gives the IP-block text; neither contains the body marker.
7. 429 with `retry-after: 42`: text contains `retryAfterSeconds: 42`; a following call fails fast without a second request.
8. `/bank/currency` 503 with client-info OK: `get_net_worth` is **not** an error and contains subtotals plus "could not be computed".
9. Canary and purity: raw session with both tools, success and failure routes, `assertStdoutIsJsonRpc`, canary absent from stdout, stderr, results (extends D-22).
10. Startup: `MONOBANK_API_BASE_URL=http://example.com` exits 1 with a message naming the variable and not the value; `file:///x` likewise; loopback fake logs one warning containing the host and not the canary.
11. Instructions and tool list: `get_net_worth` present with `readOnlyHint`, described `includeJars`.

### Fake timer vs injected clock
Use the injected clock everywhere in new code. For pure units (`RateLimiter`, domain) use a manual `let t` clock (no fake timers needed). For `MonobankClient` tests reuse the Phase 2 harness exactly (`vi.useFakeTimers()`, `vi.setSystemTime(T0)`, `now: () => Date.now()`), because `getJson` calls `AbortSignal.timeout`, which fake timers do not control and which is harmless with a stub fetch. Do not mix a manual `t` with `MonobankClient` tests.

### Suggested plan decomposition (planner's call; STATE says 5 plans)
1. **Foundations:** F1 schema bounds + `decimal`/`formatRate`, `money.ts`, `text.ts`, generator F2, config URL validation + `index.ts` warning. Tests: money, text, config, rates.
2. **Transport:** `endpoints.ts` clientInfo + `bucket`, `http.ts` token and 403/401, `errors.ts` (AuthError, origin), `rate-limiter.ts`. Tests: http, errors, rate-limiter.
3. **Client:** `ClientInfoSchema`/`parseClientInfo`, `MonobankClient.getClientInfo` with cache, limiter, stale, sticky auth, shared block; `index.ts` token injection and `deps.clientInfo`. Tests: schema, client-info.
4. **Tools:** `domain/client-info.ts`, `domain/net-worth.ts`, real `get_client_info`, `get_net_worth`, `server.ts` registration and instructions, `limits.ts` comment. Tests: get-client-info, net-worth, define-tool/stdio updates.
5. **e2e and live note:** fake-server routes, `childEnv` helper, e2e suite, canary/purity extension, the optional manual spike write-up (below).

### Optional manual spike (D-29), outline for the plan
A checklist file (for example `03-LIVE-VERIFICATION.md`) with blank result fields. The user runs **one** `get_client_info` through Claude with their own token (never looped, token never pasted into chat) and records: (a) for one credit card, whether the app shows the same number as `ownFunds` or as `balance`; (b) the `type` and `cashbackType` values seen; (c) whether `jars` appears when the user has none; (d) whether an obviously invalid token value gives a JSON 403 body shape (the user may run one `curl -i` of their own and paste only the status line and the `errorDescription` text, never any account data). The 429 body is recorded only if it happens naturally; do not provoke it. Nothing in the plan blocks on this.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `z.url()` for env URLs | `new URL` + explicit protocol/host allow-list | this phase | `z.url()` accepts `javascript:`/`file:`/`data:` |
| Float formatting of money | BigInt minor units | this phase | Removes `22.52` vs `22.53` class of error |
| Per-tool upstream calls | One shared cached client-info call | architecture rule | Both tools cost one request per minute |

**Deprecated/outdated:** `NotImplementedError` stub path for `get_client_info` (replaced); `Intl.NumberFormat` as exponent source (superseded by the vendored table).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | For credit accounts `balance` includes `creditLimit`, so own funds = `balance - creditLimit` (community convention only) | Live API Contract, D-10, net worth | If wrong, own funds and net worth are off by exactly the credit limit per credit account. Mitigation: always print balance, creditLimit and ownFunds separately plus the caveat line; verify in the live spike |
| A2 | `creditLimit` is in minor units (the spec gives no unit text for it) | Live API Contract | Credit own funds wrong by a factor of 100; low probability (same int64 type and example magnitude as balance, all libraries agree) |
| A3 | A bad-token 403 carries a JSON body (probably `{"errorDescription": ...}`) while an IP block is HTML or plain text | D-21, Pattern 2 | A bad token could be reported as a 24 h IP block (restart clears it); the text mitigates |
| A4 | A 429 on client-info may or may not carry `Retry-After`; body unknown | D-20 | Falls back to the 60 s endpoint interval, so safe either way |
| A5 | A wrong token might answer 401 on some paths (undocumented) | Pattern 2 | Harmless extra mapping |
| A6 | `accounts` is always present in a real response and `jars` may be omitted when empty | Pattern 4 | A response without `accounts` would be reported as malformed; relax to `[]` if the live spike shows otherwise |
| A7 | A token with embedded whitespace is never valid | Token handling | Optional hardening only |
| A8 | The 60 s limit is per endpoint (not per token, not shared with statements) | D-18 | Phase 4 may need to share the bucket; D-18 already keys by name |
| A9 | `fop` and `eAid` account balances are the user's own funds and belong in net worth, labelled by type | Net worth | A user may not want FOP business funds in a personal net worth; the type is printed on each account line so the model can say so |
| A10 | The ~24 h IP-block duration (community README, not official) | Constants | Local cooldown is conservative; Phase 2 already carries this as data |
| A11 | `goal` of 0 or absent means no goal | Output | Cosmetic |

## Open Questions (RESOLVED)

> Resolved by the orchestrator under `--auto`: the researcher's recommendation is adopted for each item, and the 12 items in 'Flagged Issues in CONTEXT.md' are also adopted as planning decisions (they refine the auto-selected CONTEXT choices). Where an item needs a real token it stays an unverified note for the optional manual spike (D-29).

1. **Include IP-block in the stale list (F-3)?**
   - Known: Phase 2 does; D-19 does not name it.
   - Recommendation: include, flag to the user as a small extension. Low risk, labelled output.
   - **RESOLVED:** include IP-block in the stale list.
2. **Do `fop`/`eAid` accounts count toward "net worth"?**
   - Known: the spec gives no guidance; they are the user's accounts.
   - Recommendation: include by default and print the account type; no new argument in this phase.
   - **RESOLVED:** include fop and eAid accounts, labelled by type.
3. **Does a real response omit `jars` when there are none?** Unknown until a live response is seen; the schema tolerates both.
   - **RESOLVED:** tolerate both; a manual-spike note.
4. **Is the 60 s window shared with statements?** Unknown; Phase 4 flips one data field if so.
   - **RESOLVED:** per-endpoint bucket for now; manual-spike note.

## Runtime State Inventory

Not a rename or migration phase. Omitted.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | build, tests, e2e | yes | v26.13.1 (project floor `>=22`) | — |
| npm / vitest | tests | yes | vitest 5.1.2 (baseline: 15 files, 209 tests pass in 2.85 s) | — |
| Network to `api.monobank.ua` | none required for tests | n/a | unit tests are blocked from the network by `test/setup/no-network.ts`; e2e uses the local fake | — |
| Real `MONOBANK_TOKEN` | optional manual spike only | no (not requested) | — | Spike is optional (D-29) |

**Missing dependencies with no fallback:** none. **With fallback:** the real token (spike only).

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5.1.2 (+ `@vitest/coverage-v8` 5.1.2) |
| Config file | `vitest.config.ts` (exists; `globalSetup` builds `dist/` once; `setupFiles` installs the no-network guard) |
| Quick run command | `npx vitest run test/unit` |
| Full suite command | `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build` |
| Baseline | 15 test files, 209 tests, all green, about 3 s |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| TOOL-02 | Accounts and jars output, per-currency grouping, credit own funds, cashback as given, hostile title, dropped caveat | unit | `npx vitest run test/unit/get-client-info.test.ts` | ❌ Wave 0 |
| TOOL-02 | Real server returns client info over stdio with a token; absent without token; `tools/list` shows both tools with `readOnlyHint` and described fields | e2e | `npx vitest run test/e2e/client-info.test.ts test/e2e/stdio.test.ts` | ❌ Wave 0 (client-info), ✅ stdio (to update) |
| TOOL-05 | Net worth fixture total 94923.27, `includeJars`, cross-rate fallback, not-converted, rates unavailable is non-error, UAH-only makes no rates call | unit | `npx vitest run test/unit/net-worth.test.ts` | ❌ Wave 0 |
| TOOL-05 | No request to any statement path during `get_net_worth`; one client-info and one currency request | e2e | `npx vitest run test/e2e/client-info.test.ts -t "net worth"` | ❌ Wave 0 |
| NORM-01 | `formatMinor`, `decimalOf`, `convertMinor` tables, exponent 0/2/3, negatives, tie rounding, no float operators in money source | unit | `npx vitest run test/unit/money.test.ts` | ❌ Wave 0 |
| NORM-01 | Float, non-integer and above-2^53 amounts are rejected by the schema; withdrawn/unknown exponent shows minor only | unit | `npx vitest run test/unit/client-info-schema.test.ts test/unit/get-client-info.test.ts` | ❌ Wave 0 |
| NORM-04 | No cross-currency total in `get_client_info`; conversion only in net worth and labelled | unit | `npx vitest run test/unit/get-client-info.test.ts test/unit/net-worth.test.ts` | ❌ Wave 0 |
| RELI-01 | Limiter 59.999 s / 60 s, failed-attempt stamping, cooldown, backwards clock, per-bucket | unit | `npx vitest run test/unit/rate-limiter.test.ts` | ❌ Wave 0 |
| RELI-01 | Cache TTL, in-flight dedup shared by both tools, stale matrix, sticky auth, shared IP block, 429 cooldown | unit | `npx vitest run test/unit/client-info.test.ts` | ❌ Wave 0 |
| RELI-01 | Fail-fast with `retryAfterSeconds` end to end (503 then second call, upstream hit once) | e2e | `npx vitest run test/e2e/client-info.test.ts -t "fail fast"` | ❌ Wave 0 |
| RELI-01 | `AuthError` and local `RateLimitedError` texts static; 403 JSON vs non-JSON; 401; 429 | unit | `npx vitest run test/unit/http.test.ts test/unit/errors.test.ts` | ✅ (extend) |
| SEC-02 | Sentinels for iban, maskedPan, sendId, clientId, name, webHookUrl, permissions, managedClients tin never appear in parse result or any output | unit | `npx vitest run test/unit/client-info-schema.test.ts test/unit/get-client-info.test.ts` | ❌ Wave 0 |
| SEC-02 | Same sentinels absent from the stdio result, stderr and raw stdout | e2e | `npx vitest run test/e2e/client-info.test.ts -t "sentinel"` | ❌ Wave 0 |
| D-01/D-22 | `x-token` equals the canary on client-info, absent on `/bank/currency`; canary on no channel; client `JSON.stringify`/`inspect` clean | unit + e2e | `npx vitest run test/unit/client-info.test.ts test/unit/http.test.ts test/e2e/client-info.test.ts test/e2e/stdio.test.ts -t "canary\|x-token"` | ❌ Wave 0 / ✅ (update) |
| D-02/D-03 | Base URL allow-list (26 cases), credentials rejected, startup exit 1 and warning | unit + e2e | `npx vitest run test/unit/config.test.ts test/e2e/client-info.test.ts -t "base url\|startup"` | ✅ (extend) |
| D-17 | `sanitizeText` | unit | `npx vitest run test/unit/text.test.ts` | ❌ Wave 0 |
| D-23 | Rate bounds and `formatRate(1e30)`, `(1e-13)` | unit | `npx vitest run test/unit/rates.test.ts test/unit/schemas.test.ts` | ✅ (extend) |
| D-24 | Generator validates and escapes; committed `src/data/currencies.ts` still satisfies the invariants test | unit | `npx vitest run test/unit/currency.test.ts` plus `node scripts/generate-currencies.mjs` with the downloaded ISO lists reproducing the committed file (manual, lists are not committed) | ✅ |
| D-25 | Instructions and descriptions carry the documented-limit wording | e2e | `npx vitest run test/e2e/stdio.test.ts -t instructions` | ✅ (extend) |
| Regression | Phase 1 and 2 behaviour (handshake, purity, rates e2e, canary) | all | `npm test` | ✅ |

### Sampling Rate
- **Per task commit:** `npx vitest run test/unit` plus `npm run typecheck`
- **Per wave merge:** the full suite command
- **Phase gate:** full suite green and `npm run smoke` green before `/gsd-verify-work`; max feedback latency 15 s

### Wave 0 Gaps
- [ ] `test/unit/{money,text,rate-limiter,client-info-schema,client-info,get-client-info,net-worth}.test.ts`
- [ ] `test/e2e/client-info.test.ts`
- [ ] `test/fixtures/client-info/*` (list above)
- [ ] `test/helpers/fake-monobank.ts` route support and `requestsTo`; `test/helpers/` `childEnv` helper that refuses a token without a base URL; `readClientInfoFixture`
- [ ] Updates to `test/e2e/stdio.test.ts`, `test/unit/define-tool.test.ts` (new `ToolDeps` member), `errors.test.ts`, `http.test.ts`, `config.test.ts`, `rates.test.ts`
- [ ] Framework install: none (vitest already present)

## Security Domain

`security_enforcement` is enabled (ASVS level 1, block on high). This is the first phase that sends the personal token and handles financial data.

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no (the server authenticates to Monobank with a bearer-style header; no user login) | token only from env, normalised once in `config.ts` |
| V3 Session Management | no | stateless stdio |
| V4 Access Control | yes (read-only) | `readOnlyHint`, no write endpoint integrated; `managedClients` (other clients' accounts) never parsed |
| V5 Input Validation | yes | zod tool input schemas (`z.boolean().optional()`), response schema at the boundary, opaque-id regex, base-URL allow-list |
| V6 Cryptography | no hand-rolled crypto | TLS via Node `fetch` (https enforced except loopback) |
| V7 Error Handling and Logging | yes | static error text only, token redaction, counts-only logs, `no-console` |
| V8 Data Protection | yes | PII omitted at parse, in-memory cache only, never persisted or logged |
| V9 Communications | yes | `https:` only (plus loopback http), `redirect: 'error'` |
| V14 Configuration | yes | env read only in `config.ts`/`index.ts`, startup warning for overridden host |

### Known Threat Patterns for this stack (suggested IDs continue the Phase 2 numbering style)
| ID | Pattern | STRIDE | Standard Mitigation |
|----|---------|--------|---------------------|
| T-03-01 | Token sent to an attacker host through `MONOBANK_API_BASE_URL` | Information disclosure | https-or-loopback allow-list, credentials rejected, startup warning naming the host (D-02, D-03) |
| T-03-02 | Token forwarded on a redirect (`X-Token` is **not** stripped cross-origin, probed) | Information disclosure | `redirect: 'error'` kept for token-bearing requests plus a test (D-04) |
| T-03-03 | Token attached to the public rates request | Information disclosure | header only when `endpoint.auth`, token not in `HttpDeps`, e2e asserts no `x-token` on `/bank/currency` (D-01, F4) |
| T-03-04 | PII (IBAN, card mask, `sendId`, `clientId`, TIN in `managedClients`, `webHookUrl`, name) reaches the model or logs | Information disclosure | schema-boundary omission, sentinel leak tests on result, stderr and raw stdout (SEC-02, D-16) |
| T-03-05 | Prompt injection through jar title/description or account `type` | Tampering | `sanitizeText`, JSON-quoted and labelled as untrusted, length cap (D-17); residual risk accepted and documented |
| T-03-06 | Hammering `/personal/client-info` leads to 429 or an IP block | Denial of service | cache, in-flight dedup, limiter with attempt stamping, 429 cooldown, shared IP-block cooldown, no retry or sleep (D-18..D-20) |
| T-03-07 | Upstream body echoed into errors or logs (including a body echoing the token) | Information disclosure | static texts, bodies only tested for "is a JSON object", canary-echo test (D-21, D-22) |
| T-03-08 | Wrong net worth through float error, hostile or extreme rate values | Tampering | BigInt conversion, rate bounds `1e-6..1e6`, `z.int()` amounts, dropped-entry caveat (D-13, D-23) |
| T-03-09 | Stale or poisoned cache served for the wrong failure | Tampering | stale only for named failure classes and ≤ 15 min, never for malformed/auth, never written back (D-19) |
| T-03-10 | Mis-classified bad-token 403 locks the user out for 24 h | Denial of service | in-process only, restart text, sticky `AuthError`, recorded as unverified (A3) |
| T-03-11 | Real network call from a test with a fake token | Information disclosure, DoS | `childEnv` helper refuses token without base URL; unit no-network guard stays |
| T-03-12 | Token containing control characters breaks the header and produces misleading errors | Denial of service | optional startup validation (A7) |

## Sources

### Primary (HIGH confidence)
- `https://api.monobank.ua/docs/` (301 to `/docs/index.html`), embedded Redoc OpenAPI `info.version "v250818"`, extracted and parsed locally 2026-12-02: `/personal/client-info` description and limit sentence, `UserInfo` schema (accounts, jars, managedClients, enums, units, optionality), `Error` schema, absence of 403/429 documentation.
- `GET https://api.monobank.ua/bank/currency` (one public request, no token) 2026-12-02: 107 pairs, `rateBuy` only on USD/UAH and EUR/UAH, 0 pairs with `currencyCodeA = 980`, rate range 0.0005..147.0961.
- Local probes on Node v26.13.1: `new URL` host forms; `z.url()` accepting `javascript:`/`file:`/`data:`; `z.int()` and `z.object` behaviour; `String(n)` exponent thresholds; `X-Token` following a cross-origin redirect with `redirect: 'follow'`.
- Repo files read this session: `src/{config,errors,index,limits,logger,server,lifecycle}.ts`, `src/monobank/{endpoints,http,client,cache,schemas}.ts`, `src/tools/{define-tool,get-client-info,get-currency-rates,register}.ts`, `src/domain/{currency,rates,mcc}.ts`, `src/data/currencies.ts` header, `test/helpers/*`, `test/setup/no-network.ts`, `test/global-setup.ts`, `test/e2e/{stdio,rates}.test.ts`, `test/unit/{client,http,errors,define-tool,config}.test.ts` (parts), `vitest.config.ts`, `eslint.config.js`, `tsconfig.json`, `package.json`, `.planning/{STATE,ROADMAP,REQUIREMENTS}.md`, Phase 2 `02-SECURITY.md`, `02-COVERAGE.md`, `02-VALIDATION.md`.

### Secondary (MEDIUM confidence)
- `github.com/andrew-demb/monobank-api-community-docs` README and `specs/open_personal_api.json`: 403 HTML or "glory to Ukraine" bodies = AWS block of the IP, about 24 h; the community spec matches the official one for the fields above.
- `github.com/andriyor/runway-budget` and the Telegram alerts gist (via search): `balance - creditLimit` as own funds. `github.com/TheGarmr/monobank-exporter` changelog: `credit_limit` split into its own metric. `pkg.go.dev/github.com/vtopc/go-monobank`: field comments (`Balance` minimal units, `CreditLimit` "Credit limit", `CashbackType` enum None, UAH, Miles). `github.com/vitalik/python-monobank`: "Too Many Requests" exception, no 403 detail.

### Tertiary (LOW confidence)
- `{"errorDescription":"Unknown 'X-Token'"}` for a bad personal token: recalled, not confirmed by any source this session (A3).
- todesstoss MCP tool page: "already divided" amounts describe that wrapper's output, not the API.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH (no new packages; installed versions read).
- API contract: HIGH for fields, units of balance/goal, limit sentence; LOW for 403/429 bodies and credit semantics.
- Money/limiter/token/URL patterns: HIGH (prototyped and run; Python cross-check for rounding).
- Architecture and test plan: HIGH (derived from the read seams and the 209-test baseline).
- Pitfalls: HIGH for F-9 (canary e2e), redirect leak and exponent-null (all reproduced); MEDIUM for F-4 (depends on unverified 403 bodies).

**Research date:** 2026-12-02
**Valid until:** 2026-12-30 (OpenAPI is versioned `v250818`; re-extract if the page's `info.version` changes)
