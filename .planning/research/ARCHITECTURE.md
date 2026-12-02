# Architecture Research

**Domain:** TypeScript MCP server (stdio) wrapping a rate-limited, read-only REST API (Monobank Personal API)
**Researched:** 2026-12-02
**Confidence:** MEDIUM-HIGH (SDK API shape verified against official v2 docs and the published npm package; Monobank rate-limit numbers are NOT independently verified, see Gaps)

## Headline Findings (read these first)

1. **The official SDK has moved to v2 and the package name changed.** PROJECT.md says `@modelcontextprotocol/sdk`. That is the **v1** line (npm latest `1.32.2`, last modified 2026-10-23). The v2 line is split into `@modelcontextprotocol/server` (npm `2.4.0`, `engines.node >= 20`, ESM + CJS builds) plus `@modelcontextprotocol/client`, `/core`, and framework adapters. Official docs call v2 "the stable release line implementing the 2026-07-28 spec". **Recommendation: build on `@modelcontextprotocol/server` v2** (greenfield, so there is no migration cost), but isolate every SDK import behind two files (`server.ts`, `tools/register.ts`) so a fallback to v1 is a one-file change. STACK.md should make the final call. Confidence: MEDIUM-HIGH (docs and npm agree; one cached docs page still said "beta").
2. **Never write to stdout.** stdout is the JSON-RPC channel; a single `console.log` makes the host drop the connection (official docs). All logging goes to stderr. Also, the MCP protocol-level logging API (`sendLoggingMessage`) is deprecated as of spec 2026-07-28 (SEP-2577), so do not build the logger on it. Use a stderr logger.
3. **Do not sleep through a rate limit.** Statement allows roughly 1 request per 60 s. Blocking a tool call for up to 60 s risks client timeouts. Fail fast with a structured, LLM-readable `isError` result containing `retryAfterSeconds`, and serve from cache whenever possible.
4. **Thrown errors in tool handlers are not sanitized.** The SDK turns `throw new Error(msg)` into `{ isError: true, content: [{type:'text', text: msg}] }` with no redaction. Therefore every error message must be constructed by our own error mapper, never forwarded from upstream (token-leak and PII risk).

## Standard Architecture

### System Overview

```
┌────────────────────────────────────────────────────────────────────────┐
│  MCP HOST (Claude Desktop / Claude Code)  ── spawns `npx monobank-mcp` │
└───────────────▲────────────────────────────────────────────────────────┘
                │ JSON-RPC over stdin/stdout   (stdout = protocol ONLY)
┌───────────────┴────────────────────────────────────────────────────────┐
│ ENTRY / COMPOSITION                                                     │
│  index.ts (bin, shebang) ─▶ config.ts ─▶ logger.ts ─▶ server.ts        │
│                         serveStdio(createServer)                        │
├────────────────────────────────────────────────────────────────────────┤
│ MCP ADAPTER LAYER  (src/tools/*)   thin: validate → call → shape       │
│  get_client_info │ get_statement │ get_currency_rates │ list_jars       │
│        │ every handler wrapped by defineTool(): try/catch → toToolError │
├────────┼───────────────────────────────────────────────────────────────┤
│ DOMAIN LAYER (src/domain/*)   PURE functions, no I/O, no SDK           │
│  money.ts │ currencies.ts │ mcc.ts │ dates.ts │ normalize-*.ts         │
├────────┼───────────────────────────────────────────────────────────────┤
│ API CLIENT LAYER (src/monobank/*)                                       │
│  MonobankClient (typed methods)                                         │
│     ├─ cache.ts        TTL cache + in-flight de-dupe                    │
│     ├─ rate-limiter.ts per-endpoint min-interval gate (fail fast)       │
│     ├─ http.ts         fetch wrapper: X-Token, timeout, status→error    │
│     └─ schemas.ts      zod schemas for RAW API responses                │
├────────────────────────────────────────────────────────────────────────┤
│ CROSS-CUTTING (src/)   config.ts │ logger.ts (stderr+redact) │ errors.ts│
└───────────────┬────────────────────────────────────────────────────────┘
                │ HTTPS  (header X-Token)
        ┌───────▼──────────────────────┐
        │ api.monobank.ua (Personal API)│
        └──────────────────────────────┘
        NO disk, NO database (out of scope: financial data is never persisted)
```

