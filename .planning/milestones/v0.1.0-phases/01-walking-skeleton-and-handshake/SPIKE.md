# Phase 1 Spike: SDK handshake against real clients (D-01)

Spike target: the built tracer `dist/index.js` (stub tool `get_client_info` only). No real Monobank token is used anywhere in this spike. The only token value ever configured is the literal fake `spike-fake-token-not-real` (human step in Claude Desktop).

## Environment

- node: v26.13.1 at `/opt/homebrew/bin/node`
- npm: 11.20.0
- macOS: 26.6.2
- SDK under test: `@modelcontextprotocol/server@2.4.0`, `zod@4.6.7` (`npm ls --depth=0`)
- MCP Inspector: 2.17.0 (`npm view @modelcontextprotocol/inspector@^2 version`)
- Claude Code: 2.1.326
- Claude Desktop: 7.37095.0 (`CFBundleShortVersionString`)
- DIST (main checkout, the path the human runs): `/Users/eduardbateiko/Projects/monobank-mcp/dist/index.js`. The automated checks ran against exactly this file (byte-identical to a fresh `npm run build` in the executor worktree, verified with `diff -r dist`).

## Result lines

- result: inspector-cli = PASS | version: @modelcontextprotocol/inspector 2.17.0 | evidence: initialize negotiated protocolVersion 2025-11-25 with `instructions` present; tools/list returns get_client_info (readOnlyHint true); `npm run smoke` prints index 0
- result: claude-code-health = PASS | version: Claude Code 2.1.326 | evidence: `claude mcp get monobank` reports Status: connected (stdio) after `claude mcp add --scope user monobank -- /opt/homebrew/bin/node DIST`, run by the orchestrator at the user's request (the executor's own `claude mcp add` was refused by its permission classifier)
- result: claude-code-session = PASS | version: Claude Code 2.1.326 | evidence: nested `claude -p` with ad-hoc `--mcp-config --strict-mcp-config`; init event lists monobank-spike status connected and tool mcp__monobank-spike__get_client_info; jq acceptance filter printed true
- result: claude-code-manual = PASS | version: Claude Code 2.1.326 | evidence: human reported claude-code: pass for the interactive session (connected, get_client_info listed, MONOBANK_TOKEN-not-set relayed)
- result: claude-desktop = PASS | version: Claude Desktop 7.37095.0 | evidence: after full relaunch mcp-server-monobank.log shows connected, initialize, notifications/initialized and tools/list answered; get_client_info listed with `refresh` boolean; no-token call returned the actionable ConfigError isError result with no token echoed; no Server disconnected
- result: claude-desktop-final = PASS | version: 7.37095.0 | evidence: Desktop relaunched on final build; mcp-server-monobank.log shows handshake and tools/list answered, no-token warning, 0 disconnect or JSON parse errors; direct stdio run of the registered command returned the actionable ConfigError; verified by the orchestrator at the user's request, no new in-chat prompt (in-chat call was confirmed by the user at plan 01-03)

## Results

| Client | Version | How registered | Protocol | Handshake | get_client_info listed | No-token call | Notes |
|---|---|---|---|---|---|---|---|
| MCP Inspector CLI | 2.17.0 | spawns `node DIST` | 2025-11-25 | ok, instructions present | yes (readOnlyHint true) | not called (Inspector exits 5 on any isError result, Pitfall 8) | `npm run smoke` index 0 |
| Claude Code health check | 2.1.326 | `claude mcp add --scope user monobank` (orchestrator) | n/a | connected (stdio) | yes | n/a | executor's own add was refused by its classifier |
| Claude Code `claude -p` session | 2.1.326 | ad-hoc `--mcp-config`, strict | n/a | ok (status connected) | yes (mcp__monobank-spike__get_client_info) | not called (prompt was "reply OK") | no persistent config touched |
| Claude Code interactive session | 2.1.326 | `claude mcp add` (user scope) | not shown by /mcp | ok | yes | actionable MONOBANK_TOKEN message relayed | human: pass |
| Claude Desktop | 7.37095.0 | `claude_desktop_config.json` entry `monobank` | not visible (log: era probe verdict legacy) | ok, no Server disconnected | yes (with `refresh`) | actionable ConfigError isError, no token echoed | readOnlyHint not surfaced by Desktop UI; asserted in e2e |

## Claude Code check

Run from the repository root `/Users/eduardbateiko/Projects/monobank-mcp`. No `-e`, no token.

```
claude mcp add monobank-spike -s local -- /opt/homebrew/bin/node /Users/eduardbateiko/Projects/monobank-mcp/dist/index.js
claude mcp get monobank-spike
claude mcp remove monobank-spike -s local
```

