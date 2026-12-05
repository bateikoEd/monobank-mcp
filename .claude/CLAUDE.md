<!-- GSD:project-start source:PROJECT.md -->

## Project

**monobank-mcp**

An open-source Model Context Protocol (MCP) server, written in TypeScript, that connects Claude (Claude Desktop, Claude Code) to the Monobank Personal API. It runs locally over stdio and lets a user ask Claude about their own Monobank accounts, statements, jars and currency rates. It is read-only.

**Core Value:** Claude can securely and reliably read a user's Monobank data through well-designed MCP tools, with the personal token never leaving the user's machine.

### Constraints

- **Tech stack**: TypeScript on Node.js with the official MCP SDK and zod — the standard path with the best client compatibility
- **Security**: Token only from the environment, never written to logs or tool output — it grants access to financial data
- **API limits**: Respect Monobank rate limits — the API returns 429 and may block abusive clients
- **Distribution**: Publishable as an npm package with a `bin` entry usable via `npx`

<!-- GSD:project-end -->

<!-- GSD:stack-start source:research/STACK.md -->

## Technology Stack

## Headline Decisions (read these first)

## Recommended Stack

### Core Technologies

| Technology | Version | Purpose | Why Recommended | Confidence |
|------------|---------|---------|-----------------|------------|
| Node.js | `>=22` in `engines` (develop and CI on 24 LTS; local is 26.13.1) | Runtime | SDK v2 needs `>=20`, but Node 20 is EOL, and vitest 5, eslint 10, msw 3 and changesets need 22.12+. Declaring `>=22` means everything you test is what you ship. `npx` only warns (EBADENGINE) on older Node unless engine-strict is set. Decision point: use `>=20` if you want max reach on Claude Desktop users' machines, but you can't run vitest on 20, so you'd need a separate built-artifact smoke job on 20. | MEDIUM |
| TypeScript | `~6.0.3` | Language | Latest 6.x. TS >=6 no longer auto-includes `@types/*`, so set `"types": ["node"]` (the SDK README says this too, since its `.d.mts` references `Buffer`). Do not use 7.x yet (see Headline 2). | HIGH |
| `@modelcontextprotocol/server` | `^2.4.0` | MCP server, `McpServer`, `serveStdio` | Official v2 SDK, stable since 2026-07-27, implements spec 2026-07-28. Ships ESM + CJS, requires Node >=20. Pulls in `@modelcontextprotocol/core` and `zod ^4.2.0` itself. | MEDIUM-HIGH |
| `zod` | `^4.6.7` | Tool input schemas (and optional `outputSchema`) | v2 SDK dropped zod 3 and requires `^4.2.0`. Import as `import * as z from 'zod/v4'` to match the SDK's own docs. Install it explicitly so you control the version. | HIGH |
| Built-in `fetch` (undici inside Node) | Node built-in | HTTP client for `api.monobank.ua` | Three GET endpoints with a header token. `fetch` + `AbortSignal.timeout()` + a typed wrapper is enough. No axios, got or undici dependency. Inject `fetch` into the client class for tests (see Testing). | HIGH |

### Supporting Libraries

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| (none at runtime) | | | Everything else is in `src/`: TTL cache (a `Map` with expiry), statement limiter (one request per 60 s, queue or fail fast with "retry in N s"), stderr logger with token redaction, money formatter. Add `lru-cache` (11.5.4) only if cache growth becomes a real concern. For v1 a `Map` keyed by `account+from+to` is enough. |
| `Intl.NumberFormat` / `Intl.DisplayNames` (built-in) | Node built-in (full ICU is the default since Node 13) | Currency minor-unit exponent and currency display names | `new Intl.NumberFormat('en', {style:'currency', currency}).resolvedOptions().maximumFractionDigits` gives the ISO 4217 exponent. `new Intl.DisplayNames(['en'], {type:'currency'}).of('USD')` gives names. This avoids hardcoding "divide by 100". Both need the alpha code. |
| Vendored ISO 4217 numeric-to-alpha table | in-repo `src/data/currencies.ts` (~180 rows) | Map Monobank's numeric `currencyCode` (980, 840, 978...) to alpha | Do not depend on `currency-codes` (2.2.0, last touched 2024-10; the data is static but the package is lightly maintained). Generate the table once and commit it with a test that `Intl.DisplayNames` resolves every alpha code. **Needs phase-level research:** source and licence of the table. |
| Vendored MCC table | in-repo `src/data/mcc.ts` | Merchant category code to description | `merchant-category-codes` is stale (1.0.2, 2022). Vendor a table from a permissively licensed source and cite it. **Needs phase-level research:** data source and licence, plus Ukrainian vs English descriptions. |
| `@modelcontextprotocol/inspector` | `2.17.0` (as `npx` / devDependency) | Manual and CLI smoke testing | Needs Node `^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1`. The smoke script pins it exactly (`@modelcontextprotocol/inspector@2.17.0`, one constant in `scripts/smoke.mjs`). v1 is on the `v1-latest` tag. |
| `@modelcontextprotocol/client` | `^2.4.0` (devDependency) | In-process and stdio e2e tests (`Client`, `StdioClientTransport`, `InMemoryTransport`) | Use it in tests to drive your own server over a spawned stdio child process. |