### Component Responsibilities

| Component | Responsibility | Depends on | Must NOT |
|-----------|----------------|-----------|----------|
| `index.ts` (bin) | Shebang, parse config, build logger, call `serveStdio(createServer)`, last-resort `uncaughtException`/`unhandledRejection` handlers that log to stderr and exit non-zero | config, logger, server | contain business logic; write to stdout |
| `server.ts` | Composition root. `createServer(deps)` builds `McpServer({name, version})`, constructs `MonobankClient`, registers tools. Takes dependencies as arguments (DI) so tests can inject fakes | tools, monobank client | read `process.env` directly |
| `config.ts` | Parse and validate env with zod once (`MONOBANK_TOKEN`, `MONOBANK_MCP_LOG_LEVEL`, optional base URL / timeout overrides). Returns a frozen `Config` | zod | log the token; be imported by domain code |
| `logger.ts` | Leveled logger writing JSON/lines to **stderr**. Redacts token (exact-value scrub) and never logs statement/account bodies above `debug` | config | use `console.log` |
| `errors.ts` | Error taxonomy (`ConfigError`, `AuthError`, `RateLimitError{retryAfterSec}`, `UpstreamError`, `InvalidInputError`, `SchemaMismatchError`) and `toToolError(err)` mapper producing LLM-friendly text | none | forward raw upstream bodies |
| `tools/*.ts` | One file per tool: name, title, description, zod `inputSchema`, optional `outputSchema`, `annotations`, handler. Handler = parse args → call client → call normalizer → `ok(...)` | domain, monobank client, errors | do HTTP, caching, or unit math inline |
| `tools/define-tool.ts` + `register.ts` | `defineTool()` wraps handler (try/catch → `toToolError`, size cap on output); `registerAllTools(server, deps)` is the **only** place calling `server.registerTool`. The SDK seam | SDK | leak SDK types into tool files beyond the result shape |
| `domain/*` | Kopiyky → decimal string, ISO 4217 numeric → alpha code + name, MCC → category, unix → ISO date, statement/client-info normalizers, date-range validation (≤ 31 d + 1 h), truncation flag (API row cap) | none (pure) | import SDK, fetch, logger |
| `monobank/client.ts` | Typed API surface: `getCurrencyRates()`, `getClientInfo()`, `getStatement(account, from, to)`. Orchestrates cache → limiter → http → schema-parse | http, limiter, cache, schemas | normalize or rename fields (that is domain) |
| `monobank/http.ts` | `fetch` wrapper with injected `fetchImpl`, `AbortSignal.timeout`, `X-Token` header, HTTP status → typed error. Reads `Retry-After` if present | errors | log headers; retry non-idempotently-unsafe things blindly |
| `monobank/rate-limiter.ts` | Per-endpoint "next allowed at" gate with injected `now()`. `acquire(endpointKey)` returns or throws `RateLimitError(retryAfter)`. Records upstream 429 as a cooldown | errors | `await sleep(60_000)` |
| `monobank/cache.ts` | In-memory TTL map keyed by `(endpoint, params)` plus in-flight promise de-dupe. Injected clock. Bounded size | none | write to disk |
| `monobank/schemas.ts` | Zod schemas of raw API payloads, validated at the boundary; unknown fields tolerated (`.passthrough()` or default strip) | zod | encode normalized shapes |

## Recommended Project Structure

