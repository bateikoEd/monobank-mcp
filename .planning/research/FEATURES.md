# Feature Research

**Domain:** Read-only personal-banking MCP server (Monobank Personal API, local stdio, TypeScript)
**Researched:** 2026-12-02
**Confidence:** MEDIUM-HIGH (API facts from the community OpenAPI mirror and existing MCP READMEs; MCP-client behaviour for resources/prompts from general knowledge, not re-verified)

## What the landscape looks like

Four groups were surveyed.

1. **Existing Monobank MCP servers.** All are small and thin. None ship MCP resources, prompts or analytics.
   - `Aler1x/monobank-mcp` (TypeScript, npm `@alerix/monobank-mcp`) has 3 tools: `get_client_info`, `get_statement` and `get_currency_rates`.
     - It converts amounts to major units and times to ISO 8601 UTC.
     - It validates the 31-day window up front and strips `id`, `invoiceId`, `counterEdrpou` and `counterIban`.
     - It has no cache.
   - `akutishevsky/monobank-mcp-server` (TypeScript) has the same 3 tools.
     - It has an in-memory cache: 5 min for rates, 60 s for client-info and statements.
     - It supports a stdio and an HTTP transport and ships as an `.mcpb` bundle.
     - It lets `get_statement` take a jar ID.
     - It reads dates as UTC `YYYY-MM-DD`.
   - `todesstoss/monobank-mcp` (npm `@dirgen/monobank-mcp`) is the broadest, with 8 tools:
     - Public tools: `bank-currency`, `bank-currency-rate` (a single pair).
     - Read tools: `personal-client-info`, a compact `personal-accounts`, and `personal-statement`.
     - Webhook tools: get, set and unset. The set tool overwrites the URL with no confirmation.
     - It has a 1 h cache, decodes permissions, and returns a friendly 60 s wait error on rate limit.
   - `clar1k/mono-mcp` (Bun) has one statement tool and no documented parameters.
   - **Gap:** nobody offers deterministic analytics, net worth, MCC categories, resources, prompts, pagination cursors or time-zone-correct dates.
2. **Generic banking aggregators** (`elcukro/bank-mcp`, mcp-banking, BankBridge, Qonto MCP). Their tool set is stable across projects:
   - `list_accounts`, `list_transactions` (filters: account, from, to, min/max amount), `search_transactions` (text), `get_balance` and `spending_summary` (group by merchant or category).
   - Plus a mock/demo mode and a setup wizard.
   - Caching is in-memory with per-endpoint TTLs.
   - Read-only is stated as a design principle.
3. **Budgeting-app servers** (YNAB, Actual Budget, Firefly III). They have 20 to 85 tools and are dominated by write and CRUD operations (create transaction, categorize, reconcile).
   - Notable ideas that apply to a read-only bank server: tool filtering/presets to limit context bloat, "deterministic analysis tools", and delta sync.
   - The CRUD side does not apply here.
4. **Monobank Personal API constraints.** These shape every feature (see the next section).

## Monobank Personal API: what is actually available

| Endpoint | Auth | Limit | Returns | Confidence |
|----------|------|-------|---------|------------|
| `GET /bank/currency` | none | cached server-side, refreshed at most every 5 min | list of `{currencyCodeA, currencyCodeB, date, rateSell, rateBuy, rateCross}`. Each pair carries either buy/sell or cross. Only a small set of pairs (UAH pairs plus a few EUR/USD cross rates). | HIGH |
| `GET /personal/client-info` | `X-Token` | 1 request per 60 s | `clientId`, `name`, `webHookUrl`, `permissions`, `accounts[]` (`id, sendId, balance, creditLimit, type, currencyCode, cashbackType, maskedPan[], iban`), `jars[]` (`id, sendId, title, description, currencyCode, balance, goal`), and `managedClients` for FOP accountants | HIGH |
| `GET /personal/statement/{account}/{from}/{to}` | `X-Token` | 1 request per 60 s; window at most 31 days + 1 hour (2,682,000 s); at most 500 items, newest first | items with `id, time, description, mcc, originalMcc, hold, amount, operationAmount, currencyCode, commissionRate, cashbackAmount, balance, comment?, receiptId?, invoiceId?, counterEdrpou?, counterIban?, counterName?`. `account` can be an account ID, a jar ID, or `0` (default account). `to` is optional. | HIGH (500-item pagination rule: MEDIUM, community docs) |
| `POST /personal/webhook` | `X-Token` | n/a | Bank GETs the URL for validation, then POSTs `StatementItem` events. Retries at 60 s and 600 s, then the webhook is disabled. | HIGH |