### Development Tools

| Tool | Version | Purpose | Notes |
|------|---------|---------|-------|
| vitest | `^5.1.2` | Unit and integration tests | Needs Node `^22.12 \|\| ^24 \|\| >=26`. Add `@vitest/coverage-v8@^5.1.2` (its peer is the exact vitest version, so keep them in lockstep). |
| ESLint | `^10.16.0` | Linting | Flat config only. Needs Node `^20.19 \|\| ^22.13 \|\| >=24`. |
| typescript-eslint | `^8.74.0` | Type-aware lint rules | Use `strictTypeChecked` + `stylisticTypeChecked`. Type-aware `no-floating-promises` and `no-misused-promises` matter in a server where one swallowed rejection is a silent failure. Peer: `typescript >=4.8.4 <6.1.0` (this is why TS 6.0.x). |
| `@eslint/js` | `^10.0.1` | ESLint recommended base | |
| `globals` | `^17.15.0` | Node globals for the flat config | |
| Prettier | `^3.10.1` + `eslint-config-prettier@^10.1.9` | Formatting | The format and lint split is standard. Biome 2.6 is the single-tool alternative (see Alternatives). |
| `@types/node` | `^22` (22.20.7 is current on the `22` line; `latest` is 26.x) | Node typings | Match the minimum supported Node major, not the newest, so you can't accidentally use APIs absent from Node 22. |
| `publint` | `^0.3.25` | Validate `package.json` exports, bin, files before publish | Run in CI (`npx publint`). |
| `@arethetypeswrong/cli` | `^0.18.5` | Type-resolution check | **Skip for v1**: it is only useful for packages that ship types to library consumers. This package is a CLI. |
| `knip` | `^6.50.0` | Dead code and unused dependency detection | Optional. A cheap CI guard for the "two runtime deps only" rule. |
| release-please | `googleapis/release-please-action@v5` | Release PRs, changelog, semver tags | See Release section. Needs conventional commits. |
| `mcp-publisher` | latest binary | Publish to the official MCP Registry | See Distribution section. |

## Project Skeleton (prescriptive)

- `src/index.ts` starts with `#!/usr/bin/env node`. `tsc` preserves the shebang, and npm marks `bin` files executable on install.
- `tsconfig`: `"module": "nodenext"`, `"moduleResolution": "nodenext"`, `"target": "es2023"`, `"strict": true`, `"noUncheckedIndexedAccess": true`, `"verbatimModuleSyntax": true`, `"types": ["node"]`, `"outDir": "dist"`, `"rootDir": "src"`, `"sourceMap": true`. Relative imports in source need explicit `.js` extensions under nodenext.
- `mcpName` must equal `name` in `server.json`. With GitHub auth it must start with `io.github.<username>/`. Verify the exact username casing the registry expects (**LOW confidence** on case sensitivity).
- v2 replaces the old `new StdioServerTransport()` + `server.connect()` wiring with `serveStdio(factory)`. The factory must return a fresh `McpServer` and take no arguments. **Register tools inside the factory** so each connection gets its own instance.
- `serveStdio` default `legacy: 'serve'` serves older (2025-era) clients, such as current Claude Desktop and Claude Code builds, from the same factory. Do not set `legacy: 'reject'`. This is the main compatibility risk of choosing v2. See Decision 1 and verify with real Claude Desktop and Claude Code in the smoke phase.
- **Errors:** return `{ content: [{type:'text', text}], isError: true }` (or throw `Error`, which the SDK converts) for anything the model can act on: 429, "wait 43s", bad date range, unknown account id. Put the fix in the message. `ProtocolError` is for resources and prompts only. The SDK skips `outputSchema` validation on `isError` results. Invalid arguments are rejected by the SDK before the handler runs and also come back as `isError: true`.
- **stdout is the protocol channel.** Never `console.log`. All logging goes through `console.error` or a small stderr logger. Lint with `no-console` set to error, allowing `console.error`, in `src/`.
- Tool `annotations` never change SDK behaviour. They are hints for clients. Still set `readOnlyHint: true` on every tool so clients can auto-approve them.

