---
phase: 01-walking-skeleton-and-handshake
plan: 03
subsystem: sdk-spike
tags: [mcp, spike, claude-desktop, claude-code, inspector, sdk-2.x]

requires:
  - phase: 01-walking-skeleton-and-handshake
    provides: tracer dist/index.js with get_client_info stub
provides:
  - SPIKE.md with machine-checkable result lines per real client and verdict sdk-2.x
  - PROJECT.md Key Decisions outcomes for SDK, missing-token policy, npm scope
  - Phase 1 SDK blockers cleared from STATE.md
affects: [01-04, 01-05]

plan_head_before: 8269a0611f28a7fe3286167c5a69e0ac434d94e496813825bf81d84e882c4d1a
plan_head_after: cb9badf1b2ed708fe9a56e1361418abce9ade0dd4cd4401e9c01f970e2f02e91

actuals:
  tokens: 6000
  tasks: 3
  commits: 2

key-files:
  created:
    - .planning/phases/01-walking-skeleton-and-handshake/SPIKE.md
  modified:
    - .planning/PROJECT.md
    - .planning/STATE.md

key-decisions:
  - "SDK 2.x confirmed: @modelcontextprotocol/server ^2.4.0 with serveStdio; the 1.x fallback is not needed (SPIKE.md verdict)"
  - "Start-without-token policy confirmed in Claude Desktop: connects without a token and relays the actionable config error"
  - "@bateikoed/monobank-mcp scope set; package stays private until Phase 6"

requirements-completed: [FOUND-01, FOUND-03, SEC-01]

status: complete
---

# Phase 1 Plan 03: Real-client SDK spike Summary

SDK 2.x `serveStdio` is verified against Inspector 2.17.0, Claude Code 2.1.326 and Claude Desktop 7.37095.0 (all PASS), so the verdict is `sdk-2.x` and no source file changed.

## Accomplishments

- Inspector CLI: initialize negotiated protocol 2025-11-25 with instructions; tools/list returns `get_client_info`.
- Claude Code: nested `claude -p` with an ad-hoc `--mcp-config` showed the server connected and the tool listed; `claude mcp get` reported connected (stdio); the human interactive session passed.
- Claude Desktop: connects without a token (no "Server disconnected"), tools/list answered, `get_client_info` returns the actionable ConfigError with no token echoed. Desktop logs contain no JSON parse error and no fake or real token.
- PROJECT.md Key Decisions (SDK, missing-token policy, npm scope) now carry outcomes; the first Active item names the confirmed SDK package. The two Phase 1 SDK blockers are resolved in STATE.md.

## Task Commits

| Task | Name | Commit |
|------|------|--------|
| 1 | Automated real-client checks, SPIKE.md opened | e566992 |
| 2 | Human verification (checkpoint, no commit) | n/a |
| 3 | Human results, verdict, Key Decisions, blockers | cb9badf |

## Deviations from Plan

**1. [Rule 3 - Blocking] `claude mcp add` refused for the executor**
- **Found during:** Task 1 step 3.
- **Issue:** The auto-mode permission classifier refused the persistent `claude mcp add`. I did not work around it.
- **Fix:** The orchestrator ran `claude mcp add --scope user monobank ...` at the user's request; `claude mcp get monobank` reported connected, recorded as `claude-code-health = PASS`.

**2. Client entries were named `monobank`, not `monobank-spike`, and persist** for the plan 01-05 re-check (the plan also keeps the Desktop entry).

**3. Step 9 (Desktop fake-token run) was not performed.** The fake value was never configured in any client, so the fake-token log search is trivially clean and the "not implemented" path is only covered by the e2e suite, not a real client. Recorded in SPIKE.md Observations.

**4. STATE.md acceptance check mismatch.** `grep -c "^- \[Phase 1\]" .planning/STATE.md` prints 3, not 0: the remaining lines are Decisions entries, not blockers. Both Phase 1 blocker bullets were resolved.

**5. Spec era:** Desktop's log does not record a negotiated protocol version, only `Era probe verdict: legacy`; recorded as not visible.

## Known Stubs

None added. `get_client_info` remains the Phase 3 stub from plan 01-02.

## Threat Flags

None. Note for Phase 6 security notes: no evidence either way on whether Desktop logs configured `env` values, since the fake-token step was not run.

## Verification

- `npm test`: 5 passed. `npm run smoke`: index 0.
- `grep -c "| — Pending |" .planning/PROJECT.md` prints 4; `grep -c SPIKE.md .planning/PROJECT.md` prints 2.
- `grep -rl "@modelcontextprotocol/" src` lists only `src/index.ts`, `src/server.ts`, `src/tools/register.ts`; runtime dependencies are 2.
- SPIKE.md has `verdict: sdk-2.x` and no FAIL or PENDING result line.

## Self-Check: PASSED

- Found: SPIKE.md, 01-03-SUMMARY.md. Commits e566992 and cb9badf are ancestors of HEAD.