Steps (Task 2 Part A):

1. Run the `claude mcp add` line above, then `claude mcp get monobank-spike` and note its status line (expected: connected). This fills the `claude-code-health` result, which the executor could not run.
2. Start `claude`, run `/mcp`, and confirm `monobank-spike` is connected and lists `get_client_info`.
3. Ask: "Call the get_client_info tool from monobank-spike." Expected: the reply says MONOBANK_TOKEN is not set and explains how to set it.
4. Exit Claude Code and run the `claude mcp remove monobank-spike -s local` line.

## Claude Desktop check

Ready-to-paste entry for `~/Library/Application Support/Claude/claude_desktop_config.json` under `mcpServers` (no `env` block):

```json
"monobank-spike": {
  "command": "/opt/homebrew/bin/node",
  "args": ["/Users/eduardbateiko/Projects/monobank-mcp/dist/index.js"]
}
```

Steps (Task 2 Part B):

5. Add the entry above under `mcpServers` (keep any existing servers).
6. Fully quit Claude Desktop (Claude menu, Quit) and launch it again.
7. In Settings, Developer: confirm `monobank-spike` is running or connected, with no "Server disconnected" error.
8. In a new chat ask: "Call the get_client_info tool from monobank-spike." Expected: Claude says MONOBANK_TOKEN is not set and explains the `env` block in claude_desktop_config.json and `claude mcp add ... -e MONOBANK_TOKEN=...`.
9. Add `"env": {"MONOBANK_TOKEN": "spike-fake-token-not-real"}` to the entry. Use exactly this fake value, never a real token. Fully quit and relaunch, then ask again. Expected: Claude says get_client_info is not implemented yet in this build, and the fake value does not appear in the chat.
10. Remove the `env` block again (keep the `monobank-spike` entry for the plan 01-05 Task 3 re-check) and relaunch.
11. Reply with both results.

## Claude Desktop log findings

Read-only search of `~/Library/Logs/Claude/` (`mcp.log`, `mcp-server-monobank.log`, all other `.log` files):

- Server warning line present: yes, `[monobank-mcp] warn: MONOBANK_TOKEN is not set; token-requiring tools such as get_client_info return a configuration error until it is set.` (once per spawn, on stderr).
- Tool failure log line: `[monobank-mcp] error: tool get_client_info failed: ConfigError` (error name only, as designed).
- JSON parse errors mentioning the server: none (0 matches for "parse").
- Fake value `spike-fake-token-not-real` in any Desktop log: 0 matches in every log file. No server-written line (`[monobank-mcp]` prefix) contains a token.
- Negotiated protocol version: not visible in the log; Desktop's line is `Era probe verdict: legacy (exec lane pinned)`, so the server was served on the legacy (2025-era) path.

## Observations

- Nested `claude -p` produced no stderr output; the server emitted no stdout noise (stream parsed cleanly by the Inspector and Claude Code).
- The entries actually exercised were named `monobank` (Claude Code user scope, Claude Desktop config), not `monobank-spike`, and were registered by the orchestrator. They persist for the plan 01-05 Task 3 re-check.
- Step 9 (fake-token `env` relaunch and the "not implemented" message in Desktop) was not performed, so the fake value was never configured in any client. The not-implemented path is covered by the e2e suite, not by a real client. This is why the fake-token search above is trivially clean.
- Desktop does not surface `readOnlyHint`; only the description text is visible. The annotation is asserted in `test/e2e/stdio.test.ts`.
- The Inspector `initialize` result negotiates protocol 2025-11-25, a 2025-era version, via the default `legacy: 'serve'` path.
- `claude mcp add` (persistent, even local-scope and removed afterwards) was blocked by the executor's permission classifier. The `claude -p` ad-hoc path is not affected. The human performs the add/get/remove cycle.

## Verdict

verdict: sdk-2.x

SDK 2.x confirmed: `@modelcontextprotocol/server` ^2.4.0 with serveStdio and its default legacy-client serving; the 1.x fallback is not needed.

Evidence:

- inspector-cli PASS (Inspector 2.17.0, protocol 2025-11-25, instructions present, tool listed).
- claude-code-health PASS and claude-code-manual PASS (Claude Code 2.1.326, connected, tool listed, actionable no-token message relayed); claude-code-session PASS (nested `claude -p`, connected and tool listed).
- claude-desktop PASS (Claude Desktop 7.37095.0, handshake and tools/list answered, no Server disconnected without a token, ConfigError relayed with no token echoed; no fake or real token in any Desktop log).
- Known gap: the Desktop fake-token step was skipped (see Observations); it does not affect the handshake verdict.
