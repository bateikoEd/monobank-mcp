---
phase: 03-client-info-and-net-worth
plan: 01
subsystem: api-client
tags: [client-info, token, pii, integer-money, cache, spawn-guard, e2e, vitest]
requires:
  - phase: 02-05
    provides: TtlCache, MonobankClient, getJson, ENDPOINTS, fake Monobank server, stdio e2e harness
provides:
  - getJson(deps, endpoint, token?) attaching X-Token only when endpoint.auth
  - ENDPOINTS.clientInfo and Endpoint.bucket
  - parseClientInfo schema that drops every PII field and managedClients at the boundary
  - MonobankClient.getClientInfo with a 60 s TtlCache, in-flight de-duplication and a private token
  - formatMinor, formatAmount (bigint, exponent from the vendored ISO table), sanitizeText
  - ownFundsByCurrency, clientInfoHeader, formatClientInfoText, CREDIT_NOTE
  - the real get_client_info tool, ToolDeps.clientInfo, base-URL stderr warning
  - assertSafeChildEnv, childEnv, createServerTransport and a guarded runRawSession (F-9)
  - FakeMonobank.setRoute and requestsTo, readFixture(name, dir)
affects: [03-02, 03-03, 03-04, 03-05, phase-4]
requirements-completed: [TOOL-02, SEC-02, NORM-01, NORM-04]
estimate:
  tokens: 90000
  raw_tokens: 90000
  tasks: 3
  confidence: low
actuals:
  tokens: 15700
  tasks: 3
  commits: 3
commits: 3
plan_head_before: ef8aa1c029b766c2ad9ec867657324b2de0a894d55d4c90e3a38a2e694f3a5ef
plan_head_after: 2cd60b105b3c3c9e3f5bde7bd9e70d5492db273a8904121abe6f463ea8d16753
tech-stack:
  added: []
  patterns:
    - token as a separate getJson argument, never in HttpDeps
    - schema picks only the fields it needs, so PII is dropped by omission
    - bigint sums per numeric currency code, never across currencies
    - harness-level guard on every e2e spawn plus a source scan
key-files:
  created:
    - src/monobank/client-info-schema.ts
    - src/domain/money.ts
    - src/domain/text.ts
    - src/domain/client-info.ts
    - test/fixtures/client-info/ok-multi-currency.json
    - test/helpers/child-env.ts
    - test/unit/spawn-guard.test.ts
    - test/e2e/client-info.test.ts
  modified:
    - src/monobank/endpoints.ts
    - src/monobank/http.ts
    - src/monobank/client.ts
    - src/tools/define-tool.ts
    - src/tools/get-client-info.ts
    - src/index.ts
    - test/helpers/spawn.ts
    - test/helpers/fake-monobank.ts
    - test/helpers/fetch-stub.ts
    - test/e2e/stdio.test.ts
    - test/e2e/rates.test.ts
    - test/unit/define-tool.test.ts
    - test/unit/get-currency-rates.test.ts
    - test/unit/errors.test.ts
    - test/unit/schemas.test.ts
key-decisions:
  - "The token is a separate optional argument of getJson and a true private field of MonobankClient; X-Token is added only when endpoint.auth is true, and an auth endpoint with no token throws ConfigError before any fetch"
  - "TOOL-02's masked sensitive fields are met by omission: only accounts and jars are read, only listed fields survive z.object, managedClients is never parsed"
  - "refresh on get_client_info is label-only, and its description says so"
  - "The F-9 guard lives in the shared spawn helpers (runRawSession, createServerTransport), not in test authors' habits; a source scan fails if an e2e file spawns the server itself"
coverage:
  - id: C1
    description: "With a token, get_client_info returns accounts and jars with exact decimal strings plus integer minor units and alpha codes, grouped per currency, never summed across currencies"
    requirement: TOOL-02
    verification:
      - kind: e2e
        ref: "test/e2e/client-info.test.ts#returns accounts and jars grouped per currency with a token"
        status: pass
      - kind: other
        ref: "Task 1 in-process tracer script over a real local socket (scratchpad copy of the plan's verify script)"
        status: pass
    human_judgment: false
  - id: C2
    description: "IBAN, masked PAN, sendId, clientId, managedClients TIN and accounts, webHookUrl, name and permissions never appear in a result, stderr or raw stdout"
    requirement: SEC-02
    verification:
      - kind: e2e
        ref: "test/e2e/client-info.test.ts#keeps PII and the canary off every channel; test/e2e/stdio.test.ts#canary"
        status: pass
    human_judgment: false
  - id: C3
    description: "X-Token is sent only to /personal/client-info and a second call inside 60 s is served from the cache (one upstream request)"
    requirement: NORM-01
    verification:
      - kind: e2e
        ref: "test/e2e/client-info.test.ts#sends the token only to /personal/client-info; #serves a second call within 60 seconds from the cache"
        status: pass
    human_judgment: false
  - id: C4
    description: "No e2e spawn can give the server a token unless the base URL is a loopback fake"
    verification:
      - kind: unit
        ref: "test/unit/spawn-guard.test.ts"
        status: pass
    human_judgment: false
---

# Phase 3 Plan 01: get_client_info end to end Summary

`get_client_info` now returns real, PII-free, per-currency account and jar text from a token-bearing request to `/personal/client-info`, cached for 60 s, with an F-9 guard in the shared test spawn helpers that keeps any token off the real API.

## What was built

