# Phase 1: Walking Skeleton and Handshake - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-02
**Phase:** 1-Walking Skeleton and Handshake
**Areas discussed:** SDK choice and seam, Stub tool, Missing-token policy and errors, stdout discipline and logging, Token safety, Server instructions, Project skeleton, stdout e2e test

Run with `--auto`: all gray areas were selected and the recommended option was chosen for each question without prompting the user.

---

## SDK choice and seam

| Option | Description | Selected |
|--------|-------------|----------|
| v2 first, v1 fallback after spike | `@modelcontextprotocol/server` ^2.4 with `serveStdio`; fall back if real-client handshake fails | ✓ |
| v1 now | `@modelcontextprotocol/sdk` ^1.32, maintenance-only | |

**User's choice:** [auto] recommended default (v2 first)
**Notes:** SDK imports confined to three seam files so a swap touches one area.

## Stub tool

| Option | Description | Selected |
|--------|-------------|----------|
| Token-gated `get_client_info` stub | Real Phase 3 name, config error without token | ✓ |
| Generic `ping` tool | Throwaway, would be renamed or removed later | |

**User's choice:** [auto] recommended default
**Notes:** Exercises the token-gated error path required by success criterion 3.

## Missing-token policy and errors

| Option | Description | Selected |
|--------|-------------|----------|
| Start anyway, warn on stderr | Token-gated tools return actionable `isError` config error | ✓ |
| Exit 1 at startup | Simpler, but Claude Desktop shows "Server disconnected" | |

**User's choice:** [auto] recommended default

## stdout discipline and logging

| Option | Description | Selected |
|--------|-------------|----------|
| ESLint `no-console` + stderr logger | Plus e2e stdout test | ✓ |
| Convention only | No enforcement | |

**User's choice:** [auto] recommended default

## Token safety

| Option | Description | Selected |
|--------|-------------|----------|
| Env only, injected, redacted, canary test | Single read point in `config.ts` | ✓ |
| Allow CLI flag too | Leaks into process lists and logs | |

**User's choice:** [auto] recommended default

## Server instructions

| Option | Description | Selected |
|--------|-------------|----------|
| Short static string with limits and prerequisites | Limits as data constants | ✓ |
| Rely on per-tool descriptions only | Model misses global guidance | |

**User's choice:** [auto] recommended default

## Project skeleton

| Option | Description | Selected |
|--------|-------------|----------|
| Follow CLAUDE.md stack (Node >=22, TS 6.0, tsc, vitest 5, ESLint 10) | Scripts only; CI in Phase 5 | ✓ |
| Alternative toolchain (Biome, tsdown) | Not chosen | |

**User's choice:** [auto] recommended default

## stdout e2e test

| Option | Description | Selected |
|--------|-------------|----------|
| Spawn built `dist/index.js` via `StdioClientTransport` + raw stdout check | Tests what ships | ✓ |
| `InMemoryTransport` | Covers only 2025-era protocol, no stdout check | |

**User's choice:** [auto] recommended default

---

## Claude's Discretion

- File layout beyond seam files, wording of messages and `instructions`, logger shape, format of the spike record.

## Deferred Ideas

- `server.json` / Registry, CI workflows, real tools (Phases 2 to 4), `MONOBANK_API_BASE_URL` wiring.
