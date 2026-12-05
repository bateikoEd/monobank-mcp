# Phase 1: Walking Skeleton and Handshake - Context

**Gathered:** 2026-12-02
**Status:** Ready for planning

<domain>
## Phase Boundary

A stdio MCP server that completes the real MCP handshake with Claude Desktop and Claude Code, lists one stub tool, keeps stdout clean (JSON-RPC only), and never leaks the token. No real Monobank tool is built here (rates, client info and statements are Phases 2 to 4). The phase also settles the SDK v2-vs-v1 question with a spike against real clients and records the outcome.

Requirements: FOUND-01, FOUND-02, FOUND-03, FOUND-04, FOUND-05, SEC-01, TEST-02.

</domain>

<decisions>
## Implementation Decisions

All decisions below were auto-selected (`--auto`) from the recommended defaults in `.planning/research/` and the project CLAUDE.md. Each is logged as `[auto] Area: choice`.

### SDK choice and seam
- **D-01:** [auto] SDK — start on v2 (`@modelcontextprotocol/server` ^2.4.0 with `serveStdio(factory)` from `@modelcontextprotocol/server/stdio`, `zod` ^4.6.7 imported as `zod/v4`). The first task is a handshake spike (stub tool only) against real Claude Desktop, Claude Code and the Inspector. If it fails, fall back to v1 (`@modelcontextprotocol/sdk@^1.32.2`, `McpServer` + `StdioServerTransport`, zod 4). Record the outcome in PROJECT.md Key Decisions and STATE.md. — **Reversibility:** costly — swapping SDKs touches the entry, server and tool registration files, and the published `package.json` dependency set; cheap only while all SDK imports stay in the three seam files.
- **D-02:** [auto] SDK seam — confine all SDK imports to `src/index.ts`, `src/server.ts` and `src/tools/register.ts`. Tool logic and domain code stay transport-agnostic.
- **D-03:** [auto] Do not set `legacy: 'reject'` on `serveStdio`; keep the default `legacy: 'serve'` so 2025-era clients connect. Register tools inside the server factory so each connection gets its own `McpServer`.

### Stub tool
- **D-04:** [auto] The stub is a token-gated tool named `get_client_info` (the real Phase 3 name, so no rename later). It returns the actionable `ConfigError` when `MONOBANK_TOKEN` is missing, and a clearly labelled "not implemented yet" `isError` result when a token is present. It makes no network calls in this phase.
- **D-05:** [auto] Every tool sets `annotations: { readOnlyHint: true }`, uses `registerTool(name, config, handler)` with a `z.object(...)` input schema, and each field has `.describe(...)`.

### Missing-token policy and errors
- **D-06:** [auto] Start without `MONOBANK_TOKEN`: log one warning to stderr (without any token value), still complete the handshake, and make token-gated tools return `{ content: [{type:'text', text}], isError: true }` whose text says how to set `MONOBANK_TOKEN` in the Claude Desktop config `env` block and with `claude mcp add -e`. — **Reversibility:** reversible — a local config check.
- **D-07:** [auto] One `errors.ts` with an error taxonomy (starting with `ConfigError`) and static message templates. Tools return errors through a single `defineTool` wrapper (try/catch, error mapping, annotations) so all LLM-visible error text has one source. Raw exceptions and upstream bodies are never forwarded.

### stdout discipline and logging
- **D-08:** [auto] stdout is the protocol channel only. ESLint `no-console` is set to error in `src/` and allows `console.error`. A small stderr logger (`logger.ts`) is the only logging path. No dotenv and no libraries that print on import.
- **D-09:** [auto] Handle lifecycle: `uncaughtException` and `unhandledRejection` log a redacted line to stderr and exit non-zero. Shutdown uses the handle returned by `serveStdio` (`handle.close()`) on SIGINT/SIGTERM and stdin close.

### Token safety
- **D-10:** [auto] The token is read once in `index.ts` from `process.env.MONOBANK_TOKEN`, parsed with zod in `config.ts`, and passed in by injection. It is never a CLI argument or a tool argument. `config.ts` is the only place that reads env (plus a test-only `MONOBANK_API_BASE_URL`, unused until Phase 2).
- **D-11:** [auto] The logger redacts the token value (exact match and the `X-Token` header name) from every message and error before writing. Tool output and error text never include the token.
- **D-12:** [auto] SEC-01 is verified by a canary-token test: start the built server with a known canary as `MONOBANK_TOKEN`, call the tools, and assert the canary appears in none of stdout, stderr, or any tool result or error.

### Server `instructions` and tool listing
- **D-13:** [auto] `instructions` is a short static string that states: read-only server, `MONOBANK_TOKEN` prerequisite, the future limits (client-info and statement 1 request per 60 s, rates are public and cached), and that rate-limit errors carry `retryAfterSeconds` and must not be retried in a loop. Limits live as data constants so Phases 2 to 4 can correct them.
- **D-14:** [auto] The Phase 1 `instructions` text only claims limits already documented by Monobank; anything unverified is worded as "documented limit" and left to Phase 2/3 verification.

