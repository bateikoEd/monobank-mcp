# Phase 1: Walking Skeleton and Handshake - Research

**Researched:** 2026-12-02
**Domain:** TypeScript stdio MCP server (SDK v2), stdout discipline, token safety, stdio e2e testing
**Confidence:** HIGH (SDK API, test harness, lint/typecheck toolchain and Claude Code handshake were all exercised in this session against the real packages; Claude Desktop is the one manual gap)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

All decisions below were auto-selected (`--auto`) from the recommended defaults in `.planning/research/` and the project CLAUDE.md. Each is logged as `[auto] Area: choice`.

#### SDK choice and seam
- **D-01:** [auto] SDK — start on v2 (`@modelcontextprotocol/server` ^2.4.0 with `serveStdio(factory)` from `@modelcontextprotocol/server/stdio`, `zod` ^4.6.7 imported as `zod/v4`). The first task is a handshake spike (stub tool only) against real Claude Desktop, Claude Code and the Inspector. If it fails, fall back to v1 (`@modelcontextprotocol/sdk@^1.32.2`, `McpServer` + `StdioServerTransport`, zod 4). Record the outcome in PROJECT.md Key Decisions and STATE.md. — **Reversibility:** costly — swapping SDKs touches the entry, server and tool registration files, and the published `package.json` dependency set; cheap only while all SDK imports stay in the three seam files.
- **D-02:** [auto] SDK seam — confine all SDK imports to `src/index.ts`, `src/server.ts` and `src/tools/register.ts`. Tool logic and domain code stay transport-agnostic.
- **D-03:** [auto] Do not set `legacy: 'reject'` on `serveStdio`; keep the default `legacy: 'serve'` so 2025-era clients connect. Register tools inside the server factory so each connection gets its own `McpServer`.

#### Stub tool
- **D-04:** [auto] The stub is a token-gated tool named `get_client_info` (the real Phase 3 name, so no rename later). It returns the actionable `ConfigError` when `MONOBANK_TOKEN` is missing, and a clearly labelled "not implemented yet" `isError` result when a token is present. It makes no network calls in this phase.
- **D-05:** [auto] Every tool sets `annotations: { readOnlyHint: true }`, uses `registerTool(name, config, handler)` with a `z.object(...)` input schema, and each field has `.describe(...)`.

#### Missing-token policy and errors
- **D-06:** [auto] Start without `MONOBANK_TOKEN`: log one warning to stderr (without any token value), still complete the handshake, and make token-gated tools return `{ content: [{type:'text', text}], isError: true }` whose text says how to set `MONOBANK_TOKEN` in the Claude Desktop config `env` block and with `claude mcp add -e`. — **Reversibility:** reversible — a local config check.
- **D-07:** [auto] One `errors.ts` with an error taxonomy (starting with `ConfigError`) and static message templates. Tools return errors through a single `defineTool` wrapper (try/catch, error mapping, annotations) so all LLM-visible error text has one source. Raw exceptions and upstream bodies are never forwarded.

#### stdout discipline and logging
- **D-08:** [auto] stdout is the protocol channel only. ESLint `no-console` is set to error in `src/` and allows `console.error`. A small stderr logger (`logger.ts`) is the only logging path. No dotenv and no libraries that print on import.
- **D-09:** [auto] Handle lifecycle: `uncaughtException` and `unhandledRejection` log a redacted line to stderr and exit non-zero. Shutdown uses the handle returned by `serveStdio` (`handle.close()`) on SIGINT/SIGTERM and stdin close.

#### Token safety
- **D-10:** [auto] The token is read once in `index.ts` from `process.env.MONOBANK_TOKEN`, parsed with zod in `config.ts`, and passed in by injection. It is never a CLI argument or a tool argument. `config.ts` is the only place that reads env (plus a test-only `MONOBANK_API_BASE_URL`, unused until Phase 2).
- **D-11:** [auto] The logger redacts the token value (exact match and the `X-Token` header name) from every message and error before writing. Tool output and error text never include the token.
- **D-12:** [auto] SEC-01 is verified by a canary-token test: start the built server with a known canary as `MONOBANK_TOKEN`, call the tools, and assert the canary appears in none of stdout, stderr, or any tool result or error.

#### Server `instructions` and tool listing
- **D-13:** [auto] `instructions` is a short static string that states: read-only server, `MONOBANK_TOKEN` prerequisite, the future limits (client-info and statement 1 request per 60 s, rates are public and cached), and that rate-limit errors carry `retryAfterSeconds` and must not be retried in a loop. Limits live as data constants so Phases 2 to 4 can correct them.
- **D-14:** [auto] The Phase 1 `instructions` text only claims limits already documented by Monobank; anything unverified is worded as "documented limit" and left to Phase 2/3 verification.

#### Project skeleton
- **D-15:** [auto] Follow the CLAUDE.md skeleton: Node `>=22` in `engines`, TypeScript `~6.0.3`, `tsc` build to `dist/` (`module`/`moduleResolution` nodenext, `target` es2023, strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `types: ["node"]`), relative imports with `.js` extensions, `#!/usr/bin/env node` in `src/index.ts`.
- **D-16:** [auto] Package identity: name `@bateikoed/monobank-mcp`, `bin` name `monobank-mcp`, `mcpName` and `server.json` are deferred to Phase 6 but the package name and bin are set now. Runtime dependencies are exactly two (the SDK and zod).
- **D-17:** [auto] Dev tooling in this phase: vitest ^5.1.2 (+ `@vitest/coverage-v8` same version), ESLint ^10.16.0 flat config with typescript-eslint `strictTypeChecked` + `stylisticTypeChecked`, Prettier ^3.10.1 + `eslint-config-prettier`, `@types/node` ^22, `@modelcontextprotocol/client` ^2.4.0 as a devDependency for the e2e test. CI workflows themselves are Phase 5; Phase 1 only provides the npm scripts (`typecheck`, `lint`, `format:check`, `test`, `build`).

#### stdout test (TEST-02)
- **D-18:** [auto] The e2e test spawns the built `dist/index.js` through `StdioClientTransport` from `@modelcontextprotocol/client`, performs `initialize` and `tools/list`, and also reads raw stdout of a second spawned child (with no client) to assert every line parses as JSON-RPC. It runs against the built artifact (`pretest` or a global setup builds first), not against `src` via a loader.
- **D-19:** [auto] The same test file asserts the `tools/list` output: `readOnlyHint: true`, zod-derived input schema with described fields, and that server `instructions` is present.

### Claude's Discretion
- Exact file layout inside `src/` beyond the seam files (suggested layout is in `.planning/research/ARCHITECTURE.md` "Recommended Project Structure").
- Exact wording of the stderr warning, the `ConfigError` text and the `instructions` string, within the constraints in D-06, D-13 and D-14.
- Logger shape (levels, format), as long as it writes only to stderr and redacts.
- How the real-client spike is recorded (a short `SPIKE.md` or a section in the phase summary) as long as the v2/v1 outcome and client versions tested are written down.

### Deferred Ideas (OUT OF SCOPE)
- `server.json`, `mcpName` and MCP Registry publishing — Phase 6.
- GitHub Actions workflows, Inspector CLI smoke in CI, packed-tarball `npx` check — Phase 5.
- `get_currency_rates`, client info normalization, statements — Phases 2 to 4.
- `MONOBANK_API_BASE_URL` test override wiring against a fake Monobank server — Phase 2/5 (Phase 1 only reserves the config slot).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| FOUND-01 | Server runs over stdio and completes the MCP handshake with Claude Desktop and Claude Code (SDK v2 first, v1 as fallback after a spike) | v2 `serveStdio` verified end to end in both protocol eras with the real `Client`; real Claude Code 2.1.326 connected and listed the tool (see Real-Client Evidence). Desktop is a manual step. v1 fallback verified to work with `zod/v4`. |
| FOUND-02 | Nothing but JSON-RPC is ever written to stdout; all logs go to stderr | SDK writes only via `process.stdout.write` in its transport (no `console.*` use found in the stdio path). Raw-stdout test pattern, `no-console` lint rule and a negative-control technique are below. |
| FOUND-03 | Server starts without `MONOBANK_TOKEN`, warns on stderr, token tools return actionable config error | Start-anyway flow verified (handshake completes, stderr warning, tool returns `isError`). Error text requirements and `claude mcp add -e` syntax verified against the installed CLI. |
| FOUND-04 | Server exposes `instructions` and per-tool descriptions that state rate limits and prerequisites | `instructions` verified to arrive in both eras (`client.getInstructions()`) and in Inspector `initialize` output. |
| FOUND-05 | Every tool carries `readOnlyHint` annotations and zod input schemas with described fields | `tools/list` output verified: `annotations.readOnlyHint`, JSON Schema 2020-12 with per-field `description`. Test pattern iterates all tools so later phases are covered automatically. |
| SEC-01 | Token read from env only, redacted from logs and errors, canary-token test | Verified the SDK forwards a thrown `Error.message` verbatim into the tool result (a canary leak path), so the `defineTool` catch-all is mandatory. Canary test design below. |
| TEST-02 | End-to-end test spawns the built server over stdio and checks stdout is clean JSON-RPC | Working vitest 5 + `StdioClientTransport` + `globalSetup` build harness run in this session (2 tests green, about 3 s). |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

