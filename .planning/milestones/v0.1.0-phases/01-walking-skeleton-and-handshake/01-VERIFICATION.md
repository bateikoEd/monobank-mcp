---
phase: 01-walking-skeleton-and-handshake
verified: 2026-12-02T15:40:00Z
status: passed
score: 5/5 must-haves verified
covered_files:
  [
    .planning/phases/01-walking-skeleton-and-handshake/01-01-PLAN.md,
    .planning/phases/01-walking-skeleton-and-handshake/01-01-SUMMARY.md,
    .planning/phases/01-walking-skeleton-and-handshake/01-02-PLAN.md,
    .planning/phases/01-walking-skeleton-and-handshake/01-02-SUMMARY.md,
    .planning/phases/01-walking-skeleton-and-handshake/01-03-PLAN.md,
    .planning/phases/01-walking-skeleton-and-handshake/01-03-SUMMARY.md,
    .planning/phases/01-walking-skeleton-and-handshake/01-04-PLAN.md,
    .planning/phases/01-walking-skeleton-and-handshake/01-04-SUMMARY.md,
    .planning/phases/01-walking-skeleton-and-handshake/01-05-PLAN.md,
    .planning/phases/01-walking-skeleton-and-handshake/01-05-SUMMARY.md,
    package.json,
    src/config.ts,
    src/errors.ts,
    src/index.ts,
    src/lifecycle.ts,
    src/limits.ts,
    src/logger.ts,
    src/server.ts,
    src/tools/define-tool.ts,
    src/tools/get-client-info.ts,
    src/tools/register.ts,
    test/e2e/stdio.test.ts,
  ]
covered_digest: "v4:sha256:393e0b610610a6fdac2c63d02dbbfce0fb889a72bb51b7c9883860e51788f8c6"
behavior_unverified: 0
overrides_applied: 0
---

# Phase 1: Walking Skeleton and Handshake Verification Report

**Phase Goal:** A user can add the server to Claude Desktop or Claude Code and see it connect, with stdio discipline and token safety proven before any real tool exists
**Verified:** 2026-12-02
**Status:** passed
**Re-verification:** No, initial verification
**Branch / HEAD:** gsd/phase-1-walking-skeleton-and-handshake / 874e614

## Goal Achievement

### Observable Truths (ROADMAP success criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | User can register the server in Claude Desktop and Claude Code; both complete the handshake and list the stub tool; the SDK v2-or-v1 decision is recorded | VERIFIED | SPIKE.md has 6 `result:` lines (inspector-cli, claude-code-health, claude-code-session, claude-code-manual, claude-desktop, claude-desktop-final, all PASS) and `verdict: sdk-2.x`. PROJECT.md Key Decisions row records "v2 confirmed". Independently re-checked: `claude mcp get monobank` reports Connected (stdio, `/opt/homebrew/bin/node .../dist/index.js`); `~/Library/Logs/Claude/mcp-server-monobank.log` shows "Server started and connected successfully", initialize, notifications/initialized and tools/list answered, 0 matches for disconnect, "Unexpected token" or "not valid JSON". e2e tests assert both legacy and modern protocol eras handshake and list `get_client_info`. `npm run smoke` prints index `0`. |
| 2 | Everything on stdout is valid JSON-RPC, diagnostics go to stderr, proven by an automated test that spawns the built server | VERIFIED | `test/e2e/stdio.test.ts` "stdout" block spawns `dist/index.js` raw and `assertStdoutIsJsonRpc` checks every line; negative control (`test/fixtures/not-json.mjs`) proves the checker throws. My own raw session with the canary token produced 3 stdout lines, all JSON-RPC (ids 1, 2, 3); logs only on stderr. No `console.*` call in `src/` (the only grep hit is a comment); ESLint `no-console` (allow `error`) is enforced on `src/**`; the logger writes via `process.stderr.write`. |
| 3 | Server starts without `MONOBANK_TOKEN`, still connects, warns on stderr, and the token-requiring tool returns an actionable configuration error | VERIFIED | Run by me with the token unset: stderr carries `[monobank-mcp] warn: MONOBANK_TOKEN is not set; ...`; initialize succeeds; `tools/call get_client_info` returns `isError: true` with text naming `claude_desktop_config.json`, `"env": {"MONOBANK_TOKEN": ...}` and `claude mcp add monobank -e MONOBANK_TOKEN=...`. e2e "no token" test asserts the same fragments. |
| 4 | With a canary token, the canary never appears in stdout, stderr, logs or any error or tool output | VERIFIED | e2e "canary" test covers instructions, tool list, token-present result, invalid-args result, unknown-tool rejection, client stderr, raw stdout and raw stderr, with a non-empty guard against vacuous pass. My own independent run with `MONOBANK_TOKEN=canary-verify-$$`: 0 occurrences in stdout and stderr. Code path: logger redacts both the configured token and `X-Token` header shapes; `Config` masks the token in `toJSON` and `util.inspect`; tool errors are mapped to static text in `toToolError` (never interpolating `err.message`); fatal handlers log name and message only; `EnvValidationError` carries variable names only (verified: invalid `MONOBANK_API_BASE_URL` prints the variable name, not the value, exit 1). Token read from the environment only, in `src/config.ts` (ESLint restricts `process.env` elsewhere). |
| 5 | `instructions` and tool listing show rate-limit and prerequisite guidance, `readOnlyHint` annotations and zod input schemas with described fields | VERIFIED | Observed live `instructions` text: read-only statement, MONOBANK_TOKEN prerequisite, "1 request per 60 seconds" for client info and statements, retryAfterSeconds guidance. Tool description repeats the prerequisite and limit. `registerTool` hard-wires `annotations: { readOnlyHint: true }`; `refresh` field carries `.describe(...)`. e2e "tools/list" asserts readOnlyHint, object schema and non-empty descriptions on every property; "instructions" test asserts the fragments. |