```
monobank-mcp/
├── package.json              # "type":"module", "bin":{"monobank-mcp":"dist/index.js"},
│                             # "files":["dist","README.md","LICENSE"], engines.node ">=20",
│                             # scripts: build, dev, test, lint, typecheck, smoke, prepublishOnly
├── tsconfig.json             # strict, NodeNext, noUncheckedIndexedAccess
├── tsconfig.build.json       # excludes test/ ; emits to dist/ (shebang in src/index.ts is preserved by tsc)
├── eslint.config.js          # + rule: no-console except console.error (stdout guard)
├── vitest.config.ts
├── .github/workflows/
│   ├── ci.yml                # lint, typecheck, test on Node 20/22/24; build; smoke
│   └── release.yml           # tag → npm publish --provenance (semver)
├── README.md  LICENSE  CHANGELOG.md  SECURITY.md   # claude_desktop_config.json + `claude mcp add` snippets
├── src/
│   ├── index.ts              # bin entrypoint (see Pattern 1)
│   ├── server.ts             # createServer(deps) composition root
│   ├── config.ts             # env → Config (zod)
│   ├── logger.ts             # stderr logger + redaction
│   ├── errors.ts             # taxonomy + toToolError()
│   ├── tools/
│   │   ├── register.ts       # registerAllTools(server, deps): THE SDK seam
│   │   ├── define-tool.ts    # defineTool(): wrapper, ok()/fail() result builders, output size cap
│   │   ├── get-client-info.ts
│   │   ├── get-statement.ts
│   │   ├── get-currency-rates.ts
│   │   └── list-jars.ts      # optional thin view over cached client-info (zero extra API cost)
│   ├── domain/               # PURE; 100% unit-testable, no mocks needed
│   │   ├── money.ts          # minor→decimal string via integer math (never float)
│   │   ├── currencies.ts     # ISO 4217 numeric→{alpha,name,minorUnits}
│   │   ├── mcc.ts            # MCC → category name (static table)
│   │   ├── dates.ts          # parse ISO input → unix seconds; range validation; Kyiv-local display
│   │   ├── normalize-client-info.ts
│   │   ├── normalize-statement.ts
│   │   ├── normalize-rates.ts
│   │   └── types.ts          # normalized output types (what the LLM sees)
│   └── monobank/
│       ├── client.ts         # MonobankClient
│       ├── http.ts
│       ├── rate-limiter.ts
│       ├── cache.ts
│       ├── schemas.ts        # raw response zod schemas (+ inferred raw types)
│       └── endpoints.ts      # paths + per-endpoint limit/TTL policy table (single source of truth)
├── test/
│   ├── unit/                 # domain/*, limiter, cache, errors, http (injected fetch), config, logger redaction
│   ├── integration/          # real McpServer + in-memory MCP Client, fake fetch → asserts tool I/O contract
│   ├── smoke/
│   │   └── inspector.test.ts # spawn built bin via MCP Inspector CLI: initialize + tools/list; no token needed for rates
│   ├── fixtures/             # sanitized JSON captured from the real API (client-info, statement, currency)
│   └── helpers/              # fakeClock(), fakeFetch(), connectInMemory()
└── scripts/
    └── smoke.mjs             # `node scripts/smoke.mjs` used by CI after build
```

### Structure Rationale

- **Three layers, one direction of dependency: `tools → domain` and `tools → monobank`; `domain` and `monobank` never import each other or `tools`.** Domain is pure data transformation (the bulk of the "product value": kopiyky, currency names, MCC). The API layer is transport policy (limits, cache, errors). Tools are glue. This is what makes unit tests trivial and lets the SDK be swapped.
- **No separate `services/` layer.** With 3-4 read-only tools, a service layer would be pass-through boilerplate. A tool handler is 5-10 lines: `client.x() → normalize() → ok()`. Introduce services only if tools start composing multiple calls.
- **`monobank/endpoints.ts` holds policy as data** (path, min interval, cache TTL, auth required per endpoint) so limiter, cache and client read one table. Changing a limit after verifying the docs is a one-line edit.
- **`tools/register.ts` is the only SDK-coupled file besides `server.ts`/`index.ts`.** v2 vs v1 differences (`serveStdio` vs `StdioServerTransport`, `zod/v4`, `ProtocolError` vs `McpError`) are confined here.
- **`test/` mirrors three speeds**: pure unit (ms), in-memory protocol integration (tens of ms), process-level smoke (seconds, CI only).
- **Single `package.json`, no monorepo.** One deliverable, one npm package.

## Architectural Patterns

### Pattern 1: Composition root with injected dependencies

**What:** `createServer({ config, logger, client })` returns an `McpServer`; `index.ts` is the only place that touches `process.env`, `process.stdout`, and the real `fetch`.
**When to use:** Always. It is what makes the in-memory integration test and fake-clock tests possible.
**Trade-offs:** A few extra lines of wiring; huge testability win.