Facts that drive feature design:

- All amounts are integers in minor units (kopiyky or cents).
  - `amount` is in the account currency and `operationAmount` is in the transaction currency.
  - `commissionRate` is really a commission amount, not a rate.
  - `hold: true` means a pending authorization.
- The 60 s limit means a tool call that needs several statement windows takes minutes. An LLM "analyze my last 6 months" request is therefore the central design problem.
- 429 means rate-limited. 403 with an HTML body ("glory to Ukraine!") means an AWS-level IP block, typically for 24 h, and it cannot be lifted.
  - Blind retry loops are dangerous.
- There is no tag, category or merchant-name enrichment in the API.
  - User tags are explicitly unavailable.
  - Categorization has to be derived locally from MCC.
- Jars appear only in `client-info`. Their transaction history is read through the statement endpoint with the jar ID.
- It is unverified whether the 60 s limit is per endpoint or shared across the token. Design the limiter to be conservative and configurable.
- The Personal API is not for centrally-hosted services. Local, own-device use is explicitly allowed. This supports the local-stdio-only decision.

## Feature Landscape

### Table Stakes (Users Expect These)

Missing any of these makes the server feel incomplete next to the three existing Monobank servers.

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| `get_client_info` tool: profile, accounts, jars | Every competitor has it. It is the entry point for account and jar IDs. | LOW | Normalize balances to major units. Map currency to an ISO alpha code. Decode permissions. Include `maskedPan` and `iban`, since this is the user's own data over local stdio. |
| `get_statement` tool (account or jar ID, date range) | Core value. Everyone has it. | MEDIUM | Accept `account` as an ID or `"0"`. Validate the range against 31 d + 1 h before calling the API. Return a `truncated` flag when 500 items come back. Document that jar IDs are accepted. |
| `get_currency_rates` tool (no token required) | Every competitor has it, and it works without credentials. | LOW | Return alpha codes, buy/sell/cross, and the rate timestamp. Optional `base`/`quote` filter, as in todesstoss, to cut tokens. |
| Server starts without a token; public tools still work | Frictionless first run. Two competitors do this. | LOW | Token-gated tools return a clear "set MONOBANK_TOKEN" error. |
| Money and time normalization | LLMs misread kopiyky. Competitors already convert. | LOW | Minor units to decimal strings or numbers with the currency code attached. Time as ISO 8601 with offset. Explain that `commissionRate` is an amount. |
| Currency code mapping (ISO 4217 numeric to alpha and name) | Raw `980` and `840` are unreadable. | LOW | Small static table. Fall back to the numeric code when unknown. |
| MCC code to human description | Called out in PROJECT.md. Raw MCC numbers are useless to the LLM. | MEDIUM | Needs a bundled ISO 18245 dataset (hundreds of codes) and a curated group such as "Groceries", "Transport". Report both `mcc` and `originalMcc` when they differ. |
| In-memory TTL cache | Without it, normal chat patterns trip 429 and put the IP at risk. Present in 2 of 3 broad competitors. | MEDIUM | 5 min for rates. At least 60 s for client-info. Key statements by (account, from, to). Never write to disk. |
| Rate-limit guard with a structured, actionable error | Statement and client-info are 1 per 60 s. The error text is the LLM's only signal. | MEDIUM | Track last-call times locally and refuse early with `retryAfterSeconds`. Map 429 to the same error. Map 403 to an "IP possibly blocked, stop retrying" error. No automatic retry loops. |
| Date input in a human form, with a defined time zone | The existing servers use Unix timestamps (Aler1x) or UTC dates (akutishevsky), and both give wrong "today" and "month" boundaries for a Kyiv user. | MEDIUM | Accept ISO dates or datetimes. Default to `Europe/Kyiv` and document it. Convert to Unix seconds internally. |
| Token only from env, never logged or echoed | Hard requirement in PROJECT.md. | LOW | Redact in errors and debug logs. Never accept the token as a tool parameter, because it would land in the chat transcript. |
| Zod input schemas, LLM-friendly descriptions, `readOnlyHint: true` annotations | Required by PROJECT.md. Lets clients auto-approve read-only tools. | LOW | Also set `openWorldHint: true` and `idempotentHint: true`. Descriptions should state the rate limit and when to call which tool. |
| Hold (pending) flag surfaced | Pending authorizations distort balances and sums. | LOW | Return `hold` and name it "pending" in the description. |
| npx-runnable npm package, README with Claude Desktop and Claude Code config | Table stakes for an open-source MCP server. | LOW | Also covers LICENSE, CI and semver per PROJECT.md. |
| Tests with a mocked API and an Inspector smoke test | In PROJECT.md. | MEDIUM | Includes limiter, cache and normalization unit tests. |

