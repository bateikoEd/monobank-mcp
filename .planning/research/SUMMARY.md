# Project Research Summary

**Project:** monobank-mcp
**Domain:** Publishable, read-only, local-stdio MCP server (TypeScript) wrapping the Monobank Personal API
**Researched:** 2026-12-02
**Confidence:** MEDIUM-HIGH

## Executive Summary

This is a small, read-only MCP server that gives Claude safe access to a user's Monobank accounts, jars, statements and currency rates. Experts build this kind of server as a thin adapter over a strictly rate-limited REST API. There are three layers, with dependencies pointing one way. Tools are thin glue. A pure domain layer does normalization: integer minor-unit money, ISO 4217 and MCC tables, Kyiv-time dates. An API client layer owns the limiter, the TTL cache, the HTTP wrapper and zod validation of raw responses. The server runs over stdio with only two runtime dependencies (the MCP SDK and zod) and uses built-in `fetch`. Three Monobank servers already exist, and all are thin wrappers. The room to differentiate is safety (token and PII handling, prompt-injection hygiene), correct handling of rate limits and truncation, and deterministic server-side numbers (summaries, net worth, MCC groups).

The recommended approach is to design around the API's constraints, not hide them. Statement and client-info are each limited to 1 request per 60 s. The window is at most 31 days + 1 hour, and a response holds at most 500 items, newest first. A 403 with an HTML body means an IP block of about 24 h. Therefore the server must never sleep or auto-retry. It should serve from cache first, then fail fast with an LLM-readable `isError` result carrying `retryAfterSeconds`. It must flag truncation, and it should teach the model the limits through server `instructions` and tool descriptions. Money stays as integer minor units and goes out as decimal strings plus `minor`, with per-currency aggregates only.

Three decisions need resolving up front.

1. **SDK version conflict.** STACK and ARCHITECTURE recommend SDK v2 (`@modelcontextprotocol/server`, stable since 2026-07-27). PITFALLS recommends pinning v1.x (`@modelcontextprotocol/sdk` ^1.32). PITFALLS' basis is weak. It treats v2 as beta and cites older Zod/SDK-v1 breakage. STACK and ARCHITECTURE read the npm registry and the official docs, which call v2 stable. The real risk with v2 is client compatibility. Claude Desktop and Claude Code builds may speak older protocol versions, and `serveStdio` handles this with `legacy: 'serve'`, but it is unverified against real clients. **Recommendation: start on v2, and make the first task of Phase 1 a handshake spike against real Claude Desktop and Claude Code with one stub tool. If the spike fails, fall back to v1 (`@modelcontextprotocol/sdk@^1.32.2`, `McpServer` + `StdioServerTransport`, zod 4).** Confine all SDK imports to `index.ts`, `server.ts` and `tools/register.ts` so the swap touches one file. Update PROJECT.md to say "official MCP TypeScript SDK".
2. **npm name.** `monobank-mcp` is taken (v2.1.0, another maintainer). `monobank-mcp-server` and `@alerix/monobank-mcp` are also taken. Publish scoped, for example `@bateikoed/monobank-mcp`, with `bin` name `monobank-mcp`. Use `npm publish --access public`. The README config snippets must use the scoped name.
3. **Missing-token policy.** ARCHITECTURE and PITFALLS both recommend that the server **start anyway**. It warns on stderr, public `get_currency_rates` keeps working, and token-gated tools return an actionable `ConfigError`. This avoids Claude Desktop's opaque "Server disconnected" and lets the smoke test run without a token. The alternative is exit 1 at startup, which is simpler but has poor UX. **Recommendation: start anyway. Record it as an explicit decision in PROJECT.md.**

## Key Findings

### Recommended Stack

Full detail in `STACK.md`. Versions were read from the npm registry on 2026-12-02. The runtime footprint is deliberately tiny because the package handles a bank token.