## Testing

| Layer | Tool | Approach |
|-------|------|----------|
| Unit | vitest | Pure functions (money, currency, MCC, date range validation, limiter, cache) with fake timers (`vi.useFakeTimers`) for the 60 s limiter and TTL. |
| API client | vitest | `MonobankClient` takes `fetch` as a constructor option, and tests pass a stub returning `new Response(json, {status})`. No msw needed (msw 3.0.8 works, needs Node >=22.12, but it is an extra dependency for 3 endpoints). Assert the `X-Token` header, 429 handling and timeout. |
| Server integration | vitest + `@modelcontextprotocol/client` | Spawn the built `dist/index.js` via `StdioClientTransport`, point it at a local fake Monobank server through a test-only env var (for example `MONOBANK_API_BASE_URL`), then call each tool. `InMemoryTransport.createLinkedPair()` is available but, per the SDK docs, covers only 2025-era protocol instances. Prefer the stdio spawn since that is what ships. |
| Smoke | `@modelcontextprotocol/inspector` CLI | `npx @modelcontextprotocol/inspector@^2 --cli node dist/index.js --method tools/list --format json \| jq -e '.result.tools \| map(.name) \| index("get_client_info")'`. Also `--method initialize` for a handshake-only check. Exit codes: 0 ok, 1 usage, 4 server unreachable, 5 tool error. This runs in CI with no real token and no Monobank network access (it still needs npm registry access to fetch the Inspector). Use `--config` with an `env` block if a server needs env vars (the CLI has no env flag). |
| Manual | Inspector web UI | `npx @modelcontextprotocol/inspector node dist/index.js` for exploratory checks. Note the Inspector stores stdio `env:` values (such as your token) in the OS keychain or an unencrypted `~/.mcp-inspector/secrets.json` on keychain-less machines. Document: use a throwaway or read-only token for Inspector sessions, or keep secrets in memory only. |

## CI and Release