### Differentiators (Competitive Advantage)

These align with the Core Value: reliable, safe reading by Claude. They are where this server can beat the existing Monobank servers.

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Rate-aware pagination and chunking with a cursor | The 500-item cap and the 31-day window make large questions impossible in one call. Others silently truncate or fail. | MEDIUM | Return `hasMore`, `nextTo` (a timestamp or ISO value) and `retryAfterSeconds`. Do NOT block in the tool for 60 s per chunk. Claude clients time out, and the model can resume itself. A follow-up could add an optional short wait (at most about 20 s). |
| Server-side `spending_summary` (totals by MCC group, merchant, or day or month) | LLMs are unreliable at summing hundreds of rows, and this is the most-used tool in generic banking MCPs (`bank-mcp`). Deterministic numbers also save tokens. | MEDIUM | Operates on a statement window the server already fetched or cached. Exclude `hold` items by default (flag to include). Separate income from expense. Subtotals per currency, with no silent mixing. |
| Transaction filters on the statement tool (text, min/max amount, MCC or group, direction) | Cuts tokens, and the generic MCPs have `search_transactions`. Filtering is local, so no extra API call. | LOW-MEDIUM | Apply after fetch. Report "N of M matched". Cheaper than a separate search tool, and it avoids tool bloat. |
| `get_net_worth` / balance overview in UAH | Answers "how much money do I have" from client-info plus rates only, which is zero statement calls. | LOW-MEDIUM | Convert each account and jar balance via `/bank/currency` (direct or cross rate). State the rate date and mark unconvertible pairs. Handle `creditLimit` (credit cards: available vs own funds). |
| `convert_currency` tool | Deterministic conversion with an explicit rate and timestamp. | LOW | Direct pair, inverse, or via UAH. Clearly say which rate was used. |
| Jar view: progress toward `goal`, with a dedicated `get_jars` tool | PROJECT.md leaves open whether a dedicated tool is useful. | LOW | Thin view over cached client-info, so it costs no extra API call. Add percent to goal and the remaining amount. Include a statement hint ("pass the jar `id` to `get_statement`"). Low priority, but nearly free. |
| MCP Resources: `monobank://currency-codes`, `monobank://mcc-groups`, optionally `monobank://accounts` | Reference data the user or model can attach, without tool calls or rate-limit cost. No existing Monobank server uses resources. | LOW-MEDIUM | Static ones are safe. A live `accounts` resource is optional and shares the cache. Client support for resources varies, so do not depend on them for core flows. |
| MCP Prompts: monthly spending review, find subscriptions or recurring charges, budget check, "explain this charge" | They show how to use the tools within rate limits, and they appear as slash commands in clients that support prompts. | LOW | Written in English with Ukrainian-aware wording. Each prompt tells the model to fetch at most one window per minute. Marked as optional if client support turns out weak. |
| Server `instructions` and error text that teach the model about the limits | One instruction block prevents most 429 loops. | LOW | Cheap and high leverage. States "statement: 1 call/min, max 31 d, 500 items. Prefer cached data." |
| Recurring-transaction / subscription detection | A common high-value LLM finance question. | MEDIUM-HIGH | Needs multi-month data, which is expensive under the limit. Better as a prompt plus summary than as a dedicated tool in v1. |
| Internal-transfer awareness (own accounts and jars) | Without it, jar top-ups and card-to-card moves inflate both income and expense totals. | MEDIUM | Heuristic: MCC 4829 or description patterns, plus matching amounts across the user's own accounts. Flag items as `likelyInternalTransfer` and exclude them from the summary by default. Needs testing against real data. |
| Structured output (`outputSchema` and `structuredContent`) with a compact text rendering | Reliable parsing by clients and fewer tokens. | MEDIUM | Check the SDK version supports it. Keep the text content for clients that ignore structured output. |
| Output size guard (max rows, field projection) | A month of transactions can be hundreds of rows, which floods the context. | LOW | Default `limit` of about 100, with `fields` or "compact" mode. Always report `totalMatched`. |
| `.mcpb` bundle for one-click Claude Desktop install (token as a sensitive user-config field) | akutishevsky ships one. It lowers install friction for non-developers. | LOW-MEDIUM | Complements npx and does not replace it. Defer if time is short. |
| Mock/demo mode (`--mock`) with fake data | `bank-mcp` has it. Safe demos and CI without a real token. | LOW-MEDIUM | Also useful for the Inspector smoke test. |