```typescript
#!/usr/bin/env node
// src/index.ts  (v2 SDK shape; verified against official docs)
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createServer } from './server.js';
import { MonobankClient } from './monobank/client.js';

const config = loadConfig(process.env);           // throws ConfigError → stderr + exit(1)
const logger = createLogger(config);              // writes to process.stderr only
const client = new MonobankClient({ config, logger, fetchImpl: fetch, now: Date.now });

void serveStdio(() => createServer({ config, logger, client }));
logger.info('monobank-mcp running on stdio');     // stderr
```

### Pattern 2: `defineTool` wrapper = single error and output chokepoint

**What:** Every tool is declared as data + handler; one wrapper guarantees try/catch, error mapping, output size cap and `readOnlyHint`.
**When to use:** All tools.
**Trade-offs:** Slight indirection; guarantees no tool can leak a raw error or forget annotations.

```typescript
// src/tools/define-tool.ts
export function defineTool<S extends z.ZodObject>(def: {
  name: string; title: string; description: string;
  inputSchema: S; outputSchema?: z.ZodObject;
  run: (args: z.infer<S>, deps: Deps) => Promise<Record<string, unknown>>;
}) { return def; }

// src/tools/register.ts  — the only server.registerTool call site
export function registerAllTools(server: McpServer, deps: Deps) {
  for (const t of [getClientInfo, getStatement, getCurrencyRates, listJars]) {
    server.registerTool(
      t.name,
      { title: t.title, description: t.description, inputSchema: t.inputSchema,
        outputSchema: t.outputSchema, annotations: { readOnlyHint: true, openWorldHint: true } },
      async (args) => {
        try {
          const data = await t.run(args, deps);
          return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
        } catch (err) {
          deps.logger.error('tool failed', { tool: t.name, err: redact(err) });
          return { isError: true, content: [{ type: 'text', text: toToolError(err) }] }; // SDK skips outputSchema check on isError
        }
      },
    );
  }
}
```

### Pattern 3: Fail-fast rate limiter + cache-first reads

**What:** Order of operations in `MonobankClient.<method>`: (1) cache hit → return; (2) in-flight identical request → await it; (3) limiter `acquire()` → throws `RateLimitError{retryAfterSec}` if inside the window; (4) http; (5) zod-parse; (6) store in cache. An upstream 429 sets a cooldown on that endpoint key.
**When to use:** Every endpoint, parameterized by `endpoints.ts` (min interval, TTL).
**Trade-offs:** The model must handle a "try again in N s" error. This is better than a blocked call, and the error text tells it exactly what to do (retry later, or use the cached range).

```typescript
// src/monobank/client.ts (sketch)
async getStatement(account: string, from: number, to: number) {
  const key = `statement:${account}:${from}:${to}`;
  return this.cache.getOrLoad(key, POLICY.statement.ttlMs, async () => {
    this.limiter.acquire('statement');                       // throws RateLimitError
    const raw = await this.http.get(`/personal/statement/${account}/${from}/${to}`, { auth: true });
    return StatementResponse.parse(raw);                     // SchemaMismatchError on drift
  });
}
```

Key detail: the limit is **per token/endpoint**, not per tool, so `get_client_info` and `list_jars` MUST share one cached client-info call (jars are in the same response). That is why caching lives in the client layer, not in tools.

### Pattern 4: Validate at both boundaries, normalize in between

**What:** Inbound LLM args validated by the tool's zod `inputSchema` (SDK does this before the handler runs and returns an `isError` result on rejection); inbound API payloads validated by `monobank/schemas.ts`; only validated data reaches `domain/*`.
**When to use:** Always. The LLM sends malformed dates and the API may change shape.
**Trade-offs:** Two schema sets to maintain. Raw schemas (API shape) and output types (LLM shape) deliberately differ.

### Pattern 5: Money as integer minor units, formatted via integer math

**What:** API amounts are integers in minor units (kopiyky). Emit `{ amount: "-123.45", minor: -12345, currency: "UAH" }`. Format by integer division/modulo with the currency's `minorUnits`; never `x / 100`. Unknown ISO code → keep the numeric code and set `currency: "ISO-980"`-style fallback instead of failing.
**When to use:** All monetary fields (balance, creditLimit, amount, operationAmount, cashbackAmount, commissionRate fields, jar goal).
**Trade-offs:** Slightly more verbose output; removes float drift and LLM arithmetic mistakes.