| Concern | Choice | Notes |
|---------|--------|-------|
| CI | GitHub Actions: `actions/checkout@v7`, `actions/setup-node@v7` | Matrix Node 22 and 24. Steps: `npm ci`, typecheck, lint, format:check, test, build, publint, smoke. |
| Dependency updates | Dependabot (npm and github-actions ecosystems) | Group dev dependencies. Keep `@modelcontextprotocol/*` and `zod` ungrouped so protocol bumps get a dedicated review. |
| Versioning and changelog | release-please (`googleapis/release-please-action@v5`, node release type) | Fits because the repo already uses conventional commit prefixes (`chore:`, `docs:`). It opens a release PR with the changelog, and merging it tags and creates the GitHub Release. Alternative: `@changesets/cli@3.1.0` if you prefer per-PR intent files. |
| npm publish | **Trusted publishing (OIDC)**, not a long-lived `NPM_TOKEN` | Job needs `permissions: id-token: write`. Needs npm CLI >=11.5.1 (Node 24 ships a new enough npm; Node 22's bundled npm is older, so publish from the Node 24 job). Remove `NODE_AUTH_TOKEN` and `NPM_TOKEN` (an `actions/setup-node` `registry-url` auto-sets `NODE_AUTH_TOKEN` and can break OIDC). Trusted publisher is configured per package on npmjs.com against one workflow filename, so **keep the publish job in the same workflow file as release-please**. Provenance is generated automatically under trusted publishing. `--provenance` and `publishConfig.provenance` are harmless. A package must exist before a trusted publisher can be attached, so the first `0.1.0` is a manual `npm publish --access public` (or a placeholder publish), then switch to OIDC. |
| MCP Registry | `mcp-publisher` + `server.json` | Registry is in **preview** (breaking changes or resets possible). Publish to npm first, then `mcp-publisher publish`. `server.json` `description` max 100 chars; `name` must equal `mcpName`; declare `MONOBANK_TOKEN` under `environmentVariables` with `isSecret: true`. Automate later via the registry's GitHub Actions guide. Treat as optional polish after the first npm release. |
| Docs for users | README with Claude Desktop JSON (`"command": "npx", "args": ["-y", "@bateikoed/monobank-mcp"], "env": {"MONOBANK_TOKEN": "..."}`) and `claude mcp add` for Claude Code | |

## Installation

# Runtime (the only two)

# Dev

# Smoke / manual (not installed, run via npx)

## Alternatives Considered

| Category | Recommended | Alternative | Why Not (or when to switch) |
|----------|-------------|-------------|------------------------------|
| MCP SDK | v2 `@modelcontextprotocol/server` ^2.4 | v1 `@modelcontextprotocol/sdk` 1.32.2 | v1 is maintenance-only (>= 6 months after 2026-07-27) and most blog posts and tutorials still show it, which makes it feel "standard". Fall back to v1 if real Claude Desktop or Claude Code testing shows a handshake problem with v2 `serveStdio`. v1 has a peer `zod ^3.25 \|\| ^4.0`, and its API differs (`StdioServerTransport` + `server.connect`). Keep tool logic transport-agnostic so the swap touches one file. |
| Compiler | TypeScript 6.0.3 | TypeScript 7.0.2 (native) | Blocked by typescript-eslint (peer `<6.1.0`, no stable TS API until 7.1). Switch when typescript-eslint supports 7, or switch lint to Biome and take TS 7 now. |
| Build | `tsc` | tsdown 0.23.8 | tsdown is the maintained successor to tsup (rolldown-based, ESM default, needs Node 22.18+) and is what the Inspector itself migrated to. It buys a single bundled file and fast builds, neither of which this small bin-only package needs. Choose it only if you want to bundle dependencies into one file. |
| Build | `tsc` | tsup 9.0.0 | The tsup README says it is **no longer actively maintained** and points to tsdown. Do not start new projects on it. |
| Lint and format | ESLint 10 + typescript-eslint + Prettier | Biome 2.6.9 | Biome is one dev dependency and very fast, and it works with TS 7. But its type-aware `noFloatingPromises` is nursery-status and catches roughly 75% of what typescript-eslint does (per Biome's own testing). Reasonable choice if you prefer minimal tooling. Not wrong, just a tradeoff. |
| Tests | vitest 5 | `node:test` | Built in and zero dependency, but weaker fake-timer and mocking ergonomics, and no coverage thresholds as nice. vitest is the de facto standard. |
| HTTP mocking | injected `fetch` stub | msw 3.0.8, nock, undici MockAgent | Extra dependency and setup for 3 endpoints. Use msw only if you later add many endpoints or want to share handlers with the fake server. |
| Release | release-please | changesets 3.1.0, semantic-release | changesets suits monorepos and per-PR intent files. semantic-release is heavier. release-please is the least ceremony given conventional commits. |
| Publish auth | npm trusted publishing (OIDC) | `NPM_TOKEN` secret | Long-lived token is a supply-chain risk, and this is a package that handles financial tokens. |

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| `console.log` anywhere in `src/` | stdout is the JSON-RPC stream, and a stray line corrupts the protocol. | `console.error` or a stderr logger. Add a lint rule. |
| zod 3 | v2 SDK requires `^4.2.0`. A zod 3 range can install cleanly and then fail at the first `tools/list` (per the SDK migration guide). | zod `^4.6.7` |
| SDK v1 `.tool()` / `.prompt()` / `.resource()` variadic API and raw-shape schemas | Removed or deprecated in v2. | `registerTool(name, config, handler)` with `z.object(...)` |
| `StdioServerTransport` + `server.connect()` as the entry (v2) | Replaced by `serveStdio(factory)`, which also handles legacy clients and shutdown. | `serveStdio` from `@modelcontextprotocol/server/stdio` |
| `SSEServerTransport` / HTTP transports | Out of scope (stdio only), and the SSE server transport is removed from v2. | stdio |
| axios, node-fetch, got, undici as direct deps | Node's built-in `fetch` covers it. Each adds supply-chain surface. | built-in `fetch` + `AbortSignal.timeout` |
| Floating-point money math (`amount / 100` then `toFixed`) | Minor units are integers. Divide-then-format invites rounding bugs and wrong exponents for non-2-decimal currencies. | Integer arithmetic on minor units (`Math.trunc`, `%`), exponent from `Intl.NumberFormat` resolved options, return as decimal **strings** in tool output. |
| `currency-codes` or `merchant-category-codes` packages | Stale (2024-10 and 2022). | Vendored, tested tables. |
| `pino`/`winston` | Overkill, and defaults write to stdout. | Tiny stderr logger with token redaction. |
| Persisting statements to disk or a DB | Out of scope by design. In-memory TTL cache only. | `Map` with expiry. |
| tsup, ts-node | tsup is unmaintained, and ts-node is superseded. | `tsc`, or Node's native type stripping (22.18+) for dev scripts. |
| `@modelcontextprotocol/inspector` v1 (`v1-latest`) | Security-fix-only branch. | `@modelcontextprotocol/inspector@^2` |
| Long-lived `NPM_TOKEN` in CI | See above. | Trusted publishing |

## Version Compatibility

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| `@modelcontextprotocol/server@2.4.0` | zod `^4.2.0`, Node `>=20` | ESM + CJS dual build. Stdio from `/stdio` subpath. |
| `typescript-eslint@8.74.0` | `typescript >=4.8.4 <6.1.0`, `eslint ^8.57 \|\| ^9 \|\| ^10` | The reason to stay on TS 6.0.x. |
| `vitest@5.1.2` | Node `^22.12 \|\| ^24 \|\| >=26`; `@vitest/coverage-v8` must be the same version | |
| `eslint@10.16.0` | Node `^20.19 \|\| ^22.13 \|\| >=24` | |
| `@modelcontextprotocol/inspector@2.17.0` | Node `^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1` | The strictest Node floor in the toolchain. CI Node 22/24 images are above it. Local devs on older 22.x may see an engines warning. |
| npm trusted publishing | npm CLI `>=11.5.1`, GitHub-hosted runners | Publish from the Node 24 job. |
| `@types/node` | Match minimum Node (22) | `latest` is 26.x, which would allow Node 26-only APIs. |

## Stack Patterns by Variant

## Sources

- npm registry, read directly on 2026-12-02 (HIGH): `@modelcontextprotocol/sdk` 1.32.2 (peer zod `^3.25 || ^4.0`, Node >=18); `@modelcontextprotocol/server` 2.4.0 (zod `^4.2.0`, Node >=20, ESM + CJS, `./stdio` export); `zod` 4.6.7; `typescript` 6.0.3 / 7.0.2; `vitest` 5.1.2; `eslint` 10.16.0; `typescript-eslint` 8.74.0 (peer `typescript <6.1.0`); `prettier` 3.10.1; `@biomejs/biome` 2.6.9; `tsdown` 0.23.8; `tsup` 9.0.0; `@modelcontextprotocol/inspector` 2.17.0 (engines, bin names, dist-tags); `@changesets/cli` 3.1.0; `publint` 0.3.25; `msw` 3.0.8; `@types/node` dist-tags.
- GitHub releases via `gh api` (HIGH): `actions/checkout` v7.0.1, `actions/setup-node` v7.2.0, `googleapis/release-please-action` v5.0.0.
- https://www.npmjs.com/package/@modelcontextprotocol/server README (HIGH): v2 is the stable line, implements spec 2026-07-28, `types: ["node"]` note for TS >=6.
- https://github.com/modelcontextprotocol/typescript-sdk (HIGH): `main` is v2, v1.x branch gets fixes for at least 6 months after 2026-07-27, v2 package split, example uses `zod/v4`.
- https://ts.sdk.modelcontextprotocol.io/v2/servers/tools , /v2/servers/errors , /v2/serving/stdio , /v2/serving/legacy-clients , /v2/testing (MEDIUM-HIGH, official docs fetched through a summarizer): `registerTool`, annotations, `isError` behaviour, `serveStdio` + `handle.close()`, `legacy: 'serve'` default, InMemoryTransport limitation.
- https://ts.sdk.modelcontextprotocol.io/v2/migration/upgrade-to-v2 (MEDIUM): breaking changes list. The page still labels v2 as `2.0.0-beta.1`, so it is stale on status. Package README and GitHub confirm stable. Only the first ~100k chars were read.
- https://raw.githubusercontent.com/modelcontextprotocol/inspector/main/docs/cli-smoke-testing.md and the Inspector npm README (HIGH): CLI syntax, exit codes, Node floor, secrets-storage warning.
- https://modelcontextprotocol.io/registry/quickstart (HIGH): `mcpName`, `server.json`, `mcp-publisher`, preview status, 100-char description limit.
- https://docs.npmjs.com/trusted-publishers and https://github.blog/changelog/2025-07-31-npm-trusted-publishing-with-oidc-is-generally-available/ (MEDIUM; the npm docs page returned only a snippet via search, and the remaining details come from third-party write-ups): OIDC setup, `id-token: write`, npm >=11.5.1, `NODE_AUTH_TOKEN` pitfall, provenance behaviour (sources disagree on whether `--provenance` is still needed).
- https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/ and related search results (MEDIUM): TS 7.0 released 2026-07-08, stable programmatic API expected in 7.1, typescript-eslint not yet compatible.
- https://biomejs.dev/blog/biome-v2/ (MEDIUM): type-aware `noFloatingPromises` coverage claim.
- https://tsdown.dev/guide/migrate-from-tsup and the tsup README (HIGH): tsup is not actively maintained.
- npm search (HIGH): existing packages `monobank-mcp` (2.1.0), `monobank-mcp-server` (1.4.0), `@alerix/monobank-mcp` (1.2.1).

## Open Items for Phase-Level Research

- Confirm SDK v2 `serveStdio` handshake against the **current** Claude Desktop and Claude Code builds (cheap to test, high consequence). Do it in the first phase, before building many tools.
- Source and licence for the ISO 4217 numeric table and the MCC table (and whether to include Ukrainian descriptions).
- Exact Monobank rate-limit semantics for `/personal/client-info` (documented as 1 per 60 s) and `/bank/currency` (1 per 300 s). The docs page fetched here truncated before the limits section, so these were not re-verified. Do this in the API client phase.
- Trusted-publisher bootstrap order for a brand-new scoped package, and whether the registry accepts a mixed-case GitHub username in `mcpName`.
- Whether to adopt TS 7 and Biome later (check typescript-eslint TS 7 support).

<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->

## Conventions

Conventions not yet established. Will populate as patterns emerge during development.
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->

## Architecture

Architecture not yet mapped. Follow existing patterns found in the codebase.
<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->

## Project Skills

No project skills found. Add skills to any of: `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, `.github/skills/`, or `.codex/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->

## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd-fast` for a trivial task inline, with no subagents and no PLAN.md
- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->

<!-- GSD:profile-start -->

## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->

## Push Notifications

Send a push notification with the `PushNotification` tool (load it with ToolSearch `select:PushNotification` if it is deferred) so the user does not have to watch the terminal:

- **When work is done:** at the end of a task, a GSD phase or a long-running chain (for example discuss, plan, execute, verify), with one short line saying what finished and the outcome (passed, failed, or what is blocked).
- **When you have a question or need input:** just before asking the user anything or stopping at a checkpoint (a `human-verify` or `human-action` gate, a decision, or a permission or access blocker), with one short line saying what is needed.

Rules:

- Keep it to one line, about 100 characters, with the project phase or task name first. Example: `Phase 2 verified, 209 tests pass. Ready for phase 3.`
- Never put secrets in it: no `MONOBANK_TOKEN`, no account or balance data, no file contents.
- One notification per stopping point. Do not send them for every subagent, wave or intermediate step, and do not repeat one for the same question.
- If the tool is unavailable or the call fails, continue normally and do not retry in a loop.