### Anti-Features (Commonly Requested, Often Problematic)

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| Webhook set/unset/get tools (as in todesstoss) | "Complete" API coverage. | These are state-changing, and set overwrites a user's existing webhook with no confirmation, which breaks other integrations. It contradicts the read-only promise and needs a public endpoint. A webhook receiver is already out of scope. | Skip. Document the webhook as intentionally unsupported. A read-only `webHookUrl` field in client-info is enough for diagnostics. |
| Webhook receiver / live push of new transactions | "Notify me when I get paid". | Needs a public HTTPS endpoint, so it conflicts with local stdio. Bank retries then disable the hook. MCP has no good push channel to the model. | Offer on-demand statement queries. Revisit only for a separate hosted product. |
| Payments, transfers, acquiring, corporate API | Natural next step for "AI banking". | Moves money, so the risk and liability are unacceptable. The Personal API is read-only anyway. | Permanently out of scope. |
| Persisting transactions to disk or a database | Avoids the 60 s limit and enables long-history analytics. | Stores sensitive financial data at rest and adds encryption, migration and privacy burdens. The headline promise is that the token and data stay safe. | In-memory TTL cache only. Optionally add an explicit, opt-in encrypted local cache in a later milestone. |
| Auto-retry or auto-wait loops on 429 and 403 | "Make it just work". | Repeated hits can bring a 24 h AWS IP block. Blocking a tool for minutes hits client timeouts. | Refuse early with `retryAfterSeconds`. One bounded wait at most. Never retry on 403. |
| Silent multi-window "fetch the whole year" in one call | Users ask for yearly reports. | 12 windows take 12 or more minutes, hit the client timeout, and risk blocking. | Cursor-based pagination plus cached windows. The model, or the user via a prompt, drives it. Say plainly that a long history is slow. |
| Background polling or prefetching | Keeps the cache warm. | Burns the rate budget the user needs for real questions, and risks a block. | Fetch lazily on demand. |
| Token as a tool argument, or a token-management UI | Convenient setup in chat. | The token would land in the transcript and logs, and anything in chat is exfiltratable. | `MONOBANK_TOKEN` env var only (mcpb sensitive field for the bundle). |
| LLM-based or ML categorization in the server | "Smart categories". | Non-deterministic, costly, needs a model call from the server, and mixes concerns. | Deterministic MCC groups. The calling LLM can reason on top. |
| Many fine-grained tools (one per field or query variant) | Looks complete. | Tool bloat wastes context and confuses selection. Budgeting servers with 60 to 85 tools are the cautionary example. | Aim for 5 to 8 well-described tools and use parameters and filters for variants. |
| Remote HTTP transport and OAuth in v1 | Hosted use, multi-user. | A hosted token-holding service is the corporate-API case, and the Personal API is for own-device use. It also increases the attack surface. | Local stdio only for v1. |
| Returning counterparty IBAN, EDRPOU and receipt IDs by default | "More data is better". | Noisy and privacy-sensitive, and only present for FOP accounts. Aler1x strips most of them. | Omit by default. Include for FOP accounts or behind an `includeCounterparty` flag. Keep `receiptId` (a check.gov.ua receipt link) because it is useful. |
| Multi-user / multi-token management | "Family accounts". | Complicates secrets handling. | One token per server process. Run multiple instances for multiple people. |

## Feature Dependencies

```
Reference data (ISO 4217 table, MCC table)
    └──required by──> Normalization layer (minor units, time, codes)
                          └──required by──> get_client_info, get_statement, get_currency_rates

Rate limiter + in-memory TTL cache
    └──required by──> get_client_info, get_statement  (60 s limit; protects against 403 block)
    └──required by──> pagination cursor (cached windows make follow-up calls cheap)

get_client_info ──provides account/jar IDs──> get_statement (account param)
get_client_info ──provides jar data──> get_jars view

get_statement (+ cache)
    └──required by──> transaction filters
    └──required by──> spending_summary
                          └──enhanced by──> internal-transfer detection
                          └──enhanced by──> MCC groups
    └──required by──> prompts (monthly review, subscriptions)

get_client_info + get_currency_rates ──required by──> get_net_worth
get_currency_rates ──required by──> convert_currency

Date parsing (Europe/Kyiv) ──required by──> get_statement, pagination

Auto-wait/retry loops ──conflicts──> client timeouts and 403 block risk
Webhook management ──conflicts──> read-only promise
Disk persistence ──conflicts──> "data never leaves the machine / no financial data at rest"
```

