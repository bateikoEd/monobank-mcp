# monobank-mcp

## What This Is

An open-source Model Context Protocol (MCP) server, written in TypeScript, that connects Claude (Claude Desktop, Claude Code) to the Monobank Personal API. It runs locally over stdio and lets a user ask Claude about their own Monobank accounts, statements, jars and currency rates. It is read-only.

## Core Value

Claude can securely and reliably read a user's Monobank data through well-designed MCP tools, with the personal token never leaving the user's machine.

## Requirements

### Validated

- ✓ MCP server over stdio on the official SDK v2 (`@modelcontextprotocol/server` ^2.4.0, `serveStdio`) — v0.1.0
- ✓ Tools `get_client_info` (accounts and jars), `get_currency_rates`, `get_net_worth` and `get_statement`, all `readOnlyHint` — v0.1.0
- ✓ Token only from `MONOBANK_TOKEN`, never logged or echoed (canary-tested on every path) — v0.1.0
- ✓ Rate-limit handling (fail-fast limiters, 300 s rates cache, 403 and 429 cooldowns) with actionable errors — v0.1.0
- ✓ Money normalized (integer minor units, vendored ISO 4217 and MCC tables) — v0.1.0
- ✓ Zod input schemas and LLM-friendly descriptions — v0.1.0
- ✓ Open-source packaging: npm via `npx`, GHCR image, README (EN and UK), LICENSE, CI, release-please releases, MCP Registry listing — v0.1.0
- ✓ Tests (unit, stdio e2e fixture matrix) and an Inspector smoke test — v0.1.0 (1185 tests, 27 smoke checks)

### Active

- [ ] Run the deferred real-token spikes L1-L7 (client info and limiter) and S1-S8 (statement cap and paging) in a manual Docker Desktop test
- [ ] Decide how a failed `verify` should not burn a release version (WR-01: token or draft releases)
- [ ] Automate the `server.json` OCI tag sync and the MCP Registry publish (WR-07)
- [ ] Reconcile Nyquist validation for phases 1, 3 and 6

### Out of Scope

- Payments, transfers and the Acquiring/Corporate API — the server stays read-only to keep it safe
- Remote HTTP transport and OAuth — local stdio only for v1
- Persisting transaction data to disk or a database — avoids storing financial data
- Webhook receiver — it needs a public endpoint and doesn't fit local stdio

## Context

- Monobank Personal API: https://api.monobank.ua/docs/ — token auth via the `X-Token` header
- Statement endpoint is limited to 1 request per 60 seconds and 31 days + 1 hour per range
- MCP clients: Claude Desktop and Claude Code (stdio)
- Shipped v0.1.0: `@bateikoed/monobank-mcp@0.1.5` on npm (trusted publishing, provenance), `ghcr.io/bateikoed/monobank-mcp` (amd64 and arm64), and the MCP Registry entry `io.github.bateikoEd/monobank-mcp`. Built in 6 phases and 37 plans; master requires the `ci` check.
- Known debt: live-token behaviour (limiter windows, 500-row cap) not yet observed; release PRs are admin-merged because `GITHUB_TOKEN` PRs do not run `ci`

## Constraints

- **Tech stack**: TypeScript on Node.js with the official MCP SDK and zod — the standard path with the best client compatibility
- **Security**: Token only from the environment, never written to logs or tool output — it grants access to financial data
- **API limits**: Respect Monobank rate limits — the API returns 429 and may block abusive clients
- **Distribution**: Publishable as an npm package with a `bin` entry usable via `npx`

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Personal API only, read-only | Safest scope, with no risk of moving money | ✓ Good: shipped in v0.1.0 |
| TypeScript + official SDK | Best-supported MCP path, npx distribution | ✓ Good: shipped in v0.1.0 |
| stdio transport | Token stays local, works with Claude Desktop and Claude Code | ✓ Good: shipped in v0.1.0 |
| Open-source publish | User goal; shapes packaging, CI and docs | ✓ Good: shipped in v0.1.0 |
| Start without token; token tools return actionable error | Avoids Claude Desktop's opaque "Server disconnected"; rates still work | ✓ Good: implemented in Phase 1; Claude Desktop connects without a token (no Server disconnected) and relays the actionable config error (SPIKE.md) |
| Publish as `@bateikoed/monobank-mcp` (bin `monobank-mcp`) | Unscoped `monobank-mcp` is taken on npm | ✓ Good: published as `@bateikoed/monobank-mcp` with the `monobank-mcp` bin |
| SDK: try v2 (`@modelcontextprotocol/server`), fall back to v1 | Decided by Phase 1 handshake spike with real clients | ✓ Good: v2 confirmed (`@modelcontextprotocol/server` ^2.4.0, `serveStdio`); Claude Code 2.1.326 and Claude Desktop 7.37095.0 both connect and list the tool, Inspector 2.17.0 passes; 1.x fallback not needed. See `phases/01-walking-skeleton-and-handshake/SPIKE.md` |
| Currency exponents come from the vendored ISO 4217 table, not Intl.NumberFormat | Intl disagrees with ISO for 16 currencies (research Pitfall 4); CLAUDE.md's Intl row is superseded | ✓ Set: src/data/currencies.ts holds the ISO exponents and describeCurrency returns them (Phase 2, plan 02-01) |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-05 after v0.1.0 milestone*