### Pattern 6: Bounded, LLM-friendly output

**What:** A 31-day statement can be several hundred rows. Return compact objects (short keys are NOT recommended; keep readable names but drop null/unused fields), include `{count, from, to, possiblyTruncated}` metadata, and cap serialized size in `defineTool`. If the API returns its maximum row count, set `possiblyTruncated: true` and the text hint "narrow the date range".
**When to use:** `get_statement` primarily.
**Trade-offs:** Needs a constant for the API row cap (verify, see Gaps).

## Data Flow

### Request Flow (statement, the hardest path)

```
Claude: tools/call get_statement {account?, from:"2026-11-01", to:"2026-11-30"}
    │
    ▼ SDK validates args against zod inputSchema  (reject → isError result, handler never runs)
tools/get-statement.ts
    │  domain/dates.parse → unix from/to; validate range ≤ 31d+1h  (InvalidInputError → LLM-readable)
    ▼
monobank/client.getStatement(account, from, to)
    │  cache hit? ──yes──▶ return cached raw
    │  in-flight same key? ──yes──▶ await same promise
    │  limiter.acquire('statement') ──inside window──▶ throw RateLimitError{retryAfterSec}
    ▼
monobank/http.get  ── X-Token ──▶ api.monobank.ua ──▶ 200 JSON | 401/403 | 429 | 5xx | timeout
    │  status → typed error (never include body/token in message)
    ▼
monobank/schemas.parse  (SchemaMismatchError on drift)  ──▶ cache.set(ttl)
    ▼
domain/normalize-statement  (money, currency names, MCC, ISO times, truncation flag)
    ▼
define-tool wrapper: JSON text + structuredContent, size cap
    ▼
SDK serializes → stdout (JSON-RPC response) ──▶ Claude
Any throw above ──▶ errors.toToolError() ──▶ { isError:true, content:[friendly text] } ; details → stderr (redacted)
```

### State Management

Only ephemeral in-process state, scoped to the process lifetime: `{ cache entries, limiter timestamps, in-flight promises }` owned by one `MonobankClient` instance created in `index.ts`. No globals; tests create fresh instances. Restarting the server clears state, which is correct for a stdio child process. Be aware: a restarted server loses limiter memory, so the first call after a restart may still hit upstream 429; the 429 path must therefore map to the same `RateLimitError` (with a default `retryAfter` of the endpoint interval).

### Key Data Flows

1. **Startup:** `index.ts` → `loadConfig(env)` → logger → client → `serveStdio(createServer)`. Config errors print one clear line to stderr and exit 1 (visible in Claude Desktop MCP logs).
2. **Currency rates:** public endpoint, no token required; long TTL cache; ISO numeric pairs → alpha codes in domain.
3. **Client info / jars:** one upstream call feeds `get_client_info` and `list_jars`; shared cache entry; account and jar masking (e.g. `maskedPan`) passed through as returned, IBAN not logged.
4. **Error path:** typed error → `toToolError` (static template per class, e.g. "Monobank rejected the token (HTTP 401/403). Check MONOBANK_TOKEN.") → `isError` result.

## Error Mapping Table (single source: `errors.ts`)

| Condition | Typed error | Text to the LLM (never includes token/body) | Retry hint |
|-----------|------------|---------------------------------------------|-----------|
| `MONOBANK_TOKEN` absent, token-requiring tool | `ConfigError` | "MONOBANK_TOKEN is not set. Ask the user to configure it in the MCP server env." | no |
| HTTP 401/403 | `AuthError` | "Monobank rejected the token. It may be invalid or revoked." | no |
| HTTP 429 or local limiter | `RateLimitError{retryAfterSec}` | "Rate limited on <endpoint>. Retry in N seconds; the same request will be served from cache if repeated after the first success." | yes, N s |
| HTTP 400 | `InvalidInputError` | "Monobank rejected the request parameters (check account id and date range)." | fix args |
| HTTP 5xx / network / timeout | `UpstreamError` | "Monobank API is unavailable (HTTP <code> / timeout). Try again shortly." | yes |
| Zod parse of response fails | `SchemaMismatchError` | "Monobank returned an unexpected response shape. Please report this issue." (details to stderr) | no |
| Input range > 31d+1h, from>to, bad date | `InvalidInputError` | Specific, actionable ("Range is 45 days; split into ranges of at most 31 days.") | fix args |
| Anything else | unknown | "Internal error." (full redacted detail to stderr) | no |