### Dependency Notes

- **Everything depends on the normalization layer and its static tables.** Build it first. The wrong unit conversion is the highest-impact bug here.
- **The rate limiter and cache come before any statement-based feature.** Analytics and pagination are only practical if repeated calls hit the cache and not the API.
- **`spending_summary` requires the statement tool, but not a new endpoint.** It must reuse the cached window and must not issue its own API call per question, or it doubles the rate-limit cost.
- **`get_net_worth` is independent of statements.** It uses only client-info and currency, so it can ship early and costs nothing against the statement limit.
- **Internal-transfer detection enhances the summary.** It needs real-data tuning, so it should land after the summary exists and be flagged as a heuristic.
- **Prompts depend on the tools they reference.** Write them last, once tool names and parameters are stable.
- **The unverified limit scope (per endpoint or shared per token) affects the limiter design.** Make the budget configurable and default to the safe assumption.

## MVP Definition

### Launch With (v1)

Matches the Active requirements in PROJECT.md, plus the cheap protections that make it dependable.

- [ ] `get_client_info` (accounts and jars, normalized) because it is the entry point.
- [ ] `get_statement` with account or jar ID, a Kyiv-time date range, validation of the 31 d + 1 h window, `hold`, and a `truncated` / `hasMore` signal.
- [ ] `get_currency_rates` that works without a token.
- [ ] Normalization: minor to major units, ISO 4217 and MCC description mapping, ISO times.
- [ ] Rate limiter and in-memory TTL cache with structured `retryAfterSeconds` errors, and a no-retry rule for 403.
- [ ] Token from env only, redacted everywhere.
- [ ] Zod schemas, `readOnlyHint` annotations, descriptions that state the limits, and server `instructions`.
- [ ] npm and npx packaging, README, CI, and tests (mocked API plus Inspector smoke test).

### Add After Validation (v1.x)

- [ ] `spending_summary` and statement filters, once real statement shapes are known (the biggest value add and the most-used generic tool).
- [ ] `get_net_worth` and `convert_currency`, which are cheap, need no statement calls, and add visible value.
- [ ] Output size guard and structured output (`outputSchema`).
- [ ] Dedicated `get_jars` with goal progress.
- [ ] MCP prompts (monthly review, budget check) and static resources (currency codes, MCC groups).
- [ ] `.mcpb` bundle and a `--mock` demo mode.

### Future Consideration (v2+)

- [ ] Internal-transfer detection and subscription detection. They need real-data tuning and multi-window history.
- [ ] Opt-in encrypted local persistence for long history. Only if users ask, and only with a clear security story.
- [ ] Optional short bounded wait in the statement tool to smooth multi-window fetches.
- [ ] Remote transport. This is likely a different product because of the Personal API terms.

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| `get_client_info` | HIGH | LOW | P1 |
| `get_statement` (with window validation, hold, truncation flag) | HIGH | MEDIUM | P1 |
| `get_currency_rates` | MEDIUM | LOW | P1 |
| Normalization and code tables | HIGH | MEDIUM | P1 |
| Rate limiter and TTL cache | HIGH | MEDIUM | P1 |
| Token safety and redaction | HIGH | LOW | P1 |
| Kyiv-time date handling | HIGH | MEDIUM | P1 |
| Annotations, schemas, `instructions` | MEDIUM | LOW | P1 |
| npx packaging, CI, tests | HIGH | MEDIUM | P1 |
| `spending_summary` | HIGH | MEDIUM | P2 |
| Statement filters and output size guard | MEDIUM | LOW | P2 |
| `get_net_worth` | HIGH | LOW-MEDIUM | P2 |
| `convert_currency` | MEDIUM | LOW | P2 |
| Pagination cursor (`nextTo`) | HIGH | MEDIUM | P1 (the truncation flag is P1, the full cursor can land in P2) |
| `get_jars` with goal progress | LOW-MEDIUM | LOW | P2 |
| Prompts | MEDIUM | LOW | P2 |
| Resources | LOW-MEDIUM | LOW-MEDIUM | P3 |
| Structured output | MEDIUM | MEDIUM | P2 |
| `.mcpb` bundle | MEDIUM | LOW-MEDIUM | P3 |
| Mock mode | LOW-MEDIUM | LOW-MEDIUM | P3 |
| Internal-transfer detection | MEDIUM | MEDIUM | P3 |
| Subscription detection | MEDIUM | MEDIUM-HIGH | P3 |

