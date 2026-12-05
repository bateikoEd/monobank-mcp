# Walking Skeleton — monobank-mcp

**Phase:** 1
**Generated:** 2026-12-02

## Capability Proven End-to-End

A user registers the built `dist/index.js` in Claude Desktop or Claude Code, sees the server connect and list the read-only `get_client_info` tool, and calling it without `MONOBANK_TOKEN` returns an actionable message that says how to set the token, while stdout carries only JSON-RPC and the token never appears in any output.

## Architectural Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Framework (MCP SDK) | `@modelcontextprotocol/server` ^2.4.0 with `serveStdio(factory)` from `@modelcontextprotocol/server/stdio`; default `legacy: 'serve'` kept (D-01, D-03). Fallback: `@modelcontextprotocol/sdk` ^1.32.2 if the real-client spike fails. | Official stable SDK line; serves 2025-era clients (current Claude Desktop and Claude Code) from the same factory. The spike (plan 01-03) records the final verdict in `SPIKE.md`. |
| SDK seam | SDK imports live only in `src/index.ts`, `src/server.ts`, `src/tools/register.ts` (D-02) | Swapping SDK lines touches three files; tool and domain code stay transport-agnostic. |
| Schemas and validation | `zod` ^4.6.7 imported as `zod/v4`; `registerTool(name, config, handler)` with `z.object(...)` and `.describe()` on every field (D-05) | Required by SDK 2.x; the SDK validates arguments before the handler runs. |
| Data layer | None. No persistence by design (out of scope: no disk or database). Upstream Monobank HTTP arrives in Phase 2 behind an injected `fetch`. | Avoids storing financial data. |
| Auth | Personal token from `MONOBANK_TOKEN` only, read once by `src/config.ts` (the single env reader), injected into tools; never a CLI argument or tool argument (D-10). Missing token: start anyway, warn on stderr, token-gated tools return the static config error (D-06). | Token stays on the user's machine; avoids Claude Desktop's opaque "Server disconnected". |
| Error chokepoint | `src/errors.ts` (typed errors + static message templates) and `src/tools/define-tool.ts` (`defineTool` + `toToolHandler` catch-all) (D-07) | The SDK forwards a thrown `Error.message` verbatim to the model, so every tool result passes through one static-text mapper. |
| Logging | `src/logger.ts`: stderr-only, string-only, redacts the token (exact match) and `X-Token` header values (D-08, D-11). `no-console` lint in `src/` allows only `console.error`. | stdout is the JSON-RPC channel; one egress path for diagnostics makes the canary guarantee testable. |
| Lifecycle | `src/lifecycle.ts`: fatal handlers log one redacted line and exit 1; shutdown calls `handle.close()` once on SIGINT, SIGTERM and stdin end (D-09) | Clean exit when the client closes the pipe; no stack traces carrying secrets. |
| Limits as data | `src/limits.ts` `DOCUMENTED_LIMITS` feeds the server `instructions` and tool descriptions (D-13, D-14) | Phases 2 to 4 correct one constant when limits are verified. |
| Build | TypeScript ~6.0.3, `tsc` only. `tsconfig.json` (typecheck and lint, `noEmit`, includes `src`, `test`, `vitest.config.ts`) plus `tsconfig.build.json` (emit `src` to flat `dist/`). `"type": "module"`, nodenext, es2023, strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `types: ["node"]` (D-15) | typescript-eslint peer caps TS below 6.1; the two-tsconfig split lets type-aware lint see tests. |
| Quality tooling | ESLint 10 flat config via `defineConfig` from `eslint/config` with typescript-eslint `strictTypeChecked` + `stylisticTypeChecked`; Prettier 3; vitest 5 (D-17) | Type-aware `no-floating-promises` matters in a server; vitest is the standard runner. |
| Testing | vitest `globalSetup` builds `dist/` once; e2e spawns the built `dist/index.js` (SDK `Client` + `StdioClientTransport` in both protocol eras, plus raw `child_process` stdout with a negative control); unit tests use injected writers and fake process objects (D-18, D-19) | Tests exercise exactly what ships. |
| Deployment target | Local stdio child process launched by the Claude client. Phase 1 documented run: `npm run build`, then register `node <repo>/dist/index.js` with absolute paths (Claude Desktop `claude_desktop_config.json`, or `claude mcp add`). Package `@bateikoed/monobank-mcp`, bin `monobank-mcp`, `"private": true` until Phase 6 publishes (D-16) | Token never leaves the machine; npm/npx distribution lands in Phase 6. |
| Directory layout | `src/` composition root (`index.ts`) + seam files + `config.ts`, `logger.ts`, `errors.ts`, `limits.ts`, `lifecycle.ts`; `src/tools/` (`register.ts`, `define-tool.ts`, one file per tool); `test/unit`, `test/e2e`, `test/helpers`, `test/fixtures` | Matches `.planning/research/ARCHITECTURE.md` recommended structure; later phases add `src/monobank/` (client, cache, limiter) and `src/domain/`. |

## Stack Touched in Phase 1

- [ ] Project scaffold (package, two tsconfigs, ESLint, Prettier, vitest, `.gitignore`) — plan 01-01
- [ ] Routing — one real MCP tool registered through the seam (`get_client_info`, read-only annotated) — plan 01-02
- [ ] Database — not applicable by design (no persistence); the first upstream read is Phase 2 (`/bank/currency`)
- [ ] UI — a real Claude client (Claude Desktop and Claude Code) lists and calls the tool — plans 01-02 (Inspector, SDK client) and 01-03 (real clients)
- [ ] Deployment — documented local full-stack run: `npm run build` + client registration with absolute paths, recorded in `SPIKE.md` — plan 01-03

## Out of Scope (Deferred to Later Slices)

- Real Monobank tools: `get_currency_rates` (Phase 2), client info normalization and net worth (Phase 3), statements (Phase 4)
- HTTP client, TTL cache, rate limiter, 403 cooldown, ISO 4217 and MCC tables (Phases 2 to 4)
- `MONOBANK_API_BASE_URL` wiring to a fake Monobank server (Phase 1 only parses the slot)
- GitHub Actions CI, Inspector smoke in CI, packed-tarball `npx` check (Phase 5)
- npm publish, README, LICENSE, SECURITY.md, CHANGELOG, release-please, `server.json`, `mcpName`, MCP Registry (Phase 6)

## Subsequent Slice Plan

Each later phase adds one vertical slice on top of this skeleton without altering its architectural decisions:

- Phase 2: Claude reads current Monobank currency rates with no token (HTTP, cache and error layers every later tool reuses)
- Phase 3: Claude reads normalized accounts and jars and total net worth in UAH (replaces the `get_client_info` body; same tool name)
- Phase 4: Claude reads a validated date range of transactions with truncation and a continuation cursor
- Phase 5: every failure mode covered by fixtures; CI gates every push
- Phase 6: published to npm, documented, auto-released, listed in the MCP Registry