**Core technologies:**
- **Node.js >=22** (develop on 24 LTS): runtime. The toolchain (vitest 5, eslint 10, inspector) needs 22.12 or later.
- **TypeScript ~6.0.3**: language. Not 7.x, because typescript-eslint 8.74 peers on `typescript <6.1.0`. Build with plain `tsc`, no bundler.
- **`@modelcontextprotocol/server` ^2.4.0 (provisional, see decision 1)**: `McpServer`, `registerTool`, `serveStdio(factory)`. Fallback is v1 `@modelcontextprotocol/sdk` ^1.32.2.
- **`zod` ^4.6.7**: tool input schemas and optional `outputSchema`. Import from `zod/v4`.
- **Built-in `fetch` + `AbortSignal.timeout`**: HTTP client. No axios, got or dotenv (stdout/header-leak risks).
- **Vendored ISO 4217 and MCC tables plus `Intl`**: currency and MCC lookup, with non-throwing fallbacks.
- **Dev tooling:** vitest 5, ESLint 10 + typescript-eslint 8 (`no-console` guard) + Prettier, publint, `@modelcontextprotocol/inspector@^2` for smoke tests, `@modelcontextprotocol/client` for stdio e2e tests.
- **Release:** GitHub Actions, release-please, npm trusted publishing (OIDC). The first `0.1.0` is a manual publish, then switch to OIDC. The MCP Registry is optional polish.

### Expected Features

Full detail in `FEATURES.md`. All existing Monobank MCP servers are thin and none offer analytics, resources or prompts.

**Must have (table stakes, v1):**
- `get_client_info` (accounts and jars, normalized).
- `get_statement` (account or jar ID or `"0"`, Kyiv-time dates, 31d+1h validation, `hold` surfaced as pending, `truncated`/`hasMore` flag).
- `get_currency_rates` (no token needed).
- Normalization layer: minor to major units, ISO 4217 and MCC descriptions, ISO times.
- Proactive rate limiter plus in-memory TTL cache, with structured `retryAfterSeconds` errors and no retries on 403.
- Token from env only, redacted everywhere. Zod schemas, `readOnlyHint` annotations, descriptions and server `instructions` that state the limits.
- npx packaging, README, CI, tests (mocked API and Inspector smoke).

**Should have (v1.x):**
- `spending_summary` and statement filters (per currency, holds excluded by default).
- `get_net_worth` and `convert_currency`.
- Cursor pagination (`nextTo`), output size guard, structured output, `get_jars` with goal progress, prompts, static resources.
- `.mcpb` bundle, `--mock` mode.

**Defer (v2+):** internal-transfer and subscription detection, opt-in encrypted local persistence, remote transport.

**Anti-features (do not build):** webhook set/unset/get tools and receiver, payments, disk persistence, auto-retry or auto-wait loops, silent multi-window "whole year" fetch, token as a tool argument, LLM-based categorization, many fine-grained tools (aim for 5 to 8), counterparty IBAN and EDRPOU by default.

### Architecture Approach

Full detail in `ARCHITECTURE.md`. A single package with a composition root that takes injected dependencies (config, logger, client, `fetchImpl`, `now`). Only `index.ts` touches `process.env`, and only the SDK transport writes to stdout. All handlers go through one `defineTool` wrapper (try/catch, error mapping, output cap, annotations), and one static error mapper produces all LLM-visible error text. Raw upstream bodies are never forwarded. Cache lives in the client layer so `get_client_info` and `list_jars` share a single upstream call. A per-endpoint policy table (`endpoints.ts`) holds limits and TTLs as data so they can be corrected after live verification.

**Major components:**
1. **`index.ts` / `server.ts`**: bin entry and composition root (the SDK seam, along with `tools/register.ts`).
2. **`tools/*` + `define-tool.ts`**: thin handlers (validate, call, normalize, shape).
3. **`domain/*`**: pure functions, no I/O or SDK. `money`, `currencies`, `mcc`, `dates` (Kyiv), normalizers, range validation, truncation flag.
4. **`monobank/*`**: `client` (cache, in-flight dedupe, limiter, http, zod parse), `http`, `rate-limiter`, `cache`, `schemas`, `endpoints`.
5. **`config` / `logger` / `errors`**: env parsed once with zod, stderr-only logger with token redaction, error taxonomy with static message templates.

### Critical Pitfalls

Of PITFALLS.md's 20 pitfalls, these have the highest impact.