**Score:** 5/5 truths verified, 0 behavior-unverified.

Behavior-dependent invariants (clean shutdown on stdin end, idempotent shutdown, fatal handlers) have passing tests: e2e "exits 0 within 2 seconds after stdin closes" (my raw run also exited 0) and `test/unit/lifecycle.test.ts`.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `src/index.ts` | bin entry with shebang, `serveStdio`, signal and stdin shutdown | VERIFIED | 54 lines, shebang present in `dist/index.js`, wired to config, logger, lifecycle, server |
| `src/server.ts` | `createServer`, instructions | VERIFIED | Side-effect-free factory, registers `getClientInfo` |
| `src/tools/register.ts` | single registration chokepoint, `readOnlyHint` | VERIFIED | Used by `server.ts` |
| `src/tools/define-tool.ts` | catch-all to static error text | VERIFIED | Unit-tested, mutation-checked per 01-05 SUMMARY |
| `src/tools/get-client-info.ts` | stub tool with zod schema | VERIFIED | Stub by design (phase goal is "before any real tool exists") |
| `src/config.ts`, `logger.ts`, `errors.ts`, `lifecycle.ts`, `limits.ts` | token safety foundation | VERIFIED | All substantive, wired, unit-tested |
| `test/e2e/stdio.test.ts` + helpers | spawn-the-built-server proof | VERIFIED | Runs against `dist/` via vitest globalSetup build |
| `SPIKE.md` | result lines and verdict | VERIFIED | 6 result lines, `verdict: sdk-2.x` |

### Key Link Verification

| From | To | Status | Details |
|------|----|--------|---------|
| `index.ts` | `server.ts` via `serveStdio(() => createServer(deps))` | WIRED | Factory returns a fresh server per connection |
| `server.ts` | `register.ts` / `get-client-info.ts` | WIRED | Tool listed in live `tools/list` |
| `index.ts` | `config.ts` / `logger.ts` / `lifecycle.ts` | WIRED | Token flows config to logger redactor to tool deps |
| `defineTool` handler | `errors.ts` `toToolError` | WIRED | Live ConfigError and NotImplementedError text observed |

### Data-Flow Trace (Level 4)

Not applicable: Phase 1 renders no dynamic upstream data. The token flows config to logger redactor and tool deps, confirmed by the live token-present run (not-implemented path reached, canary absent).

### Behavioral Spot-Checks and Gate Commands