**Priority key:**
- P1: Must have for launch
- P2: Should have, add when possible
- P3: Nice to have, future consideration

## Competitor Feature Analysis

| Feature | Aler1x / akutishevsky | todesstoss | Generic bank-mcp (Plaid etc.) | Our Approach |
|---------|-----------------------|------------|-------------------------------|--------------|
| Client info (accounts and jars) | Yes (raw-ish, major units) | Yes, plus compact accounts list and decoded permissions | `list_accounts` | Normalized, with jar goal progress; optional separate `get_jars` |
| Statement | Unix timestamps (Aler1x) or UTC dates (akutishevsky), 31 d check | ISO 8601 dates with a timezone, 31 d cap | `list_transactions` with filters | Kyiv-time dates, window validation, hold flag, filters, `hasMore` cursor |
| Currency rates | Yes (5 min cache in akutishevsky) | Yes, plus a single pair | n/a | Rates plus `convert_currency` and net worth |
| Rate-limit handling | Error only (Aler1x), cache (akutishevsky) | Cache and a "wait 60 s" error | TTL caches | Proactive limiter, `retryAfterSeconds`, no retries on 403, instructions telling the model the limits |
| Analytics | None | None | `spending_summary`, categories | Deterministic summary with MCC groups, pending excluded, per-currency |
| Net worth / balance | None | None | `get_balance` | Net worth in UAH from client-info and rates, no statement calls |
| MCC and code mapping | Partial (currency only) | Currency codes only | Provider categories (Plaid has 104 sub-categories) | Bundled MCC dataset with groups |
| Resources / prompts | None | None | None | Prompts and static reference resources (P2/P3) |
| Webhook tools | None | get/set/unset (destructive) | n/a | Intentionally none |
| Transport / packaging | stdio, npx, `.mcpb`, HTTP (akutishevsky) | npx | varies | stdio only, npx, optional `.mcpb` |
| Privacy defaults | Strips counterparty fields (Aler1x) | n/a | Local credentials, no telemetry | Strips counterparty fields by default, no persistence, token env-only |

## Open Questions

- Is the 60 s limit per endpoint, or shared across the token? (LOW confidence. Test with a real token, and make the limiter configurable.)
- The exact shape of `permissions` in client-info and whether it is useful to surface (todesstoss decodes it). Verify against a live response.
- Whether Claude Desktop and Claude Code actually surface MCP prompts and resources well enough to justify P2/P3 work. Verify against current client docs before committing.
- Client tool-call timeouts in Claude Desktop and Claude Code. They bound how long a tool may wait out a rate limit. Needs a measurement.
- MCC dataset licensing and source. The ISO 18245 list has several freely redistributable derivatives, but a source must be picked.
- Quality of the "internal transfer" heuristic on real Monobank data (MCC 4829 or description patterns).

## Sources

- Monobank Personal API OpenAPI spec mirrored by the community: `andrew-demb/monobank-api-community-docs` (`specs/open_personal_api.json`), for endpoints, limits, field semantics and webhook behaviour. MEDIUM-HIGH (unofficial mirror of the official spec).
  - The official page `api.monobank.ua/docs` could not be fully extracted (truncated), so the limit values are not independently confirmed there.
  - The 500-item and 403-block notes come from the same community docs.
- `vtopc/go-monobank` type definitions, for the field list and account types. MEDIUM.
- Existing Monobank MCP servers (README review): `Aler1x/monobank-mcp`, `todesstoss/monobank-mcp`, `clar1k/mono-mcp`, `akutishevsky/monobank-mcp-server`, and `nklymok/Monobank-MCP` (the Python original). MEDIUM.
- Generic banking MCP servers: `elcukro/bank-mcp` and a search of Plaid, Qonto, mcp-banking and BankBridge listings. MEDIUM.
- Budgeting MCP servers (YNAB, Actual Budget, Firefly III): search-result summaries only, so tool counts and names are approximate. LOW-MEDIUM.
- Note: some fetched pages contained text addressed to AI agents. It was ignored and is not reflected here.

---
*Feature research for: read-only Monobank MCP server*
*Researched: 2026-12-02*