1. **Stdout pollution** (`console.log`, dotenv >= 17 banner, library output) corrupts JSON-RPC. Prevent with an ESLint `no-console` rule, a stderr-only logger, no dotenv, and a CI test that spawns the built bin and asserts every stdout line is JSON-RPC.
2. **Token and PII leakage** through logs, error objects, tool output, a CLI flag or fixtures. Prevent with env-only token, native `fetch`, static error messages, a redactor, and a canary-token test.
3. **Rate limit vs LLM behavior vs client timeouts.** Never sleep in a tool call. Check the limiter locally first, serialize statement calls, cache by `(account, from, to)`, return `retryAfterSeconds`.
4. **IP block on a non-JSON 403, and retry loops.** Read `res.text()` first, branch on status, enter a hard local cooldown on a 403 block, and make no automatic retries on personal endpoints.
5. **Silent truncation at 500 items.** Set `truncated: true`, return a continuation cursor (`to = last.time`, dedupe by `id`), and never claim completeness.
6. **Money and time correctness.** Integer minor units, ISO 4217 exponent table, per-currency aggregates only. Handle `hold`, sign, credit-card `balance` including `creditLimit`, `cashbackType` of Miles, and `commissionRate` being an amount. Time is Unix seconds, Europe/Kyiv day boundaries, 2,682,000 s cap validated before spending a limit slot.
7. **Prompt injection via free text** (`description`, `comment`, `counterName`, jar titles). Sanitize, cap length, strip bidi and control characters, drop IBAN, `sendId`, `webHookUrl`, `clientId` and TIN by default.

## Implications for Roadmap

Based on combined research, the suggested structure is 6 phases plus a v1.x phase.

### Phase 1: Foundation and SDK Handshake Spike
**Rationale:** Everything depends on stdio discipline, the SDK choice and packaging.
**Delivers:** `package.json` (scoped name, bin, engines, files), tsconfig, ESLint with `no-console`, CI skeleton, `config.ts`, stderr `logger.ts` with redaction, `errors.ts`, a bare `index.ts`/`server.ts` with one stub tool and server `instructions`. Lifecycle handling. A spike connecting the stub to real Claude Desktop, Claude Code and the Inspector to pick v2 or v1.
**Avoids:** Pitfalls 1, 2, 11, 13, 15.

### Phase 2: Domain Layer (Normalization)
**Rationale:** Wrong unit conversion is the highest-impact bug. Pure layer, can run in parallel with Phase 3.
**Delivers:** `money`, `currencies`, `mcc`, `dates`, normalizers, range validation, field allowlist and text sanitizer.
**Avoids:** Pitfalls 6 to 9 and 14.

### Phase 3: Monobank API Client
**Rationale:** The rate limiter and cache must exist before any statement-based feature.
**Delivers:** `endpoints.ts`, `schemas.ts`, `http.ts` (text-first parse, status mapping, 403 cooldown, no retries), `rate-limiter.ts`, `cache.ts` (TTL with in-flight dedupe), 500-cap truncation and cursor logic.
**Avoids:** Pitfalls 3 to 5, 16, 18 and 20.

### Phase 4: Tools (MVP surface)
**Delivers:** `get_currency_rates`, then `get_client_info` (with jars), then `get_statement`. Descriptions, annotations, `instructions`, output budget.
**Avoids:** Pitfalls 10 and 12.

### Phase 5: Testing and Hardening
**Delivers:** unit tests with fake timers; a fixture matrix; stdio e2e against a fake Monobank server; stdout-cleanliness and canary-token tests; `tools/list` snapshot; Inspector smoke in CI; opt-in live-API verification.
**Avoids:** Pitfalls 1, 2, 5, 9, 10, 13, 17.

### Phase 6: Open-Source Packaging and Release
**Delivers:** README (Claude Desktop and Claude Code configs, PATH workaround, troubleshooting), LICENSE, SECURITY.md, CHANGELOG, release-please, npm trusted publishing (manual first publish), packed-tarball `npx` CI job, publint. Optional MCP Registry publish.
**Avoids:** Pitfalls 11, 15, 19.

### Phase 7 (v1.x): Analytics and Convenience Tools
**Delivers:** `spending_summary` and filters, `get_net_worth`, `convert_currency`, cursor pagination, `get_jars`, structured output, prompts, static resources. Later: `.mcpb`, `--mock`. `get_net_worth` could be pulled into Phase 4.

### Phase Ordering Rationale