Source: `/Users/eduardbateiko/Projects/monobank-mcp/.claude/CLAUDE.md` (project) and `~/.claude/CLAUDE.md` (global: only the `/graphify` trigger, not relevant here). Treated as locked, same authority as CONTEXT.md decisions.

- Stack: TypeScript on Node.js, official MCP SDK, zod. Runtime deps exactly two. No axios/node-fetch/got/undici, no pino/winston, no dotenv.
- Security: token only from the environment, never in logs or tool output.
- `console.log` forbidden anywhere in `src/` (lint `no-console: error`, allow `console.error`); stdout is the JSON-RPC channel.
- Use `registerTool(name, config, handler)` with `z.object(...)`; do NOT use the v1 variadic `.tool()` API or raw-shape schemas (deprecated in v2).
- Use `serveStdio(factory)`, not `StdioServerTransport` + `connect()`, as the v2 entry. Never `legacy: 'reject'`. Register tools inside the factory.
- Errors: return `{content:[{type:'text',text}], isError:true}` for anything the model can act on; put the fix in the message.
- Every tool: `annotations.readOnlyHint: true`.
- `types: ["node"]` in tsconfig (TS >= 6 no longer auto-includes `@types/*`).
- `@types/node` `^22` (match minimum Node), not `latest`.
- Do not use `tsup`/`ts-node`; use `tsc`.
- GSD workflow: all repo edits go through a GSD command (`/gsd-execute-phase` for this phase's work).

## Summary

The whole v2 stack named in CONTEXT.md works today, exactly as pinned. In this session I installed `@modelcontextprotocol/server@2.4.0`, `@modelcontextprotocol/client@2.4.0`, `zod@4.6.7`, TypeScript 6.0.3, vitest 5.1.2, ESLint 10.16.0 and typescript-eslint 8.74.0 into a scratch project, built a stub server, and exercised it with the real SDK `Client` (legacy `initialize` era and modern `server/discover` era), a raw-stdout spawn, the Inspector 2.17.0 CLI, a stdin-close and SIGTERM check, and the installed **Claude Code 2.1.326** (via an ad-hoc `--mcp-config`, no persistent config touched). Every one of them connected, listed `get_client_info`, delivered `instructions`, and kept stdout to JSON-RPC lines. So the spike risk on the Claude Code side is largely retired already; the real spike task must still be run against the actual built artifact, and Claude Desktop (7.37095.0 installed) remains a manual-only check that cannot be automated.

Four things in the planning inputs need correcting or adding. (1) The repo `.gitignore` is a Python template: it ignores `dist/` but **not `node_modules/`**, `coverage/` or `*.tgz`. This must be fixed in Wave 0 before the first `npm install`. (2) `package.json` must declare `"type": "module"`, otherwise `tsc` fails with TS1295 under `nodenext` + `verbatimModuleSyntax`. (3) Type-aware ESLint needs the test files and config files in a tsconfig, so use a two-tsconfig layout (`tsconfig.json` for typecheck/lint including `test/`, `tsconfig.build.json` for emit of `src/` only). (4) The SDK forwards a thrown `Error.message` verbatim into the tool result, which proves the canary leak path is real and the `defineTool` catch-all is not optional.

**Primary recommendation:** Build the v2 skeleton exactly as the verified probe code below, with `src/tools/define-tool.ts` as the single error chokepoint, a two-tsconfig layout, a vitest `globalSetup` that runs `tsc -p tsconfig.build.json`, and an e2e file that covers both protocol eras plus a raw-stdout child with a negative control. Record the spike as `SPIKE.md` with the Desktop and Claude Code versions tested, and keep v1 as an untouched fallback.

## Architectural Responsibility Map

Single local process, so tiers are layers rather than network tiers.

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| MCP handshake, framing, `tools/list`, stdout writes | SDK transport (`serveStdio`) | `index.ts` (wiring only) | The SDK transport is the only legitimate stdout writer; app code never touches stdout. |
| Reading `MONOBANK_TOKEN`, validating env | `config.ts` (called once from `index.ts`) | — | One env-reading location (D-10); token passed down by injection. |
| Logging and token redaction | `logger.ts` (stderr only) | `errors.ts` message templates | A single egress path for diagnostics makes the canary guarantee testable. |
| LLM-visible error text | `errors.ts` + `defineTool` wrapper | — | One source for all tool-error strings (D-07); nothing forwards raw exceptions. |
| Tool registration, annotations | `tools/register.ts` (SDK seam) | `server.ts` factory | SDK types confined to three files (D-02). |
| Tool behavior (stub) | `tools/get-client-info.ts` | — | Pure of SDK; swappable between SDK v1/v2. |
| Lifecycle (signals, fatal errors, stdin close) | `index.ts` | SDK `handle.close()` | Process-level concern; uses the handle returned by `serveStdio`. |
| Real-client verification | Manual (Claude Desktop, Claude Code) | Inspector CLI, SDK `Client` e2e | Automated tests prove protocol behavior; only real clients prove client compatibility. |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@modelcontextprotocol/server` | 2.4.0 | `McpServer`, `serveStdio` (`/stdio` subpath) | Official v2 SDK; deps are only `zod ^4.2.0` and `@modelcontextprotocol/core`; engines node >=20 [VERIFIED: npm registry, `npm view` 2026-12-02] |
| `zod` | 4.6.7 | Tool input schemas, env parsing | v2 SDK requires `^4.2.0`; `import * as z from 'zod/v4'` resolves (exports `./v4`) [VERIFIED: npm registry; `node_modules/zod/package.json` line 90 `"./v4"`] |
| Node.js | `>=22` in `engines`; local is 26.13.1 | Runtime | Per CLAUDE.md and D-15. Local Node 26 means `@types/node@^22` is what guards against 26-only APIs. |
| TypeScript | `~6.0.3` (6.0.3) | Compiler | typescript-eslint 8.74.0 peer is `<6.1.0`; npm `latest` is already 7.0.2, so a bare `typescript` install would pick 7.x. Pin `~6.0.3`. [VERIFIED: npm registry] |

### Supporting (dev dependencies)
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@modelcontextprotocol/client` | 2.4.0 | `Client`, `StdioClientTransport` (`/stdio` subpath) for the e2e test | e2e test only; devDependency |
| vitest | 5.1.2 | Test runner | Everything |
| `@vitest/coverage-v8` | 5.1.2 (same exact version) | Coverage | Keep in lockstep with vitest |
| eslint | 10.16.0 | Lint | Flat config; use `defineConfig` from `eslint/config` |
| `@eslint/js` | 10.0.1 | Recommended base | |
| typescript-eslint | 8.74.0 | Type-aware rules | `strictTypeChecked` + `stylisticTypeChecked` |
| `globals` | 17.15.0 | Node globals | |
| prettier | 3.10.1 | Formatting | |
| `eslint-config-prettier` | 10.1.9 | Disable rules that fight Prettier | Last in the config array |
| `@types/node` | `^22` (22.20.7 installed in probe) | Node typings | Match minimum Node |
| `@modelcontextprotocol/inspector` | `^2` via `npx` (2.17.0) | Manual and CLI smoke | Not installed; run via npx |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| v2 SDK | v1 `@modelcontextprotocol/sdk@1.32.2` | Verified working fallback (below). v1 emits JSON Schema draft-07 in `tools/list`; v2 emits 2020-12. Only switch if the real Claude Desktop spike fails. |
| `tseslint.config()` | `defineConfig()` from `eslint/config` | `tseslint.config` is marked `@deprecated` in typescript-eslint 8.74 in favor of ESLint core `defineConfig`. Use `defineConfig`. |

**Installation:**
```bash
# runtime (exactly two)
npm install @modelcontextprotocol/server@^2.4.0 zod@^4.6.7
# dev
npm install -D typescript@~6.0.3 @types/node@^22 vitest@^5.1.2 @vitest/coverage-v8@^5.1.2 \
  eslint@^10.16.0 @eslint/js@^10.0.1 typescript-eslint@^8.74.0 globals@^17.15.0 \
  prettier@^3.10.1 eslint-config-prettier@^10.1.9 @modelcontextprotocol/client@^2.4.0
```
This exact set installed with no peer conflicts and `0 vulnerabilities` in the probe. [VERIFIED: npm install in scratch project, 2026-12-02]

**Version verification:** run this session, `npm view <pkg> version`: server 2.4.0, client 2.4.0, sdk 1.32.2, zod 4.6.7, vitest 5.1.2, eslint 10.16.0, typescript `latest` 7.0.2 (do not use), typescript-eslint 8.74.0, prettier 3.10.1, `@types/node` `latest` 26.6.11 (do not use), inspector 2.17.0. [VERIFIED: npm registry]

## Package Legitimacy Audit

Ran `gsd-tools query package-legitimacy check --ecosystem npm ...` on all 13 packages, then checked registry creation dates and install scripts.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| `@modelcontextprotocol/server` | npm | created 2026-04-01 (about 8 mo) | not queried | github.com/modelcontextprotocol/typescript-sdk | OK | Approved |
| `@modelcontextprotocol/client` | npm | created 2026-04-01 | not queried | same repo | OK | Approved |
| `zod` | npm | long-established | not queried | github.com/colinhacks/zod | OK | Approved |
| `typescript` | npm | long-established | not queried | microsoft/TypeScript | OK | Approved |
| `@eslint/js` | npm | long-established | not queried | eslint/eslint | OK | Approved |
| `vitest` | npm | created 2021-12-03 | not queried | vitest-dev/vitest | SUS (`too-new`) | Flagged, see note |
| `@vitest/coverage-v8` | npm | created 2023-06-06 | not queried | vitest-dev/vitest | SUS (`too-new`) | Flagged |
| `eslint` | npm | created 2013-07-04 | not queried | eslint/eslint | SUS (`too-new`) | Flagged |
| `typescript-eslint` | npm | created 2019-08-13 | not queried | typescript-eslint/typescript-eslint | SUS (`too-new`) | Flagged |
| `globals` | npm | created 2012-11-03 | not queried | sindresorhus/globals | SUS (`too-new`) | Flagged |
| `prettier` | npm | created 2017-01-10 | not queried | prettier/prettier | SUS (`too-new`) | Flagged |
| `eslint-config-prettier` | npm | created 2017-01-29 | not queried | prettier/eslint-config-prettier | SUS (`too-new`) | Flagged |
| `@types/node` | npm | created 2016-05-17 | not queried | DefinitelyTyped | SUS (`too-new`) | Flagged |

**Packages removed due to [SLOP] verdict:** none.

**Packages flagged as suspicious [SUS]:** `vitest`, `@vitest/coverage-v8`, `eslint`, `typescript-eslint`, `globals`, `prettier`, `eslint-config-prettier`, `@types/node`. Evidence that this is the "latest version published recently" heuristic and not a real concern: every one of these packages was created 4 to 14 years ago, none declares a `postinstall` or `install` script (`npm view <pkg>@<ver> scripts.postinstall` empty for all), and across the full 154-package lockfile the only package with an install script is `fsevents` (the standard macOS optional file-watcher dependency pulled in by vitest/vite). Per protocol the planner must still add **one** `checkpoint:human-verify` task before the first `npm install` (review the lockfile diff and confirm the eight names above), rather than eight separate checkpoints.

*All version numbers and package names above were confirmed against the npm registry in this session and, for the two SDK packages, against the official docs and README. Package names for tooling come from the project's pinned CLAUDE.md and were each confirmed by `npm view`.*

## Architecture Patterns

### System Architecture Diagram

```
 Claude Desktop / Claude Code (host)
        │ spawns child process (command + args + env block)
        ▼
 ┌──────────────────────────── node dist/index.js ────────────────────────────┐
 │ index.ts                                                                    │
 │   1. loadConfig(process.env) ──► Config{token?}    (only env read)          │
 │   2. createLogger(token) ──► stderr writer + redact()                      │
 │   3. if no token: logger.warn(...)  ──────────────► stderr                 │
 │   4. process.on(uncaughtException|unhandledRejection) ► redacted stderr,   │
 │        exit(1)                                                              │
 │   5. handle = serveStdio(() => createServer(deps))                          │
 │   6. SIGINT/SIGTERM ──► handle.close() ──► exit(0)                          │
 └───────────────┬────────────────────────────────────────────────────────────┘
                 │ stdin (JSON-RPC lines in)                stdout (JSON-RPC lines OUT, SDK only)
                 ▼                                                  ▲
        SDK serveStdio: first message decides the era ─────────────┘
          initialize  ──► legacy era, factory(ctx.era='legacy')
          server/discover (probe) ──► modern era, factory(ctx.era='modern')
                 │ one McpServer per connection
                 ▼
        server.ts createServer(deps) ── McpServer({name,version},{instructions})
                 │ registerTool(server, def, deps)   [tools/register.ts = SDK seam]
                 ▼
        tools/define-tool.ts  toToolHandler(def, deps)
            try  def.run(args,deps) ──► {content:[text]}
            catch err ──► toToolError(err) (errors.ts static text) ──► {isError:true}
                          └─► logger.error(redacted)  ──► stderr
        tools/get-client-info.ts  (stub: ConfigError if no token, else NotImplemented)
```

### Recommended Project Structure
```
monobank-mcp/
├── package.json            # "type":"module", bin, files, engines, scripts
├── tsconfig.json           # typecheck + lint: noEmit, include src,test,vitest.config.ts
├── tsconfig.build.json     # extends tsconfig.json; emit dist/, rootDir src, include src only
├── eslint.config.js
├── vitest.config.ts
├── .prettierrc / .prettierignore
├── .gitignore              # FIX: add node_modules/, coverage/, *.tgz, *.tsbuildinfo
├── .planning/phases/01-.../SPIKE.md   # real-client results, client versions, v2/v1 verdict
├── src/
│   ├── index.ts            # shebang; SDK seam #1; composition, lifecycle
│   ├── server.ts           # SDK seam #2; createServer(deps) + INSTRUCTIONS
│   ├── config.ts           # the only env reader; zod parse; token trimming; masked inspect
│   ├── logger.ts           # stderr-only logger, redact()
│   ├── errors.ts           # ConfigError etc + toToolError() static templates
│   ├── limits.ts           # documented limits as data (feeds `instructions`)
│   └── tools/
│       ├── register.ts     # SDK seam #3; registerTool()
│       ├── define-tool.ts  # defineTool(), toToolHandler(): single error chokepoint
│       └── get-client-info.ts
└── test/
    ├── global-setup.ts     # builds dist/ once before the run
    ├── helpers/            # spawn helpers, JSON-RPC line checker
    ├── unit/               # logger redaction, config, errors, define-tool
    └── e2e/stdio.test.ts   # handshake (both eras), tools/list, raw stdout, canary, no-token
```
`limits.ts` is a suggestion that satisfies D-13 ("limits live as data constants"); name and location are Claude's discretion.

### Pattern 1: v2 entry with `serveStdio` (verified)
**What:** `serveStdio(factory, options?)` is **synchronous** and returns a `StdioServerHandle` with `close(): Promise<void>`. The factory receives a context `{ era: 'legacy' | 'modern', ... }` (zero-arg factories are still valid) and returns a fresh `McpServer`.
**Source:** `@modelcontextprotocol/server@2.4.0` type declarations `dist/stdio.d.mts` and `dist/createMcpHandler-*.d.mts` read this session; docs https://ts.sdk.modelcontextprotocol.io/v2/serving/stdio [CITED]. Probe compiled under TS 6.0.3 strict and ran. [VERIFIED]
```typescript
#!/usr/bin/env node
// src/index.ts  (shape verified in the probe; logger/config wiring is the planned extension)
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createServer } from './server.js';

const config = loadConfig(process.env);            // the only env read
const logger = createLogger(config.token);         // stderr only, redacts token
if (config.token === undefined) {
  logger.warn('MONOBANK_TOKEN is not set; token-gated tools will return a configuration error.');
}

const handle = serveStdio(() => createServer({ token: config.token, logError: (m) => { logger.error(m); } }));

let closing = false;
const shutdown = (): void => {
  if (closing) return;
  closing = true;
  void handle.close().then(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
```
**Behavior verified in the probe:**
- stdin end (client closes pipe) makes the process exit by itself: exit code 0 about 9 ms later. No extra stdin listener is needed in Phase 1. The d.ts documents that a server holding other keep-alive handles will NOT exit on its own, so later phases that add timers or sockets must `unref()` them or close them in `handle.close()`.
- SIGTERM with the handler above exits 0.
- The factory is called once per connection with `ctx.era`; the d.ts doc comment says it may also be called once for a `server/discover` probe instance that is discarded. **The factory must be side-effect free** (no logging, no shared-state creation). Create config, logger, and later the Monobank client, cache and limiter once in `index.ts` and inject; never inside the factory.
- `onerror` option exists on `serveStdio` for out-of-band errors. Route it to `logger.error` (it is reporting only).

### Pattern 2: `McpServer` with `instructions` and `registerTool` (verified)
`new McpServer(serverInfo, options)` where `options.instructions` is a string; `capabilities.tools` is inferred automatically when a tool is registered (Inspector `initialize` output showed `"capabilities":{"tools":{"listChanged":true}}` with no capabilities passed). [VERIFIED: probe + `mcp-*.d.mts` `ServerOptions.instructions`]
```typescript
// src/server.ts   (SDK seam #2)
import { McpServer } from '@modelcontextprotocol/server';
import { registerTool } from './tools/register.js';
import { getClientInfo } from './tools/get-client-info.js';
import type { ToolDeps } from './tools/define-tool.js';
import { INSTRUCTIONS } from './instructions.js'; // or inline const

export function createServer(deps: ToolDeps): McpServer {
  const server = new McpServer({ name: 'monobank-mcp', version: '0.0.0' }, { instructions: INSTRUCTIONS });
  registerTool(server, getClientInfo, deps);
  return server;
}
```
`version` should come from `package.json` (read once at build or import via JSON import) so it cannot drift; for Phase 1 a constant is acceptable but flag it for Phase 6 (release-please bumps `package.json` only).

### Pattern 3: `defineTool` + non-generic `registerTool` (compiled and linted in the probe)
Two typing traps found and fixed while compiling this:
1. A **generic** `registerTool<S extends z.ZodObject>(server, def: ToolDef<S>, ...)` fails with TS2769 because the SDK's callback type is a conditional type on the schema that TS cannot resolve for an unresolved `S`. Make `registerTool` **non-generic** (`ToolDef<z.ZodObject>`), and declare `run` with **method syntax** so `ToolDef<SpecificSchema>` is assignable (bivariance). Each tool still gets full typing of `args` through `defineTool<S>`.
2. The handler's return type must be assignable to the SDK's `CallToolResult`, which has an index signature (`[x: string]: unknown`). A plain `type` alias is flagged by `@typescript-eslint/consistent-type-definitions`; an `interface` **with an explicit `[x: string]: unknown` index signature** satisfies both the SDK and the lint rule.
```typescript
// src/tools/define-tool.ts  (no SDK import; compiled with TS 6.0.3 strict + strictTypeChecked lint)
import type * as z from 'zod/v4';

export interface ToolResult {
  [x: string]: unknown;
  content: { type: 'text'; text: string }[];
  isError?: boolean;
}
export interface ToolDeps {
  token: string | undefined;
  logError: (message: string) => void;
}
export interface ToolDef<S extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  inputSchema: S;
  run(args: z.infer<S>, deps: ToolDeps): Promise<string> | string; // method syntax on purpose
}
export function defineTool<S extends z.ZodObject>(def: ToolDef<S>): ToolDef<S> { return def; }

export function toToolHandler<S extends z.ZodObject>(def: ToolDef<S>, deps: ToolDeps) {
  // The SDK has already validated `args` against def.inputSchema before the handler runs.
  return async (args: unknown): Promise<ToolResult> => {
    try {
      return { content: [{ type: 'text', text: await def.run(args as z.infer<S>, deps) }] };
    } catch (err) {
      deps.logError(`tool ${def.name} failed: ${err instanceof Error ? err.name : 'unknown'}`);
      return { content: [{ type: 'text', text: 'Internal error.' }], isError: true };
    }
  };
}
```
The planner should extend the `catch` to `toToolError(err)` (returns the static text for `ConfigError` and `NotImplementedError`, `'Internal error.'` otherwise). Log only `err.name` plus a redacted message, never the raw object.
```typescript
// src/tools/register.ts   (SDK seam #3)
import type { McpServer } from '@modelcontextprotocol/server';
import type * as z from 'zod/v4';
import { toToolHandler, type ToolDef, type ToolDeps } from './define-tool.js';

export function registerTool(server: McpServer, def: ToolDef<z.ZodObject>, deps: ToolDeps): void {
  server.registerTool(
    def.name,
    { title: def.title, description: def.description, inputSchema: def.inputSchema, annotations: { readOnlyHint: true } },
    toToolHandler(def, deps),
  );
}
```
`readOnlyHint: true` is hard-wired in `register.ts`, so no tool can forget it (D-05, FOUND-05).

### Pattern 4: Stub tool shape
```typescript
// src/tools/get-client-info.ts
import * as z from 'zod/v4';
import { defineTool } from './define-tool.js';
import { ConfigError, NotImplementedError } from '../errors.js';

export const getClientInfo = defineTool({
  name: 'get_client_info',
  title: 'Get client info',
  description:
    'Read-only. Requires the MONOBANK_TOKEN environment variable (a personal token). ' +
    'Documented Monobank limit: 1 request per 60 seconds; do not retry in a loop. NOT IMPLEMENTED YET in this build.',
  inputSchema: z.object({
    refresh: z.boolean().optional().describe('Reserved. Ignored until client info is implemented.'),
  }),
  run: (_args, deps) => {
    if (deps.token === undefined) throw new ConfigError();
    throw new NotImplementedError('get_client_info');
  },
});
```
Note on FOUND-05 ("described fields"): an empty `z.object({})` makes the described-field check vacuous. A single optional described field on the stub keeps the check meaningful; this is an Open Question (see below) because Phase 3 owns the real argument list.

### Pattern 5: Logger and redaction (sketch, not compiled)
```typescript
// src/logger.ts
export function createRedactor(token: string | undefined): (s: string) => string {
  return (s) => {
    let out = s.replace(/x-token["']?\s*[:=]\s*["']?[^\s"',}]+/gi, 'x-token: [REDACTED]');
    if (token !== undefined && token.length > 0) out = out.replaceAll(token, '[REDACTED]');
    return out;
  };
}
export function createLogger(token: string | undefined) {
  const redact = createRedactor(token);
  const write = (level: string, msg: string): void => {
    process.stderr.write(`[monobank-mcp] ${level}: ${redact(msg)}\n`);
  };
  return { warn: (m: string) => { write('warn', m); }, error: (m: string) => { write('error', m); }, info: (m: string) => { write('info', m); } };
}
```
- **Guard the empty token**: `'abc'.replaceAll('', 'X')` inserts the replacement between every character. Never call it with an empty token (shown above).
- Use `process.stderr.write` with a pre-built string, not `console.error(obj)`: `console.error` formats objects and `Error` causes in ways the redactor does not see.
- Logger accepts strings only. Callers redact `Error.message` and `.stack` through the same function before logging (D-09 handlers).
- `config.ts` should trim whitespace and a single pair of surrounding quotes from the token (a pasted token with a trailing newline otherwise breaks the redaction exact-match and later the header), then treat empty-after-trim as "not set". Whether a Monobank token has a fixed length or charset is not verified, so redaction is exact-match only (A2).
- Give the `Config` object a custom `toJSON` and `[Symbol.for('nodejs.util.inspect.custom')]` that masks the token, so accidental `JSON.stringify(config)` or `util.inspect(config)` cannot leak it.

### Pattern 6: Fatal-error handlers (D-09)
```typescript
process.on('uncaughtException', (err) => { logger.error(`uncaughtException: ${err.name}: ${err.message}`); process.exit(1); });
process.on('unhandledRejection', (reason) => { logger.error(`unhandledRejection: ${reason instanceof Error ? `${reason.name}: ${reason.message}` : 'non-error'}`); process.exit(1); });
```
Because the logger redacts, the token cannot leak via these. Make the handler registration a function (`installFatalHandlers({ logger, exit })`) with an injected `exit`, so a unit test can call the handler without killing vitest.

### Anti-Patterns to Avoid
- **Reading `process.env` outside `config.ts`** (D-10). Lint can enforce it with `no-restricted-properties` on `process.env` in `src/**` except `config.ts` and `index.ts`.
- **Bracket env access** `process.env['MONOBANK_TOKEN']`: `@typescript-eslint/dot-notation` (in `strictTypeChecked`) errors on it (hit this session). Use `process.env.MONOBANK_TOKEN`.
- **Throwing raw errors out of a tool**: the SDK puts `err.message` straight into the result. Verified: a handler `throw new Error('boom ' + process.env.MONOBANK_TOKEN)` returned `{"content":[{"type":"text","text":"boom CANARY"}],"isError":true}`. Always go through the `defineTool` catch.
- **Side effects in the `serveStdio` factory** (see Pattern 1).
- **A stub that returns `isError: true` when a token is present, called by the Inspector CLI smoke**: the Inspector CLI exits 5 on any `isError` tool result (verified). The Phase 5 smoke must use `tools/list`/`initialize`, not `tools/call` on this stub.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| JSON-RPC framing, stdin/stdout transport, era negotiation | custom stdio loop | `serveStdio` | It owns stdin close, partial-line buffering (10 MB cap), era selection and legacy-client serving. |
| Tool argument validation and error shape for bad args | manual arg checks | zod `inputSchema` via `registerTool` | Verified: invalid args never reach the handler and come back as `{isError:true, "Input validation error: Invalid arguments for tool boom: n: Invalid input: expected number, received string"}`. |
| JSON Schema for `tools/list` | hand-written schema | `z.object(...)` with `.describe()` | Verified output carries per-property `description` and `$schema` 2020-12. |
| Spawning the server in tests and speaking MCP to it | custom spawn plus JSON-RPC client | `Client` + `StdioClientTransport` from `@modelcontextprotocol/client` | Handles both eras and teardown. Still use a raw `child_process.spawn` for the stdout-purity test, because the SDK client would hide a stray line by skipping or erroring on it. |
| CLI/Inspector smoke | custom handshake script | `npx @modelcontextprotocol/inspector@^2 --cli ...` | Verified syntax below. |
| Env var parsing | ad-hoc `process.env` checks | zod schema in `config.ts` | One place, typed, testable. |
| `.env` loading | dotenv | nothing | dotenv >= 17 prints to stdout by default; the client injects env anyway (and CLAUDE.md forbids it). |

**Key insight:** every piece that can corrupt the wire or leak the token is something the SDK or one small module already owns. The phase's value is wiring plus proof tests, not new machinery.

## Common Pitfalls

### Pitfall 1: `.gitignore` is a Python template and does not ignore `node_modules/`
**What goes wrong:** `git add -A` after `npm install` stages tens of thousands of files, possibly including a local `.env`-adjacent artifact.
**Why it happens:** The existing `.gitignore` ignores `dist/`, `.env`, `*.log` but contains no `node_modules`, `coverage/`, `*.tgz` or `*.tsbuildinfo` entries. [VERIFIED: grep of `/Users/eduardbateiko/Projects/monobank-mcp/.gitignore`, only `dist/` (line 13), `.env` (line 153), `*.log` (line 60) match]
**How to avoid:** First Wave 0 task appends `node_modules/`, `coverage/`, `*.tgz`, `*.tsbuildinfo`, and keeps `package-lock.json` tracked. Verify with `git check-ignore -v node_modules coverage`.
**Warning signs:** `git status` lists `node_modules/` after the first install.

### Pitfall 2: `"type": "module"` missing
**What goes wrong:** `tsc` fails: `TS1295: ECMAScript imports and exports cannot be written in a CommonJS file under 'verbatimModuleSyntax'`. [VERIFIED: reproduced in the probe]
**How to avoid:** `package.json` has `"type": "module"` before the first compile. (Also a duplicate `"type"` key from a bad `npm init` edit produced silent CJS output in the probe; check `dist/index.js` starts with `import`, not `"use strict"`.)

### Pitfall 3: Type-aware ESLint cannot see `test/` or config files
**What goes wrong:** `eslint .` errors `was not found by the project service. Consider either including it in the tsconfig.json or including it in allowDefaultProject` for every test file and `*.config.*`. [VERIFIED: reproduced]
**How to avoid:** Two tsconfigs. `tsconfig.json` (the one `projectService` finds): `noEmit: true`, `include: ["src","test","vitest.config.ts"]`. `tsconfig.build.json`: `extends`, `noEmit: false`, `outDir: "dist"`, `rootDir: "src"`, `include: ["src"]`, `sourceMap: true`. For plain JS config files add `{ files: ['**/*.js','**/*.mjs'], extends: [tseslint.configs.disableTypeChecked] }`. With `rootDir: "src"` the output is flat: `dist/index.js` (matches `bin`). [VERIFIED: typecheck, lint and build all pass with this layout]

### Pitfall 4: A stdout-purity test that can pass vacuously
**What goes wrong:** A raw child spawned and given no input emits nothing, so "every line parses as JSON-RPC" passes on zero lines. Also, the SDK `Client` tolerates or errors on junk in ways that hide which line was bad.
**How to avoid:** Send `initialize`, `notifications/initialized`, `tools/list` and a `tools/call` by hand, wait for the responses, assert **at least 3 lines**, each `JSON.parse`-able with `jsonrpc === '2.0'`. Add a **negative control**: a tiny fixture script that does `console.log('not json')` and a helper `assertStdoutIsJsonRpc` that must throw on it (proves the checker can fail). Also test the no-token startup path, because that is where a warning is most likely to be mis-routed to stdout.

### Pitfall 5: Canary test that passes because the canary never had a chance to appear
**What goes wrong:** The canary is only set in one scenario, or the child's real environment (the parent's real `MONOBANK_TOKEN`) leaks into the test.
**How to avoid:** `StdioClientTransport` only inherits `HOME, LOGNAME, PATH, SHELL, TERM, USER` plus whatever `env` you pass (verified in `stdio.mjs`: `env: { ...getDefaultEnvironment(), ...serverParams.env }`). So pass `env: { MONOBANK_TOKEN: CANARY }` explicitly; for the raw `spawn`, pass an explicit env object (`{ PATH, MONOBANK_TOKEN: CANARY }`), not `process.env`. Set `stderr: 'pipe'` so stderr is captured (default is `'inherit'`, which the test cannot assert on). Exercise: handshake, `tools/list`, a successful-path `tools/call` (token present, "not implemented"), an invalid-args call, and an unknown tool name. Assert the canary is absent from the concatenation of stdout, stderr, and every result `JSON.stringify`. Add one test that registers a throwing tool through `defineTool` (unit level) and asserts the mapped static text, proving the wrapper blocks the leak path in Pitfall 6.