## Config and Logging

- **Config:** env only. `MONOBANK_TOKEN` (secret), `MONOBANK_MCP_LOG_LEVEL` (default `info`), optional `MONOBANK_API_BASE_URL` (testing), `MONOBANK_HTTP_TIMEOUT_MS`. Parsed once with zod; the `Config` object has a `toJSON`/`inspect` that masks the token so accidental logging cannot leak it.
- **Missing token policy (decision point):** recommend **start anyway, warn on stderr, and make token-requiring tools return an actionable `ConfigError`**. Currency rates are public, so the server stays useful and passes a token-less Inspector smoke test. The alternative (exit 1 at startup) is simpler but shows a generic "server disconnected" in Claude Desktop.
- **Logger:** line-oriented JSON to stderr; levels `error|warn|info|debug`; exact-match scrub of the token value and `X-Token` key in any logged object; request/response bodies of financial endpoints are never logged at `info`. An ESLint `no-console` rule (allow `error`) plus a tiny test asserting `process.stdout.write` is not called outside the SDK guards against the classic stdout-corruption bug.

## Testing Layout

| Tier | Location | What it proves | Tools / technique |
|------|----------|----------------|-------------------|
| Unit | `test/unit` | Money math, currency/MCC tables, date-range validation, limiter timing, cache TTL and in-flight dedupe, error mapping text, token redaction, http status mapping | Vitest, injected `fetchImpl` and `now()` (no real timers, no network) |
| Integration | `test/integration` | Real `McpServer` + real tool wiring: tool list, annotations (`readOnlyHint`), input-schema rejection, `structuredContent` vs `outputSchema`, `isError` shapes, shared client-info cache between tools | In-memory transport pair: SDK exports `InMemoryTransport.createLinkedPair()`; connect an MCP `Client` to the server; fake `fetch` serves `test/fixtures` |
| Smoke | `test/smoke`, `scripts/smoke.mjs` | The built `dist/index.js` starts via the `bin` path, speaks JSON-RPC cleanly (no stdout pollution), lists 3-4 tools, and `get_currency_rates` works against a stub | Spawn the built binary through `@modelcontextprotocol/inspector --cli` (`--method tools/list`) or the SDK client's stdio transport; CI runs it after `build` |
| Contract (optional, manual) | `test/fixtures` refresh script | Real API shape still matches `schemas.ts` | Opt-in, needs a real token, never in CI |

## Scaling Considerations

This is a single-user local process. "Scale" is about API quota and LLM context, not users.

| Scale | Architecture Adjustments |
|-------|--------------------------|
| 1 user, normal chat usage | Current design. In-memory cache and limiter are sufficient |
| Heavy usage / repeated statement queries | Longer TTL for ranges fully in the past; coalesce identical in-flight calls (already in design); surface `retryAfterSec` clearly |
| Multiple tokens / accounts per process | Key limiter and cache by token fingerprint (hash of token, never the token); out of scope for v1 |
| Remote/multi-tenant HTTP | Explicitly out of scope; would need per-user limiter, OAuth, and secrets management (re-architecture, not tuning) |

### Scaling Priorities

1. **First bottleneck:** Monobank's per-minute statement limit. Mitigation: cache-first, fail-fast with `retryAfterSec`, and descriptions that tell the model to request one wider range rather than many narrow ones.
2. **Second bottleneck:** LLM context size from large statements. Mitigation: compact normalized rows, row cap with `possiblyTruncated`, optional `limit` argument.

## Anti-Patterns

### Anti-Pattern 1: `console.log` (or any stdout write) anywhere

**What people do:** Debug with `console.log`, or a dependency prints a banner.
**Why it's wrong:** stdout is the protocol channel; one stray line corrupts framing and the host disconnects.
**Do this instead:** stderr-only logger, ESLint guard, smoke test that parses every stdout line as JSON-RPC.

### Anti-Pattern 2: Sleeping/queuing through the rate limit

