---
phase: 01-walking-skeleton-and-handshake
plan: 04
subsystem: token-safety
tags: [redaction, config, lifecycle, tdd, stderr, shutdown]

requires:
  - phase: 01-walking-skeleton-and-handshake
    provides: tracer logger, config and index from plan 01-02; SDK 2.x verdict from plan 01-03
provides:
  - X-Token header redaction in createRedactor (works with an unknown token)
  - loadConfig token normalization, frozen Config with masked JSON/inspect output, EnvValidationError on invalid env
  - src/lifecycle.ts (installFatalHandlers, createShutdown), SDK-free and fully injectable
  - index.ts wired to fatal handlers, one idempotent shutdown on SIGINT, SIGTERM and stdin end
affects: [01-05]

plan_head_before: ce2757dfc40391006fac816629723371cab27e46da1f31673d00d873d4f4d6c9
plan_head_after: 8bec7a7642433c8e6f0edccb40945274a3e6d42ff418f9481b559b74251e1d80

actuals:
  tokens: 4300
  tasks: 3
  commits: 6

key-files:
  created:
    - src/lifecycle.ts
    - test/unit/logger.test.ts
    - test/unit/config.test.ts
    - test/unit/lifecycle.test.ts
  modified:
    - src/logger.ts
    - src/config.ts
    - src/errors.ts
    - src/index.ts

key-decisions:
  - "X-Token redaction runs before the exact-match replacement and keeps the header name and separator, so redacted lines stay readable"
  - "Config masking uses non-enumerable toJSON and a nodejs.util.inspect.custom method, so Object.keys stays {token, apiBaseUrl} and the object stays frozen"
  - "EnvValidationError is built from the first path segment of each zod issue only; issue messages and inputs are never read"
  - "A fatal or shutdown line logs name: message for an Error and a fixed 'non-error value' otherwise, never a stack or a raw object"

requirements-completed: [SEC-01, FOUND-02, FOUND-03]

status: complete
---

# Phase 1 Plan 04: Token-safety hardening Summary

The logger now redacts `X-Token` header text even when the token is unknown, the configured token is normalized and masked on serialization, and the process has fatal-error handlers plus one idempotent shutdown, all proven by injected-writer, injected-process unit tests.

## Accomplishments

- **Logger (Task 1):** `createRedactor` first replaces the value in four header shapes (`X-Token: v`, `x-token=v`, `{"X-Token":"v"}`, `{ 'x-token': 'v' }`) with `[REDACTED]`, then applies the literal exact-match token replacement only for a non-empty token. A stderr/stdout spy test proves the default writer never touches stdout.
- **Config (Task 2):** `loadConfig` trims, strips exactly one pair of matching quotes, trims again, and treats an empty result as not set. The result is frozen, with non-enumerable `toJSON` and inspect hooks that show `[REDACTED]`. Invalid env raises `EnvValidationError` naming only the variable (`MONOBANK_API_BASE_URL`), with neither the bad value nor the token in the message.
- **Lifecycle (Task 3):** `installFatalHandlers` logs one redacted line and calls `exit(1)`. `createShutdown` closes once, logs a redacted line if close rejects, and calls `exit(0)`; later calls are no-ops. `src/index.ts` calls `loadConfigOrExit` (EnvValidationError gives one stderr line and exit 1), installs the fatal handlers, and registers one shutdown on SIGINT, SIGTERM and `process.stdin.once('end')`.

## TDD Gate Compliance

Each task has a RED commit (test only) followed by a GREEN commit.

| Task | RED commit | RED result | GREEN commit |
|------|-----------|------------|--------------|
| 1 logger | 118f6e6 | 5 failed, 6 passed: all four X-Token shapes and the header-plus-token case failed against the tracer logger | 541f945 (11 passed) |
| 2 config | 80ecd59 | 7 failed, 8 passed: quote stripping (3), quote-only tokens (2), masking, and EnvValidationError (missing export) | e6de00a (15 passed) |
| 3 lifecycle | 972aa9f | suite failed to load: `Cannot find module '../../src/lifecycle.js'` | 8bec7a7 (36 tests passed across 4 files) |

## Task Commits

| Task | Name | Commits |
|------|------|---------|
| 1 | X-Token redaction and stderr-only logger proof | 118f6e6 (test), 541f945 (feat) |
| 2 | Token normalization, Config masking, env validation | 80ecd59 (test), e6de00a (feat) |
| 3 | Fatal handlers and idempotent shutdown | 972aa9f (test), 8bec7a7 (feat) |

## Deviations from Plan

None - plan executed as written. Two notes:

- A SIGTERM check against the built binary was not run by hand (an ad-hoc `pkill` was blocked by the permission classifier, so I did not work around it). SIGINT and SIGTERM share the same `createShutdown` handler covered by the unit tests, and stdin end was verified against the built server (exit 0).
- Prettier reformatted `src/lifecycle.ts` and `test/unit/lifecycle.test.ts` after the first write; no behavior change.

## Verification

- `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`: all pass; 36 tests in 4 files.
- `env -u MONOBANK_TOKEN node dist/index.js < /dev/null`: exit 0.
- `MONOBANK_API_BASE_URL=not-a-url node dist/index.js < /dev/null`: exit 1; stderr is one line naming `MONOBANK_API_BASE_URL`, with 0 occurrences of `not-a-url`, also when a token is set in the same env.
- Acceptance greps: `x-token` in logger.ts 2, `installFatalHandlers(` in index.ts 1, `createShutdown(` 1, `stdin` 1, `@modelcontextprotocol/` in lifecycle.ts 0.

## Known Stubs

None added.

## Threat Flags

None. Mitigations T-01-15 through T-01-20 are each covered by a unit test or the built-binary checks above.

## Self-Check: PASSED

- Found: src/lifecycle.ts, test/unit/logger.test.ts, test/unit/config.test.ts, test/unit/lifecycle.test.ts.
- Commits 118f6e6, 541f945, 80ecd59, e6de00a, 972aa9f, 8bec7a7 are ancestors of HEAD.