### Pitfall 6: Thrown `Error.message` goes to the model verbatim
**What goes wrong:** Any later `throw new Error(\`...${token}...\`)` (or an upstream error string) reaches Claude. [VERIFIED: probe returned `boom CANARY` in the tool result]
**How to avoid:** `defineTool` catch-all returning only static text (Pattern 3). Add a lint or review rule: no `throw new Error(` in `src/tools/**`; throw typed errors from `errors.ts`.

### Pitfall 7: Invoking an unknown tool is a protocol error, not an `isError` result
**What goes wrong:** Tests expecting `{isError:true}` for a bad tool name get a rejected promise: `callTool({name:'nope'})` rejected with `Tool nope not found`. [VERIFIED]
**How to avoid:** In the canary test use `await expect(client.callTool(...)).rejects...` for unknown tools, and `isError` assertions only for known tools with bad args or handler failures.

### Pitfall 8: `@modelcontextprotocol/inspector` CLI facts differ from STACK.md
- STACK.md says "the CLI has no env flag". Inspector 2.17.0 **does** have `-e <env>` (KEY=VALUE). [VERIFIED: `--help`; `--cli -e MONOBANK_TOKEN=CANARY node dist/index.js --method tools/call ...` ran with the env applied]
- Exit codes observed: `0` ok, `5` when a tool returns `isError:true`, `1` when the target script does not exist (STACK.md claims `4` for server unreachable; not reproduced with a missing script; the exact code for a spawn that exits mid-handshake was not tested).
- Inspector prints the child's stderr on its own stderr; pipe `2>/dev/null` when feeding stdout to `jq`. [VERIFIED]
- Needs Node `^22.23.4 || ^24.22.1 || >=26.12.1` [VERIFIED: `npm view ... engines`]; local Node 26.13.1 is fine.

