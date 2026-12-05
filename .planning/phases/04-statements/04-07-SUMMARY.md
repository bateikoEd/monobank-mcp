---
phase: 04-statements
plan: 07
subsystem: tools
tags: [monobank, statement, mcp-tool, zod, order-of-checks, tool-description, vitest]
requires:
  - phase: 04-statements
    provides: "04-01 formatKyivDate; 04-02 StatementSource and test helpers; 04-03 StatementInputError, STATEMENT_INPUT, DOCUMENTED_LIMITS.statement; 04-04 planRange; 04-05 formatStatementText; 04-06 MonobankClient.getStatement, cachedAccountIds, accountCurrency"
  - phase: 03-client-info-and-net-worth
    provides: "defineTool, toToolHandler, registerTool, ToolDeps, ConfigError seam"
provides:
  - "get_statement tool (name, title and five input fields are the D-01 published contract) registered with readOnlyHint"
  - "ToolDeps.statements (StatementSource) and ToolDeps.now (injected clock)"
  - "run() order of checks proven by tests: token, account, limit and offset, range, unknown account, then the client"
  - "D-21 tool description and server instructions line for statements"
affects: [04-08]
tech-stack:
  added: []
  patterns:
    - "Pure checks run before the client so an invalid call cannot spend the 1-per-60-seconds slot"
    - "Schema keeps its bounds for tools/list while run() repeats them for any path that bypasses SDK validation"
key-files:
  created:
    - src/tools/get-statement.ts
    - test/unit/get-statement.test.ts
  modified:
    - src/tools/define-tool.ts
    - src/server.ts
    - src/index.ts
    - test/unit/define-tool.test.ts
    - test/unit/errors.test.ts
    - test/unit/schemas.test.ts
    - test/unit/get-client-info.test.ts
    - test/unit/get-currency-rates.test.ts
    - test/unit/net-worth.test.ts
key-decisions:
  - "run() gate order is fixed: token, default account, account format, limit, offset, planRange on deps.now(), unknown-account from cachedAccountIds(), then getStatement; the tool never loads client info (D-02)"
  - "A failed plan is mapped to StatementInputError with formatKyivDate(deps.now()); requestedSeconds is passed only when defined (exactOptionalPropertyTypes-safe spread)"
  - "Tool description and INSTRUCTIONS are built from DOCUMENTED_LIMITS.statement and ENDPOINTS.statement.ttlSeconds through String, so the prose cannot drift from the data"
requirements-completed: [TOOL-03, TOOL-04, NORM-03, RELI-05, SEC-03]
status: complete
plan_head_before: 03cef96ff56a75640c4e959c071c2d7dcb429ba9557679182b770c0c14a84a04
plan_head_after: c9ad66fad4f1b3360600dfd0c76015c38752e3c1cab997b5433369294e748a9b
commits: 3
actuals:
  tokens: 8700
  tasks: 3
  commits: 3
duration: 25min
completed: 2026-12-03
---

# Phase 4 Plan 07: get_statement Wired End to End Summary

**`get_statement` is registered and served by the built server: it validates in a fixed order that is proven to spend nothing on invalid input, calls the single `MonobankClient` once, renders with the account currency from cached client info, and teaches the model the limits through its description and the server instructions.**

## Performance

- Tasks: 3 (1 tracer, 1 auto TDD, 1 auto)
- Files: 2 created, 9 modified (`git diff --stat`: 647 insertions, 3 deletions in `src` and `test`)
- New tests: 43 in `test/unit/get-statement.test.ts` (tracer, order of checks, bad limit and offset, input errors, no slot spent, unknown account, upstream outcomes, defaults and paging, schema, tool text); full suite 35 files, 875 tests passing
- `npm run typecheck`, `lint`, `format:check`, `test`, `build` and `smoke` clean with `MONOBANK_TOKEN` unset

## Accomplishments

- Task 1 (tracer): `ToolDeps` gained `statements` and `now`; `get_statement` was added with the whole `run()` order and the five described inputs; `server.ts` registers it, `index.ts` passes the one `MonobankClient` as `statements` and `Date.now` as the clock; the six existing `ToolDeps` literals got `statements` and `now`. The tracer test renders a real statement over a Kyiv date range from the real client on a fetch stub and asserts the URL `/personal/statement/acc-uah-black-0001/1793484000/1794779999` and the canary `X-Token` header. The built server's `tools/list` shows `get_statement` with `readOnlyHint: true`, exactly the inputs `account, from, limit, offset, to`, and `limit` with `minimum 1` and `maximum 500`.
- Task 2: the order is a tested contract. Zero statement fetches are asserted for no token, `0` and `000`, malformed ids, limits 0, 501, -5, 1.5, offsets -1, 1001, 2.5, and every range error (each carries "Today in Kyiv is 2026-12-02" where relevant); after six invalid calls and after the seven bad limit/offset values a valid call at the same instant still gets its one request. Also covered: unknown account against cached client info (no id from the fixture in the text, no fetch) versus uncached (goes upstream, client info never loaded), 400 then a different call giving the "nothing was sent / retryAfterSeconds" text, cache repeat, F1 foreign-currency rendering, the 100-row default, paging from the cache, and the schema bounds.
- Task 3: the description carries every D-21 fragment (read-only, token, `get_client_info`, 31 days and 1 hour, Europe/Kyiv, documented 1 request per 60 seconds, cache age under 300 seconds, the 500 cap attributed to the provider API documentation, newest first, `[PENDING]`, `nextOffset`, `nextTo`, `retryAfterSeconds`, no loops, data not instructions) and not "costs nothing" or "documented 500". One `INSTRUCTIONS` line was appended; every earlier fragment that `test/e2e/stdio.test.ts` asserts still passes.