**Task 1 (tracer, be88b54).** The SDK-free spine: `ENDPOINTS.clientInfo` and the `bucket` field; `getJson(deps, endpoint, token?)` adds `X-Token` only for `auth` endpoints and throws `ConfigError` before any fetch when an auth endpoint has no token (`redirect: 'error'` kept and commented as load-bearing); `parseClientInfo` reads only `accounts` and `jars`, validates every item and counts the invalid ones in `dropped`; `MonobankClient.getClientInfo` with a second `TtlCache`, a `#token` private field and counts-only logging; `formatMinor` and `formatAmount` on `bigint` with the exponent from the vendored ISO table (a `null` exponent prints minor units only); `sanitizeText`; and `formatClientInfoText`, which reproduces the plan's output contract byte for byte. Proven with the plan's in-process script over a real local socket (one request each to the two paths, `x-token` only on client info, `ConfigError` defence, no PII sentinel or token in the text, the parsed result or `JSON.stringify(client)`).

**Task 2 (1e03271).** `assertSafeChildEnv` (a token needs a loopback `MONOBANK_API_BASE_URL`), `childEnv`, `createServerTransport`, and `runRawSession` guarded as its first statement, so an unsafe env throws synchronously before any process exists. `test/unit/spawn-guard.test.ts` covers the four required cases, extra host forms (`127.0.0.1.evil.com`, `localhost.evil.com`, userinfo, https loopback, empty string), the synchronous throws, `childEnv`, and a source scan that fails if any `test/e2e/*.test.ts` contains `StdioClientTransport` or `node:child_process`. Both existing e2e files moved onto `createServerTransport`, and the Phase 1 canary test now runs against a fake. The fake server gained `setRoute` and `requestsTo`; `readFixture` takes a fixture directory.

**Task 3 (2cd60b1).** `ToolDeps.clientInfo`; the real tool (token gate first, `refresh` label-only with an honest description, the documented 60 s limit, the shared-token caveat and "do not retry in a loop"); `index.ts` passes `token: config.token` to the single `MonobankClient`, uses it as both `rates` and `clientInfo`, and logs one host-only warning when `MONOBANK_API_BASE_URL` is set. The canary test now asserts the real tool output, exactly two requests to `/personal/client-info` with the canary header, and the PII leak regex on every channel. New `test/e2e/client-info.test.ts` (6 tests) locks the slice.

## Verification

- `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`: pass (17 files, 244 tests), run with `env -u MONOBANK_TOKEN`.
- `npm run smoke`: pass. The Inspector `tools/list` jq check (readOnlyHint, `MONOBANK_TOKEN`, `60 seconds`, `never summed`, refresh description mentions `cached`): `true`.
- Runtime dependencies unchanged (`["@modelcontextprotocol/server","zod"]`, `files == ["dist"]`).
- Acceptance greps: all as specified (SDK imports still only in the 3 seam files; one `new MonobankClient(`; no float tokens in the money and formatter files).
- Plan 03-02's `src/config.ts` and `src/errors.ts` were not touched.

### Mutation checks (each reverted, tree clean afterwards)

1. Task 2: removing `assertSafeChildEnv(env)` from `runRawSession` makes the spawn-guard tests fail (2 failures: both unsafe-env cases of "runRawSession throws synchronously"). The mutated run spawned a child with a canary only, no tool call and a 100 ms timeout, so nothing could be sent upstream.
2. Task 3: making `getJson` attach the token for every endpoint (and `getRates` pass it) makes e2e test 2, "sends the token only to /personal/client-info", fail (1 failed, 5 passed).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Lint `dot-notation` on `input['accounts']`**
- **Found during:** Task 1
- **Issue:** `typescript-eslint` rejects bracket access on a `Record<string, unknown>` guard.
- **Fix:** the type guard now narrows to `{ accounts?: unknown; jars?: unknown }` and the parser reads `input.accounts` and `input.jars`. Behaviour is unchanged.
- **Files modified:** src/monobank/client-info-schema.ts
- **Commit:** be88b54

**2. [Minor, plan wording] `readFixture` instead of `readFileSync` plus `fileURLToPath` in the canary test**
- The plan describes reading the fixture with `readFileSync` and `fileURLToPath`; the canary test uses the `readFixture(name, 'client-info')` helper added in the same task, which does the same thing. No behavioural difference.

### Decision on an unspecified case

- The output contract does not say what the OWN FUNDS BY CURRENCY section prints when there are no accounts and no jars. It prints the header followed by `- none (no accounts or jars)` rather than an empty section. Plan 03-03's matrix may want to pin or change this line.

No auth gates, no architectural changes, no package installs.

## Known Stubs

None. The stale variant (`StaleClientInfo`, the `limited-locally` and `ip-blocked` phrases) is defined and rendered here but nothing produces it until plan 03-05, which the plan states explicitly; it is a contract, not a stub in the output path.

## Threat Flags

None beyond the plan's threat model. T-03-02 to T-03-05, T-03-11, T-03-13, T-03-14 and T-03-SC are mitigated as planned (no package added).

## Notes for later plans

- 03-02 touches `src/config.ts` and `src/errors.ts`; this plan read `config.apiBaseUrl` only and constructs no `RateLimitedError`, so either merge order works. A stray `.bak` file from a `sed -i` was created and removed before the first commit.
- STATE.md, ROADMAP.md and REQUIREMENTS.md were deliberately not edited (parallel run; the orchestrator updates them after merging).

## Self-Check: PASSED

- Created files exist: src/monobank/client-info-schema.ts, src/domain/money.ts, src/domain/text.ts, src/domain/client-info.ts, test/fixtures/client-info/ok-multi-currency.json, test/helpers/child-env.ts, test/unit/spawn-guard.test.ts, test/e2e/client-info.test.ts (all found).
- Commits be88b54, 1e03271 and 2cd60b1 are ancestors of HEAD; `git rev-list --count` from the recorded base gives 3.