### Pitfall 9: Claude Desktop needs absolute paths during the spike
**What goes wrong:** Desktop is a GUI app that does not source the shell profile; a bare `node` or `npx` may not resolve (nvm/asdf/volta). Phase 1 cannot use `npx -y @bateikoed/monobank-mcp` because the package is not published until Phase 6.
**How to avoid:** For the spike use `"command": "/opt/homebrew/bin/node"` (this machine's `which node`) and `"args": ["/Users/eduardbateiko/Projects/monobank-mcp/dist/index.js"]`. Check `~/Library/Logs/Claude/mcp.log` (exists on this machine) and the per-server log for the stderr warning and any JSON parse error. The per-server log filename pattern (`mcp-server-<name>.log`) and "must fully quit and relaunch Desktop after editing the config" are assumed (A1, A3). [PITFALLS.md describes the PATH issue; treated as secondary]

### Pitfall 10: Later-phase hang risk (note for Phase 2+)
`serveStdio` exits on stdin close only if nothing else holds the event loop. Phase 2 adds `fetch` (keep-alive sockets), timers for TTL and limiter. Add an e2e assertion now (spawn, handshake, close stdin, assert exit within about 2 s) so the regression is caught when it first appears. The Phase 1 version of this test passes (9 ms in the probe).

## Code Examples

### Config (zod) with the only env read
```typescript
// src/config.ts   (sketch, not compiled)
import * as z from 'zod/v4';

const EnvSchema = z.object({
  MONOBANK_TOKEN: z.string().optional(),
  MONOBANK_API_BASE_URL: z.string().url().optional(), // test-only, unused until Phase 2 (D-10)
});

export interface Config { readonly token: string | undefined; readonly apiBaseUrl: string | undefined }

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = EnvSchema.parse(env);
  const raw = parsed.MONOBANK_TOKEN?.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  return Object.freeze({ token: raw === '' ? undefined : raw, apiBaseUrl: parsed.MONOBANK_API_BASE_URL });
}
```
`EnvSchema.parse(env)` on a full `process.env` strips unknown keys by default, so it cannot throw on unrelated variables. On a `ZodError`, log only issue paths, never `received` values (a malformed `MONOBANK_API_BASE_URL` echo is harmless, but keep the habit).

### Errors with static messages
```typescript
// src/errors.ts   (sketch)
export class ConfigError extends Error {
  constructor() { super('MONOBANK_TOKEN is not set.'); this.name = 'ConfigError'; }
}
export class NotImplementedError extends Error {
  constructor(readonly tool: string) { super(`${tool} is not implemented yet.`); this.name = 'NotImplementedError'; }
}
export const CONFIG_ERROR_TEXT =
  'MONOBANK_TOKEN is not set, so this tool cannot reach Monobank. Ask the user to set it. ' +
  'Claude Desktop: add "env": {"MONOBANK_TOKEN": "<your token>"} to this server in claude_desktop_config.json, then fully restart Claude Desktop. ' +
  'Claude Code: claude mcp add monobank -e MONOBANK_TOKEN=<your token> -- <command to start this server>. ' +
  'Get a token at https://api.monobank.ua/. Do not ask the user to paste the token into the chat.';
export function toToolError(err: unknown): string {
  if (err instanceof ConfigError) return CONFIG_ERROR_TEXT;
  if (err instanceof NotImplementedError) return `${err.tool} is not implemented yet in this build. Nothing was requested from Monobank.`;
  return 'Internal error.';
}
```
`claude mcp add` syntax verified against the installed CLI (`claude mcp add my-server -e API_KEY=xxx -- node ./my-server.js`); `-e` is variadic, so the name goes first and `--` separates the command. [VERIFIED: `claude mcp add --help`, Claude Code 2.1.326] The "get a token" URL is the Monobank API landing named in PROJECT.md; the exact token-issuing page was not re-verified (A4), so word it generically if unsure.

### `instructions` string (D-13/D-14 compliant; wording is discretionary)
```typescript
export const INSTRUCTIONS = [
  'Read-only access to the user\'s own Monobank data via the Monobank Personal API. This server cannot move money.',
  'Token-requiring tools need the MONOBANK_TOKEN environment variable; if a tool says it is missing, tell the user how to set it. Never ask the user to paste the token into chat.',
  'Documented Monobank limits: client info and statements allow 1 request per 60 seconds; currency rates are public and cached.',
  'If a tool returns a rate-limit error with retryAfterSeconds, wait that long or answer from earlier results. Do not retry in a loop.',
].join('\n');
```
Keep numbers sourced from a `limits.ts` constants object so Phases 2 to 4 correct one place. The 60 s figures are the documented limits per PROJECT.md; the per-endpoint semantics and the `/bank/currency` interval are still unverified, hence "Documented" wording (D-14).

### e2e test harness (compiled and green in the probe)
```typescript
// test/global-setup.ts
import { execFileSync } from 'node:child_process';
export default function setup(): void {
  execFileSync('npm', ['run', 'build'], { stdio: 'inherit' }); // tsc -p tsconfig.build.json
}
// vitest.config.ts
import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['test/**/*.test.ts'], globalSetup: ['./test/global-setup.ts'], testTimeout: 15_000 } });
```
```typescript
// test/e2e/stdio.test.ts  (core of the verified probe; extend with the cases in the Validation section)
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('../../dist/index.js', import.meta.url));

// Handshake in the 2025 era (default) and the 2026-07-28 era:
//   new Client({ name: 't', version: '0' })                                              -> era 'legacy'
//   new Client({ name: 't', version: '0' }, { versionNegotiation: { mode: 'auto' } })    -> era 'modern'
//   new Client({ ... }, { versionNegotiation: { mode: { pin: '2026-07-28' } } })          -> era 'modern'
const transport = new StdioClientTransport({
  command: process.execPath, args: [entry], env: { MONOBANK_TOKEN: 'CANARY' }, stderr: 'pipe',
});
const client = new Client({ name: 't', version: '0' });
await client.connect(transport);
const { tools } = await client.listTools();
// tools[0].annotations?.readOnlyHint === true; client.getInstructions() contains 'Read-only'
await client.close();
```
Verified client API: `client.connect(transport)`, `client.listTools()`, `client.callTool({name, arguments})`, `client.getInstructions()`, `client.getServerVersion()`, `client.getProtocolEra()`, `client.getNegotiatedProtocolVersion()`, `client.close()`. `StdioClientTransport` options: `command`, `args`, `env`, `stderr` (`'pipe'` exposes `transport.stderr` as a stream), `cwd`. [VERIFIED: `client-*.d.mts`, `stdio.d.mts`]

Notes: in `mode: 'auto'` on stdio the client spawns a short-lived sibling process to probe (one extra spawn per connect), so the server's stderr warning appears twice but only one process serves the session. Use `process.execPath` as the command so the test uses the same Node as vitest, not whatever `node` is on the child's reduced `PATH`.

### Inspector smoke (verified syntax)
```bash
npx -y @modelcontextprotocol/inspector@^2 --cli node dist/index.js --method tools/list --format json 2>/dev/null \
  | jq -e '.result.tools | map(.name) | index("get_client_info")'        # exit 0, prints 0
npx -y @modelcontextprotocol/inspector@^2 --cli node dist/index.js --method initialize --format json
# -> {"result":{"serverInfo":{...},"protocolVersion":"2025-11-25","capabilities":{"tools":{"listChanged":true}},"instructions":"..."}}
npx -y @modelcontextprotocol/inspector@^2 --cli -e MONOBANK_TOKEN=CANARY node dist/index.js --method tools/call --tool-name get_client_info --format json   # exit 5 (isError)
```
Cold `npx` takes about 4.4 s here. Phase 1 exposes this as an `npm run smoke` script for the manual spike; wiring it into CI is Phase 5.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `@modelcontextprotocol/sdk` v1 `McpServer` + `StdioServerTransport` + `server.connect()` | `@modelcontextprotocol/server` v2 `serveStdio(factory)` | v2 stable 2026-07-27 | Factory per connection; legacy 2025-era clients served by default. |
| Raw-shape `inputSchema: { a: z.string() }` | `inputSchema: z.object({...})` | v2 | Raw-shape form still compiles but is typed `@deprecated`; use `z.object`. |
| `tseslint.config(...)` | `defineConfig(...)` from `eslint/config` | typescript-eslint 8.x | `tseslint.config` carries `@deprecated`. |
| v1 JSON Schema draft-07 in `tools/list` | JSON Schema 2020-12 | v2 | Verified: v2 emits `"$schema":"https://json-schema.org/draft/2020-12/schema"`; v1 1.32.2 emits draft-07. Claude Code 2.1.326 accepted the 2020-12 schema. |

**Deprecated/outdated:**
- PITFALLS.md Pitfall 13 recommends pinning the v1 line and "v2 documented as beta". Superseded: npm `latest` of `@modelcontextprotocol/server` is 2.4.0 and its README states v2 is the stable line (CONTEXT D-01 already reflects this).
- ARCHITECTURE.md Pattern 1 writes `void serveStdio(...)`. `serveStdio` is synchronous and returns a handle; keep the handle (needed for D-09 shutdown).
- STACK.md claims the Inspector CLI has no env flag; it has `-e`.

## Real-Client Evidence and the Manual Spike

**Done in this session (automated, throwaway probe, not the real artifact):**

| Client | Version | Result |
|--------|---------|--------|
| SDK `Client` legacy era | `@modelcontextprotocol/client` 2.4.0 | negotiated `2025-11-25`, era `legacy`, tool listed, `instructions` delivered, tool call returned `isError` result |
| SDK `Client` `mode:'auto'` and `{pin:'2026-07-28'}` | same | negotiated `2026-07-28`, era `modern`, same results |
| Raw JSON-RPC `initialize` with `protocolVersion` `2025-06-18` and `2024-11-05` | hand-written | server answered and echoed the requested version; stdout lines all valid JSON |
| Inspector CLI | 2.17.0 | `initialize`, `tools/list` ok |
| **Claude Code** | **2.1.326** | `claude -p ... --mcp-config <file> --strict-mcp-config --output-format stream-json --verbose`: init message `mcp_servers:[{"name":"monobank-probe","status":"connected","source":"dynamic"}]` and tool `mcp__monobank-probe__get_client_info` listed [VERIFIED: probe run] |

**Still manual (cannot be automated; this is the Phase 1 spike's real deliverable):**
1. Claude Desktop (7.37095.0 installed, [VERIFIED: Info.plist]): add the server with absolute paths, fully relaunch, confirm it appears connected (no "Server disconnected"), ask Claude to call `get_client_info` with no token and confirm the model relays the actionable config message; then with a token set confirm the "not implemented" message. Check `~/Library/Logs/Claude/mcp.log` for the stderr warning and absence of JSON parse errors.
2. Claude Code persistent registration against the **built artifact**: `claude mcp add monobank -- /opt/homebrew/bin/node /Users/eduardbateiko/Projects/monobank-mcp/dist/index.js`, then `claude mcp list` shows connected and the tool is callable from a session. Remove it afterwards (`claude mcp remove monobank`).
3. Record in `SPIKE.md`: client names and versions, protocol era negotiated if visible, pass/fail per criterion, and the v2-or-v1 verdict; then update PROJECT.md Key Decisions (also replace the v1 package name in "Active" requirements) and STATE.md Blockers.

**v1 fallback (only if the Desktop spike fails), verified to work in a scratch run:**
```typescript
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
const server = new McpServer({ name: 'x', version: '1' }, { instructions: '...' });
server.registerTool('t', { description: 'd', inputSchema: { a: z.string().describe('a').optional() }, annotations: { readOnlyHint: true } }, async () => ({ content: [{ type: 'text', text: 'ok' }] }));
await server.connect(new StdioServerTransport());
```
Differences that the SDK seam must absorb: v1 `inputSchema` takes a raw shape (not `z.object`), tool callback signature, `tools/list` schema is draft-07, `serveStdio` and the factory do not exist (one long-lived `McpServer`), and package/exports are `@modelcontextprotocol/sdk/server/*.js`. This confirms that keeping the three seam files (D-02) makes the swap contained. [VERIFIED: ran against `@modelcontextprotocol/sdk@1.32.2` with `zod/v4`]

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Claude Desktop must be fully quit and relaunched after editing `claude_desktop_config.json` | Pitfall 9 / spike | Spike step fails confusingly; low cost to retry |
| A2 | Monobank token has no fixed length/charset, so redaction is exact-match plus the `X-Token` pattern only | Pattern 5 | If tokens have a known format a regex backstop could be added; exact-match still catches the real token |
| A3 | Claude Desktop per-server log files are named `mcp-server-<name>.log` next to `mcp.log` (only `mcp.log` was seen on disk, because no MCP server has run) | Pitfall 9 | Wrong filename; tester just lists the directory |
| A4 | The Monobank token-issuing URL is `https://api.monobank.ua/` (from PROJECT.md "docs" link); the exact token page was not fetched | Errors example | Wrong link in the error text; make wording generic or verify in Phase 6 docs |
| A5 | Recommend `"private": true` in `package.json` until Phase 6 to prevent an accidental publish; `npm pack` still works | Project skeleton | If Phase 5's packed-tarball check dislikes it, remove earlier; trivial |
| A6 | A single `checkpoint:human-verify` before `npm install` satisfies the SUS-package protocol for all eight flagged dev packages | Package Legitimacy Audit | Planner may prefer separate gates; process only |
| A7 | Claude Desktop 7.37095.0 opens with a 2025-era `initialize` (not verified; irrelevant to correctness because both eras are served) | Real-Client Evidence | None for correctness; only affects what SPIKE.md records |

## Open Questions (RESOLVED)

1. **Should the stub carry a described input field so FOUND-05's "described fields" check is non-vacuous?**
   - What we know: SDK accepts `z.object({})`; Phase 3's real `get_client_info` argument list is not decided.
   - What's unclear: whether Phase 3 wants a `refresh`-style flag.
   - Recommendation: give the stub one optional described field (e.g. `refresh`, "Reserved, ignored until implemented") and make the e2e assertion iterate every property of every tool. If Phase 3 drops it, the tool-list assertion still holds for later tools. 
   - **RESOLVED:** plan 01-02 Task 1 adds one optional described `refresh` field to the stub; its e2e test iterates every property.

2. **How is the SDK version printed in `serverInfo.version` kept honest?**
   - Recommendation: hard-code `'0.0.0'` in Phase 1 with a `// TODO(phase 6)` and a unit test comparing it to `package.json` once release-please lands, or import `package.json` with `with { type: 'json' }` now. Discretionary.
   - **RESOLVED:** plan 01-02 Task 1 hard-codes `SERVER_VERSION` and its e2e test checks it equals `package.json` version.

3. **Exact Inspector exit code for "server process exited mid-handshake".** STACK.md says 4; only exit 1 (missing script) and 5 (tool error) were observed. Not needed in Phase 1 (smoke is Phase 5); re-verify then.
   - **RESOLVED (deferred):** Phase 5 owns the Inspector smoke and re-verifies this exit code.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | build, test, run | yes | 26.13.1 (`/opt/homebrew/bin/node`) | — (note: declared `engines >=22`; `@types/node@^22` guards Node-26-only APIs) |
| npm | install, scripts | yes | 11.20.0 | — |
| Claude Code CLI | spike | yes | 2.1.326 (`/opt/homebrew/bin/claude`) | — |
| Claude Desktop | spike (manual) | yes | 7.37095.0 (`/Applications/Claude.app`), config at `~/Library/Application Support/Claude/claude_desktop_config.json` | none; cannot be automated |
| `jq` | Inspector smoke assertions | yes | `/usr/bin/jq` | `node -e` JSON parse |
| `@modelcontextprotocol/inspector` | smoke / manual | via `npx` (2.17.0), needs Node `^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1` | OK on 26.13.1 | — |
| `timeout` command | n/a | **no** (macOS has none; `timeout 120 claude ...` failed with exit 127) | — | Do not use `timeout` in npm scripts; CI is Linux but keep scripts portable |
| git | commits | yes | — | — |

**Missing dependencies with no fallback:** none for building. Claude Desktop verification is manual by nature.
**Missing dependencies with fallback:** none blocking.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5.1.2 (+ `@vitest/coverage-v8` 5.1.2) |
| Config file | `vitest.config.ts` (none yet; Wave 0). `globalSetup: ['./test/global-setup.ts']` runs `npm run build` once. |
| Quick run command | `npx vitest run test/unit` (about 1 s, no build needed) |
| Full suite command | `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build` (`npm test` = `vitest run`; e2e takes about 3 s including the build) |

Wiring `scripts`: `build` = `tsc -p tsconfig.build.json`, `typecheck` = `tsc --noEmit`, `lint` = `eslint .`, `format:check` = `prettier --check .`, `test` = `vitest run`, `smoke` = the Inspector `tools/list` + `jq` line above. Add a `.prettierignore` with `dist`, `coverage`, `.planning`, `.claude`, `package-lock.json` so `format:check` does not try to reformat planning docs.

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| FOUND-01 | Built server completes `initialize` and `tools/list` in legacy and modern era with the SDK client | e2e | `npx vitest run test/e2e/stdio.test.ts -t handshake` | Wave 0 |
| FOUND-01 | Inspector CLI lists `get_client_info` | smoke | `npm run smoke` | Wave 0 |
| FOUND-01 | Real Claude Desktop and Claude Code connect and list the stub | **manual only** | n/a — steps in "Real-Client Evidence", recorded in `SPIKE.md` | Wave 0 (SPIKE.md) |
| FOUND-02 | Raw child's every stdout line is JSON-RPC; at least 3 lines; checker fails on a negative-control script | e2e | `npx vitest run test/e2e/stdio.test.ts -t stdout` | Wave 0 |
| FOUND-02 | No `console.log` in `src/` | lint | `npm run lint` (`no-console` error, allow `error`) | Wave 0 |
| FOUND-02 | Process exits promptly on stdin close (hang guard) | e2e | `npx vitest run test/e2e/stdio.test.ts -t "stdin close"` | Wave 0 |
| FOUND-03 | No token: handshake succeeds, stderr contains the warning (without any token text), tool call returns `isError` with text containing `MONOBANK_TOKEN`, `claude_desktop_config.json`/`env` and `claude mcp add` | e2e | `npx vitest run test/e2e/stdio.test.ts -t "no token"` | Wave 0 |
| FOUND-03 | `loadConfig` trims, strips one pair of quotes, treats empty as unset | unit | `npx vitest run test/unit/config.test.ts` | Wave 0 |
| FOUND-04 | `client.getInstructions()` is non-empty and mentions read-only, `MONOBANK_TOKEN`, 60 seconds, `retryAfterSeconds`; tool description mentions the prerequisite | e2e | `npx vitest run test/e2e/stdio.test.ts -t instructions` | Wave 0 |
| FOUND-05 | For every tool in `tools/list`: `annotations.readOnlyHint === true`; `inputSchema.type === 'object'`; every property has a non-empty `description` | e2e | `npx vitest run test/e2e/stdio.test.ts -t "tools/list"` | Wave 0 |
| SEC-01 | Canary: across handshake, list, token-present call, no-token call, invalid-args call and unknown tool, the canary is absent from stdout, stderr and all results | e2e | `npx vitest run test/e2e/stdio.test.ts -t canary` | Wave 0 |
| SEC-01 | `redact()` removes the token and `X-Token: ...`; empty token does not corrupt text | unit | `npx vitest run test/unit/logger.test.ts` | Wave 0 |
| SEC-01 | Fatal-error handlers log a redacted line and call injected `exit(1)` | unit | `npx vitest run test/unit/lifecycle.test.ts` | Wave 0 |
| SEC-01 | `defineTool` catch-all returns static text for a handler that throws a message containing the token | unit | `npx vitest run test/unit/define-tool.test.ts` | Wave 0 |
| SEC-01 | `Config` serialization (`JSON.stringify`, `util.inspect`) masks the token | unit | `npx vitest run test/unit/config.test.ts` | Wave 0 |
| TEST-02 | The e2e file spawns `dist/index.js` (built artifact) | e2e | `npx vitest run test/e2e` | Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run test/unit` plus `npm run typecheck && npm run lint` for touched files.
- **Per wave merge:** `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`.
- **Phase gate:** full suite green, `npm run smoke` green, `SPIKE.md` written with Desktop and Claude Code results, before `/gsd-verify-work`.

### Wave 0 Gaps
- [ ] `.gitignore` additions (`node_modules/`, `coverage/`, `*.tgz`, `*.tsbuildinfo`)
- [ ] `package.json`, `tsconfig.json`, `tsconfig.build.json`, `eslint.config.js`, `.prettierrc`, `.prettierignore`, `vitest.config.ts`, `package-lock.json`
- [ ] `test/global-setup.ts`, `test/helpers/` (spawn + JSON-RPC line checker with negative control), `test/e2e/stdio.test.ts`
- [ ] `test/unit/{logger,config,errors,define-tool,lifecycle}.test.ts`
- [ ] Framework install: the `npm install` commands above (after the human-verify checkpoint for SUS packages)
- [ ] `.planning/phases/01-walking-skeleton-and-handshake/SPIKE.md` template

## Security Domain

`security_enforcement` is enabled (absent from config means enabled; `security_asvs_level: 1`, `security_block_on: high`).

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no (the server has no user auth; the Monobank token is an outbound credential handled in later phases) | — |
| V3 Session Management | no | stdio child, one connection |
| V4 Access Control | partial | Read-only by construction; every tool `readOnlyHint: true`; no write endpoints exist in the codebase |
| V5 Input Validation | yes | zod `inputSchema` validated by the SDK before the handler runs; env validated by zod in `config.ts` |
| V6 Cryptography | no | No crypto in this phase; do not hand-roll hashing or encoding of the token |
| V7 Error Handling and Logging | yes | Static error templates, `defineTool` catch-all, stderr-only redacting logger, canary test |
| V8 Data Protection | yes | Token only in process memory from env; never in argv, tool args, logs, or output; no persistence |
| V10 Malicious Code / Supply chain | yes | Two runtime deps; committed lockfile; `npm ci` in CI (Phase 5); legitimacy audit above |
| V14 Configuration | yes | No `.env` loading; no CLI token flag; `Config` masks token on serialization |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Token leaks via thrown error text reaching the model | Information disclosure | `defineTool` catch-all returns static text only; verified leak path exists in the SDK |
| Token leaks via stderr (persisted by Claude Desktop logs) | Information disclosure | Single logger with exact-match + `X-Token` redaction; never log request headers or env |
| Token leaks via `ps` / argv | Information disclosure | Env-only; no `--token` flag; token never a tool argument |
| Token logged by Inspector (stores stdio `env` in keychain or `~/.mcp-inspector/secrets.json`) | Information disclosure | Use a throwaway or no token for Inspector sessions; document in README (Phase 6). Note: this session's Inspector runs used a fake canary only. |
| stdout corruption injects non-protocol text into the wire | Tampering / DoS | `no-console` lint, stderr-only logger, no dotenv, raw-stdout e2e with negative control |
| Untrusted tool arguments from the model | Tampering | zod schemas; no shell, no filesystem, no network in Phase 1 |
| Malicious or typo-squatted dependency | Tampering | Two runtime packages, both confirmed OK by the legitimacy seam; human-verify checkpoint for dev tooling |
| Accidental commit of `node_modules` or a token fixture | Information disclosure | `.gitignore` fix in Wave 0; tests use a fake canary only, never a real token |
| `uncaughtException` text containing the token | Information disclosure | Handlers log through the redactor and exit non-zero |

## Sources

### Primary (HIGH confidence)
- npm registry, queried 2026-12-02 via `npm view`/`npm install`: `@modelcontextprotocol/server@2.4.0` (deps, engines, `exports`), `@modelcontextprotocol/client@2.4.0`, `@modelcontextprotocol/sdk@1.32.2`, `zod@4.6.7`, vitest 5.1.2, eslint 10.16.0, typescript-eslint 8.74.0, typescript dist-tags (`latest` 7.0.2), `@types/node` dist-tags, inspector 2.17.0 engines.
- Shipped type declarations in the installed packages (read this session): `@modelcontextprotocol/server/dist/stdio.d.mts` (`ServeStdioOptions`, `StdioServerHandle`, `serveStdio`), `createMcpHandler-*.d.mts` (`McpServerFactory`, `McpRequestContext.era`), `mcp-*.d.mts` (`ServerOptions.instructions`, `McpServer.registerTool`, `ToolCallback`), `@modelcontextprotocol/client/dist/stdio.d.mts` and `stdio.mjs` (`StdioServerParameters`, default inherited env), `client-*.d.mts` (`Client`, `VersionNegotiationOptions`).
- Executed probes this session (scratch dirs, not committed): server build with TS 6.0.3, SDK `Client` e2e in three negotiation modes, raw stdout/stdin/SIGTERM checks, vitest 5.1.2 e2e with `globalSetup`, ESLint 10 flat config with `strictTypeChecked`/`stylisticTypeChecked`/`no-console`, Inspector 2.17.0 CLI, `@modelcontextprotocol/sdk@1.32.2` fallback, and Claude Code 2.1.326 via `--mcp-config`.
- `@modelcontextprotocol/server` README (installed package): v2 is the stable line, `types: ["node"]` note for TS >= 6.

### Secondary (MEDIUM confidence)
- https://ts.sdk.modelcontextprotocol.io/v2/serving/stdio (fetched through a summarizer): handle, `close()`, stdin-close shutdown, stderr-only logging. [CITED]
- https://ts.sdk.modelcontextprotocol.io/v2/serving/legacy-clients (fetched through a summarizer): `legacy` default `'serve'`, `'reject'` semantics, "2025-era client opens with `initialize`". [CITED]

### Tertiary (LOW confidence)
- Project research files (`.planning/research/PITFALLS.md`, `ARCHITECTURE.md`, `STACK.md`) for Claude Desktop PATH and log behavior; flagged where the claims were not independently checked (A1, A3).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — every version resolved and installed together without conflicts; legitimacy seam run.
- Architecture: HIGH — the exact patterns were compiled, linted and run; two non-obvious typing traps found and solved.
- Pitfalls: HIGH for the ones reproduced (type module, tsconfig/ESLint split, .gitignore, thrown-error leak, unknown-tool rejection, Inspector flags); MEDIUM for Desktop-specific behavior (manual, partly assumed).
- Real-client compatibility: HIGH for Claude Code 2.1.326 (observed connected); UNVERIFIED for Claude Desktop until the manual spike.

**Research date:** 2026-12-02
**Valid until:** 2026-12-16 (the MCP SDK and the lint toolchain are fast-moving; re-run `npm view` for the pinned packages before installing if planning slips)