### Project skeleton
- **D-15:** [auto] Follow the CLAUDE.md skeleton: Node `>=22` in `engines`, TypeScript `~6.0.3`, `tsc` build to `dist/` (`module`/`moduleResolution` nodenext, `target` es2023, strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `types: ["node"]`), relative imports with `.js` extensions, `#!/usr/bin/env node` in `src/index.ts`.
- **D-16:** [auto] Package identity: name `@bateikoed/monobank-mcp`, `bin` name `monobank-mcp`, `mcpName` and `server.json` are deferred to Phase 6 but the package name and bin are set now. Runtime dependencies are exactly two (the SDK and zod).
- **D-17:** [auto] Dev tooling in this phase: vitest ^5.1.2 (+ `@vitest/coverage-v8` same version), ESLint ^10.16.0 flat config with typescript-eslint `strictTypeChecked` + `stylisticTypeChecked`, Prettier ^3.10.1 + `eslint-config-prettier`, `@types/node` ^22, `@modelcontextprotocol/client` ^2.4.0 as a devDependency for the e2e test. CI workflows themselves are Phase 5; Phase 1 only provides the npm scripts (`typecheck`, `lint`, `format:check`, `test`, `build`).

### stdout test (TEST-02)
- **D-18:** [auto] The e2e test spawns the built `dist/index.js` through `StdioClientTransport` from `@modelcontextprotocol/client`, performs `initialize` and `tools/list`, and also reads raw stdout of a second spawned child (with no client) to assert every line parses as JSON-RPC. It runs against the built artifact (`pretest` or a global setup builds first), not against `src` via a loader.
- **D-19:** [auto] The same test file asserts the `tools/list` output: `readOnlyHint: true`, zod-derived input schema with described fields, and that server `instructions` is present.

### Claude's Discretion
- Exact file layout inside `src/` beyond the seam files (suggested layout is in `.planning/research/ARCHITECTURE.md` "Recommended Project Structure").
- Exact wording of the stderr warning, the `ConfigError` text and the `instructions` string, within the constraints in D-06, D-13 and D-14.
- Logger shape (levels, format), as long as it writes only to stderr and redacts.
- How the real-client spike is recorded (a short `SPIKE.md` or a section in the phase summary) as long as the v2/v1 outcome and client versions tested are written down.

### Folded Todos
None — no pending todos matched this phase.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project definition
- `.planning/PROJECT.md` — core value, constraints, Key Decisions table (to be updated after the spike)
- `.planning/REQUIREMENTS.md` — FOUND-01..05, SEC-01, TEST-02 and the Out of Scope table
- `.planning/ROADMAP.md` §"Phase 1: Walking Skeleton and Handshake" — goal and the five success criteria
- `.planning/STATE.md` — Blockers/Concerns for Phase 1 (SDK v2 handshake unverified; PROJECT.md names the v1 package)
- `.claude/CLAUDE.md` — Technology Stack section: versions, project skeleton, testing table, "What NOT to Use"

### Research
- `.planning/research/SUMMARY.md` — the three up-front decisions (SDK, npm name, missing-token policy) and Phase 1 pitfalls (1, 2, 11, 13, 15)
- `.planning/research/STACK.md` — pinned versions, `serveStdio` usage, tsconfig, Inspector smoke syntax
- `.planning/research/ARCHITECTURE.md` — composition root, `defineTool` wrapper, error mapping table, config and logging, testing layout
- `.planning/research/PITFALLS.md` — stdout pollution, token leakage, Claude Desktop "Server disconnected" behavior

### External
- https://ts.sdk.modelcontextprotocol.io/v2/serving/stdio — `serveStdio` and `handle.close()`
- https://ts.sdk.modelcontextprotocol.io/v2/serving/legacy-clients — `legacy: 'serve'` behavior for older clients
- https://ts.sdk.modelcontextprotocol.io/v2/servers/tools — `registerTool`, annotations, `isError`

</canonical_refs>

<code_context>
## Existing Code Insights

Greenfield: the repo contains only `.gitignore`, `.claude/CLAUDE.md` and `.planning/`. There is no `src/`, `package.json` or `.planning/codebase/` map.

### Reusable Assets
- None yet. Phase 1 creates the skeleton every later phase builds on.

### Established Patterns
- Composition root with injected dependencies (config, logger, `fetch`, clock), and a single `defineTool` wrapper as the error and output chokepoint — from `.planning/research/ARCHITECTURE.md`. Phase 1 introduces both, even though only the stub tool uses them.

### Integration Points
- `src/index.ts` (bin entry, reads env, starts `serveStdio`), `src/server.ts` (factory that returns a fresh `McpServer`), `src/tools/register.ts` (tool registration) are the SDK seam that Phases 2 to 4 extend.

</code_context>

<specifics>
## Specific Ideas

- The stub keeps the real name `get_client_info` so the Phase 3 work replaces its body instead of renaming a published tool.
- Verify with the real Claude Desktop and Claude Code builds, not only the Inspector; the real-client check is the point of the spike and cannot be replaced by in-memory transports.

</specifics>

<deferred>
## Deferred Ideas

- `server.json`, `mcpName` and MCP Registry publishing — Phase 6.
- GitHub Actions workflows, Inspector CLI smoke in CI, packed-tarball `npx` check — Phase 5.
- `get_currency_rates`, client info normalization, statements — Phases 2 to 4.
- `MONOBANK_API_BASE_URL` test override wiring against a fake Monobank server — Phase 2/5 (Phase 1 only reserves the config slot).

</deferred>

---

*Phase: 1-Walking Skeleton and Handshake*
*Context gathered: 2026-12-02*