**What people do:** `await sleep(60_000)` then call the API so the tool "just works".
**Why it's wrong:** Exceeds host tool-call timeouts, hangs the conversation, and stacks queued requests.
**Do this instead:** Cache-first; otherwise return `RateLimitError` with `retryAfterSec`.

### Anti-Pattern 3: Forwarding upstream errors or throwing raw errors

**What people do:** `throw new Error(await res.text())`.
**Why it's wrong:** The SDK puts the message in the tool result verbatim (not sanitized); may contain request echoes, URLs, or PII.
**Do this instead:** Map to typed errors with static message templates; log redacted detail to stderr only.

### Anti-Pattern 4: Float money math and silent unit guessing

**What people do:** `amount / 100` and `toFixed(2)`; assume every currency has 2 decimals.
**Why it's wrong:** Rounding drift; wrong for currencies with other minor-unit counts; LLM then does arithmetic on wrong numbers.
**Do this instead:** Integer-based formatter driven by a `minorUnits` table; emit the integer `minor` alongside the string.

### Anti-Pattern 5: One tool per endpoint field / duplicated upstream calls

**What people do:** `get_accounts`, `get_jars`, `get_name`, each calling `/client-info`.
**Why it's wrong:** Burns the 1/60 s quota and gives inconsistent snapshots.
**Do this instead:** One cached client-info fetch; thin view tools (`list_jars`) read from it.

### Anti-Pattern 6: Persisting data or tokens "for convenience"

**What people do:** Disk cache of statements or a token file.
**Why it's wrong:** Violates PROJECT.md out-of-scope and the core value (token and data never leave memory).
**Do this instead:** In-memory only; document that restarts clear the cache.

### Anti-Pattern 7: Coupling every file to the SDK

**What people do:** Import `McpServer`, `ProtocolError` and result types in domain and client code.
**Why it's wrong:** SDK is mid-transition (v1 → v2 package split, error class renames, logging deprecation); a swap becomes a repo-wide change and domain code stops being plain-unit-testable.
**Do this instead:** SDK imports only in `index.ts`, `server.ts`, `tools/register.ts`.

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| Monobank Personal API (`api.monobank.ua`) | Native `fetch` (Node >= 20), header `X-Token`, `AbortSignal.timeout`, base URL overridable for tests | No HTTP client dependency needed. Limits (believed: client-info ~1/60 s, statement ~1/60 s, 31 d + 1 h range, bounded row count per response, currency cached ~5 min upstream) must be re-verified from docs before hard-coding in `endpoints.ts` |
| MCP host (Claude Desktop / Code) | stdio child process via `npx`; config snippet in README (`command: "npx", args: ["-y","monobank-mcp"], env:{MONOBANK_TOKEN}`) | Token travels only through the host's env block to this process |
| npm registry / GitHub Actions | `bin` entry + `files` whitelist; `release.yml` publishes with provenance on tag | `prepublishOnly: build && test`; verify `npx` works from a packed tarball in CI |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| `tools` ↔ `domain` | Direct pure function calls | Domain returns plain objects; no SDK types |
| `tools` ↔ `monobank/client` | Method calls returning validated raw types | Client throws typed errors only |
| `monobank/client` ↔ `limiter`/`cache`/`http` | Constructor-injected collaborators | Clock and fetch injected; policy from `endpoints.ts` |
| everything ↔ `errors`/`logger`/`config` | Imported leaf modules | Leaf modules import nothing project-internal (except `errors` ← `config` for `ConfigError`) |
| `index.ts` ↔ SDK | `serveStdio(factory)` | Only stdout writer is the SDK transport |

## Suggested Build Order (dependency-driven; informs roadmap phases)