| Check | Command | Result | Status |
|-------|---------|--------|--------|
| Typecheck | `npm run typecheck` | clean | PASS |
| Lint | `npm run lint` | clean | PASS |
| Format | `npm run format:check` | "All matched files use Prettier code style" | PASS |
| Tests | `npm test` | 6 files, 50 tests passed | PASS |
| Build | `npm run build` | clean, `dist/` produced | PASS |
| Smoke | `npm run smoke` (Inspector `^2` CLI, tools/list, jq) | prints `0`, exit 0 | PASS |
| SDK seam | `grep -rn "@modelcontextprotocol" src` | only `src/index.ts`, `src/server.ts`, `src/tools/register.ts` | PASS |
| Runtime deps | `package.json` dependencies | exactly `@modelcontextprotocol/server`, `zod` | PASS |
| No `console.log` | grep `src` | none (one comment mention) | PASS |
| Canary, live | spawn `dist/index.js` with canary token | 0 hits in stdout and stderr | PASS |
| Invalid env | `MONOBANK_API_BASE_URL=bad` | names variable only, exit 1 | PASS |

### Probe Execution

No phase-declared `probe-*.sh` scripts. SKIPPED.

### Requirements Coverage

| Requirement | Description | Status | Evidence |
|-------------|-------------|--------|----------|
| FOUND-01 | stdio handshake with Claude Desktop and Claude Code (v2 first, spike) | SATISFIED | SPIKE.md results and verdict, live `claude mcp get`, Desktop log, e2e in both eras |
| FOUND-02 | Only JSON-RPC on stdout, logs on stderr | SATISFIED | Raw-spawn e2e with negative control, `no-console` lint, my raw run |
| FOUND-03 | Starts without token, warns, actionable config error | SATISFIED | Live run and e2e |
| FOUND-04 | `instructions` and descriptions state limits and prerequisites | SATISFIED | Live `instructions`, e2e fragment assertions |
| FOUND-05 | `readOnlyHint` and described zod schemas on every tool | SATISFIED | `register.ts` hard-wiring, e2e tools/list test |
| SEC-01 | Token from env only, redacted everywhere, canary test | SATISFIED | `config.ts`, `logger.ts`, canary e2e, live canary run |
| TEST-02 | E2E test spawns built server and checks stdout is clean JSON-RPC | SATISFIED | `test/e2e/stdio.test.ts` |

No orphaned requirements: REQUIREMENTS.md maps exactly these seven to Phase 1.

### Anti-Patterns Found

None. No TBD, FIXME, XXX, TODO, HACK or placeholder markers in `src`, `test`, `package.json` or `eslint.config.js`. The `get_client_info` stub ("Not implemented yet in this build") is intentional and documented in the tool description; it is the walking-skeleton tracer, not a hidden stub. `.gitignore` covers `dist/`, `node_modules/` and `.env`.

### Human Verification Required

None blocking.

### Notes and Accepted Residual Risk (advisory, not gaps)

1. **Claude Desktop final re-check is log-based.** The `claude-desktop-final` result rests on Desktop logs plus a direct run of the registered command, not a fresh in-chat call. I independently re-read `mcp-server-monobank.log` (connected, initialize, tools/list answered, no disconnect or parse errors) and confirmed `claude mcp get monobank` is Connected. The in-chat call itself was confirmed by the user in plan 01-03 (the `claude-desktop` result line). I do not consider this a gap: the server code is unchanged in kind since 01-03 other than the token-safety hardening, which the e2e suite and the log evidence cover.
2. **Desktop fake-token step skipped** (SPIKE.md Observations). The token-present path is covered by the e2e canary test, not by a real Desktop session. It does not affect the handshake verdict.
3. **`readOnlyHint` is not surfaced by the Desktop UI**; it is asserted via protocol-level e2e tests, which is the correct level.
4. Negotiated protocol with real clients is the 2025-era version via the SDK's default `legacy: 'serve'` path; the `modern` era is exercised only by the in-repo client. This matches what SPIKE.md documents.

### Gaps Summary

No gaps. All five roadmap success criteria and all seven requirements are backed by code, tests and independent runs. The phase goal is achieved.

---

_Verified: 2026-12-02_
_Verifier: Claude (gsd-verifier)_