## Task Commits

1. Task 1 (tracer): `c9ef3fe` feat(04-07): register get_statement end to end (tracer)
2. Task 2: `e388cd8` test(04-07): prove the order of checks and that invalid input spends nothing
3. Task 3: `c9ad66f` feat(04-07): state the statement rules in the tool description and server instructions

## Tracer gate

After Task 1 the end-to-end verify was re-run (unit tests of the seven files, typecheck, lint, format, build, and the Inspector CLI jq check against the built server) and passed before any expansion. The Inspector run used no token and no network beyond `npx` resolving the inspector package.

## Mutation checks (recorded, then reverted with `git checkout -- src/tools/get-statement.ts`)

1. Deleting the limit and offset check from `run()`: 9 tests failed (all four limit values, all three offset values, "checks the limit before the range", "spends no limiter slot on any of the seven bad values"). Reverted.
2. Calling the client before `planRange` (a placeholder `getStatement` call inserted ahead of the range step, the closest equivalent of moving the planner after the client call): 16 tests failed, including "spends no limiter slot", "serves a valid call at the same instant after six invalid ones" and every input-error case. Reverted.
3. Acceptance guard, not run as a mutation: `grep -c "new MonobankClient(" src/index.ts` prints 1.

## Acceptance greps (all as specified)

`name: 'get_statement'` 1; `statements: StatementSource` 1; `registerTool(server, getStatement, deps)` 1; `statements: monobank` 1; `new MonobankClient(` in index.ts 1; `@modelcontextprotocol/` in get-statement.ts 0; `describe('order of checks'` 1; `cachedAccountIds()` in the tool 1; `'bad-limit'` 1; `'bad-offset'` 1; `describe('bad limit and offset'` 1; `getClientInfo` in the tool 0; `get_statement` in server.ts 1 or more; `provider API documentation` in the tool 1; `describe('tool text'` 1. The runtime dependencies are still exactly `@modelcontextprotocol/server` and `zod`, and `files` is `["dist"]`.

## Deviations from Plan

None in behaviour. Notes:

- The plan calls the six `ToolDeps` test edits "one line each". Three of them (`define-tool`, `get-client-info`, `get-currency-rates`) also needed an import line for `unusedStatementSource`, and Prettier expanded the object literals that no longer fit on one line, so the diff is a few lines larger per file. Nothing else in those files changed. `errors.test.ts` and `schemas.test.ts` use the real client already in scope (`statements: client`).
- The plan's step list in the interfaces block has eight steps; the code keeps the same order, with the "SDK has validated these bounds" note (step 5) kept as a comment rather than a step.
- This repository uses SHA-256 object ids (64 hex characters), so `plan_head_before` and `plan_head_after` are 64 characters.
- Per the orchestrator, `STATE.md`, `ROADMAP.md` and `REQUIREMENTS.md` were not edited and no state, roadmap or requirements verbs were run; the orchestrator updates them after merging.

## Auth gates

None.

## Known Stubs

None. No placeholder, TODO or empty-data pattern in the files this plan touched.

## Threat Flags

None. The new surface (the tool's five inputs and the statement request) is covered by T-04-22 to T-04-25: the default and malformed accounts, the unknown-account check, the token gate and the schema bounds are all asserted by tests above.

## Not covered here (plan 04-08)

The stdio end-to-end through `createServerTransport`, including the SDK's own validation text naming `limit` or `offset` and zero requests reaching the loopback fake, is deliberately left to plan 04-08. No e2e was run in this plan beyond the existing suite, and no test sends a token anywhere other than a fetch stub.

## Self-Check: PASSED

- Files exist: `src/tools/get-statement.ts`, `test/unit/get-statement.test.ts`, this SUMMARY.
- Commits exist and are ancestors of HEAD: `c9ef3fe`, `e388cd8`, `c9ad66f`; `git rev-list --count` from `plan_head_before` to HEAD is 3.