1. **Foundation + walking skeleton.** `package.json` (bin, engines, files), tsconfig, lint (incl. no-console guard), CI skeleton, `config.ts`, `logger.ts`, `errors.ts`, and a bare `index.ts`/`server.ts` registering one stub tool. Verify end-to-end in Claude Desktop/Code and Inspector. *De-risks stdio/stdout discipline, SDK version choice, and `npx` packaging first. Everything else depends on this.*
2. **Domain layer** (`money`, `currencies`, `mcc`, `dates`, normalizers + types) with unit tests. *Pure and parallelizable with step 3; needs only fixtures.*
3. **API client layer:** `endpoints.ts`, `schemas.ts`, `http.ts`, `client.ts`, then `cache.ts` and `rate-limiter.ts`. Start with the public currency endpoint (no token needed), then token endpoints. *Depends on errors/config/logger.*
4. **Tools, easiest to hardest:** `get_currency_rates` → `get_client_info` (+ `list_jars`) → `get_statement` (range validation, limiter interplay, truncation, output cap). *Depends on 2 and 3.*
5. **Integration and smoke tests** (in-memory client↔server, Inspector CLI on the built bin), tool-description tuning for LLM usability. *Depends on 4.*
6. **Open-source packaging:** README (config snippets for Desktop/Code), LICENSE, SECURITY.md, CHANGELOG, release workflow with provenance, `npx` verification from a packed tarball, first semver release. *Depends on everything; small pieces (README skeleton, CI) start in step 1.*

Phase-flag summary: steps 1 and 6 are standard patterns. Steps 3 and 4 (statement tool) carry the domain-specific risk: re-verify Monobank limits and row cap against official docs or live behavior before locking TTLs.

## Gaps / Needs Verification

- **Monobank limits and caps are unverified here.** The official docs page returned only a stub through the fetch tool, and web search only corroborated "statement ~1 per minute per token, ~31 days per call, 429 on excess". The 1-hour range slack, the per-response row cap (believed 500), client-info limit, and the currency cache interval are from prior knowledge. Treat as MEDIUM/LOW until checked; keep them in `endpoints.ts` as data.
- **v2 SDK maturity:** docs state "stable", npm shows `2.4.0`, but one cached docs copy still said "beta" and v1 has no published end-of-support date. Confirm in STACK.md; architecture supports either.
- **v2 in-memory test API:** `InMemoryTransport.createLinkedPair()` is present in the v2 type declarations, but the official "testing" docs page was not retrievable; confirm exact import path (`@modelcontextprotocol/server` vs `/client`) when writing the first integration test.
- **Currency numeric→alpha and MCC tables** must be sourced and shipped statically (no runtime dependency); table content is a data-sourcing task, not an architecture question.

## Sources

- Official MCP TypeScript SDK v2 docs, index and "Build your first server" (`serveStdio`, stdout warning, stderr logging): https://ts.sdk.modelcontextprotocol.io/v2/index.md (HIGH)
- Official v2 Tools page (`registerTool`, `zod/v4`, `annotations`, `outputSchema`/`structuredContent`, schema-rejection behavior): https://ts.sdk.modelcontextprotocol.io/v2/servers/tools (HIGH)
- Official v2 Errors page (thrown errors become `isError` results; no sanitization stated): https://ts.sdk.modelcontextprotocol.io/v2/servers/errors (HIGH)
- Official v1→v2 upgrade guide (package split, `StdioServerTransport` subpath, `McpError`→`ProtocolError`, Node >= 20, logging deprecation SEP-2577, codemod): https://ts.sdk.modelcontextprotocol.io/v2/migration/upgrade-to-v2 (HIGH)
- npm registry queries run 2026-12-02: `@modelcontextprotocol/sdk` 1.32.2, `@modelcontextprotocol/server` 2.4.0 (engines node >= 20, `./stdio` export, ESM+CJS), `zod` 4.6.7, `@modelcontextprotocol/inspector` 2.17.0; type declarations of server 2.4.0 package show `InMemoryTransport.createLinkedPair()` (HIGH for versions)
- MCP SDK beta announcement blog (v2 timeline context): https://blog.modelcontextprotocol.io/posts/sdk-betas-2026-07-28/ (MEDIUM)
- Monobank API docs landing (auth via personal token, endpoint list only in retrieved excerpt): https://api.monobank.ua/docs/index.html (limits not retrievable; MEDIUM/LOW for specific numbers)
- Third-party Monobank API summaries (statement ~1/min, ~31 days, 429): https://jentic.com/apis/monobank.ua/monobank (LOW-MEDIUM)

---
*Architecture research for: TypeScript stdio MCP server wrapping a rate-limited read-only REST API (monobank-mcp)*
*Researched: 2026-12-02*