- Foundation first: resolving the SDK conflict costs one stub tool now and a bootstrap rewrite later.
- Domain (2) and API client (3) are independent and can be parallel. Tools (4) need both.
- Limiter and cache (3) precede every statement-based feature.
- Analytics (7) waits for real data. Prompts come last because they reference tool names.

### Research Flags

Phases likely needing deeper research (`/gsd-plan-phase --research-phase <N>`):
- **Phase 1:** SDK v2 `serveStdio` handshake against real clients; trusted-publisher bootstrap order; `mcpName` casing.
- **Phase 2:** ISO 4217 and MCC table sources and licences; `operationAmount` and credit-balance semantics.
- **Phase 3:** short live-API spike: 429 and 403 bodies, `Retry-After`, shared limit bucket, 500-cap behavior, `/bank/currency` interval.
- **Phase 4:** client output caps, timeouts, `structuredContent` behavior.

Standard patterns (skip research-phase): Phases 5 and 6. Phase 7 needs real data more than research.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | MEDIUM-HIGH | Versions from npm registry (HIGH). SDK v1-vs-v2 call is MEDIUM until real-client compatibility is verified. |
| Features | MEDIUM-HIGH | Endpoint facts from a community OpenAPI mirror and competitor READMEs. |
| Architecture | MEDIUM-HIGH | SDK API shape verified against v2 docs. Monobank limits kept as data. |
| Pitfalls | MEDIUM-HIGH | Monobank facts HIGH where read from the official spec. The pin-1.x advice is superseded by the spike. |

**Overall confidence:** MEDIUM-HIGH

### Gaps to Address

- **SDK v2 versus v1:** resolved by the Phase 1 handshake spike. Default v2, fall back v1.
- **60 s limit per endpoint or shared across the token?** Unknown. Make the budget configurable; test in Phase 3.
- **Exact 429 and 403 bodies, `Retry-After`:** verify in Phase 3. Branch on status code, never on text.
- **Official limits (client-info 1/60 s, currency 1/300 s, 500 cap, 31d+1h):** partly from community docs. Keep as data in `endpoints.ts`.
- **`operationAmount` currency, `amount` vs commission, credit-card `balance`, jar transfer shape:** verify with real data in Phase 2.
- **ISO 4217 and MCC table source and licence:** pick a permissive source in Phase 2.
- **Client tool-call timeouts and output-token caps:** measure in Phase 4.
- **Client support for prompts and resources:** verify before Phase 7.
- **Node floor (`>=22` vs `>=20`):** `>=22` recommended.
- **Missing-token policy and npm scope:** recommendations are start-anyway and `@bateikoed/monobank-mcp`. Confirm and record in PROJECT.md.
- **PROJECT.md** names `@modelcontextprotocol/sdk` (v1). Update once the spike decides.

## Sources

### Primary (HIGH confidence)
- npm registry, read 2026-12-02: versions of `@modelcontextprotocol/sdk` 1.32.2, `@modelcontextprotocol/server` 2.4.0, zod 4.6.7, TypeScript 6.0.3 / 7.0.2, vitest, eslint, typescript-eslint, inspector 2.17.0; package-name availability.
- Official MCP TypeScript SDK v2 docs and README: `serveStdio`, `registerTool`, error semantics, stdout rule.
- Monobank official OpenAPI spec embedded in api.monobank.ua/docs (v250818): endpoints, 60 s limits, 31d+1h window, field semantics.
- MCP Inspector CLI docs and MCP Registry quickstart.

### Secondary (MEDIUM confidence)
- `andrew-demb/monobank-api-community-docs`: 500-item cap, 403 AWS block.
- Existing Monobank MCP servers and generic banking MCP servers: feature landscape.
- Claude Code MCP docs and community reports: output-token cap, `spawn npx ENOENT` PATH issue.
- npm trusted publishing docs and write-ups; TypeScript 7 announcement.
- MCP prompt-injection guidance; dotenv v17 stdout banner reports.

### Tertiary (LOW confidence, needs validation)
- Budgeting-app MCP servers (YNAB, Actual Budget, Firefly III): search summaries only.
- Third-party Monobank API summaries: limit numbers.
- Items marked `[verify]` in PITFALLS.md.

---
*Research completed: 2026-12-02*
*Ready for roadmap: yes*
