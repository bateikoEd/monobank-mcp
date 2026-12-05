---
phase: 03-client-info-and-net-worth
plan: 05
subsystem: client-info-reliability
tags: [rate-limiter, fail-fast, auth-error, ip-block, stale-fallback, canary-tests]

requires:
  - phase: 03-client-info-and-net-worth
    provides: "03-01 get_client_info tracer, ENDPOINTS.clientInfo, ClientInfoStaleReason, test helpers; 03-02 RateLimiter and RateLimitedError.origin"
provides:
  - "Limiter wired into the client-info loader with attempt stamping (fail fast, never waits)"
  - "AuthError and AUTH_ERROR_TEXT; a JSON-object 403 or a 401 on an auth endpoint is a rejected token, any other 403 is the IP block"
  - "Sticky auth rejection for one interval, IP-block pause shared with get_currency_rates, 429 cooldown extending the limiter window"
  - "Labelled stale client-info fallback (15 minutes) for 429, local limiter block, IP block, 5xx and network only"
  - "Unit and e2e proof including canary tests on every failure path, and an optional live checklist (03-LIVE-VERIFICATION.md)"
affects: [03-03, 03-04, phase-04-statements]

tech-stack:
  added: []
  patterns:
    - "Policy order inside the cache loader: sticky auth, shared IP block, limiter acquire, request"
    - "Body used only for its shape (is it a JSON object), never read into a message or log"

key-files:
  created:
    - test/unit/client-info.test.ts
    - test/e2e/client-info-limits.test.ts
    - test/fixtures/client-info/forbidden-json.json
    - test/fixtures/client-info/error-429.json
    - .planning/phases/03-client-info-and-net-worth/03-LIVE-VERIFICATION.md
  modified:
    - src/monobank/client.ts
    - src/monobank/http.ts
    - src/errors.ts
    - src/limits.ts
    - test/unit/http.test.ts
    - test/unit/errors.test.ts

key-decisions:
  - "A 403 on an auth endpoint is AuthError only when the body parses to a non-null, non-array JSON object and was not truncated; everything else is the IP block (F-4). Live bodies are unverified (A3), and the IP-block text now says 'usually' and that a restart clears the local pause."
  - "A 401 on an auth endpoint is also AuthError (A5), while a 401 on the public endpoint stays UpstreamError."
  - "A rejected token is sticky for the 60 s interval so the next call says 'token rejected' again, with no request (F-10)."
  - "F-3 widens D-19: stale client info is served for the local limiter block and the IP block as well as 429, 5xx and network, only within 900 s, labelled, and never written back."

requirements-completed: [RELI-01]

plan_head_before: b7af3837d6bf4d33b45192e9550642af1ce84ec7351133570d6039035c8d093b
plan_head_after: 644f17914164eac48a35db7fff17f219cf6b7fe8552dd1795c078cc6dc0ef705
commits: 3

actuals:
  tokens: 10200 # chars/4 over the added lines of the 11 changed or created files (40980 chars)
  tasks: 3
  commits: 3 # MEASURED: git rev-list --count b7af383..HEAD before the docs commit

status: complete
---

# Phase 3 Plan 05: Limiter, auth and block signals, stale fallback Summary

A failing or repeated `get_client_info` can reach Monobank at most once per 60 seconds, a rejected token and an IP block are told apart by status and body shape with honest static texts, a 429 extends the local window, and a recent value is served labelled STALE for the named failures only, with no body or token on any failure path.

## Accomplishments

- **Task 1 (tracer), commit 2dbbca3:** `RateLimiter` is created in the `MonobankClient` constructor and `acquire` runs inside the client-info loader, so a fresh cache hit never consults it and every attempt is stamped before the request. Unit tests on fake timers cover the 59.999 s cache hit, the 60 s refetch, the 503 then local block (`retryAfterSeconds` 59, one fetch), de-duplication and headers (token only on client info, `redirect: 'error'`). The e2e `fail fast` test shows the second call is `isError` with "nothing was sent" and the fake sees one request.
- **Task 2, commit 2cda9f3:** `AuthError` and `AUTH_ERROR_TEXT` in `src/errors.ts`; the IP-block text is softened and keeps "HTTP 403" and `retryAfterSeconds: N`. `http.ts` gets `isJsonObject` and the 403 split plus the 401 mapping. `client.ts` gets the sticky `#authRejectedAt`, the IP-block check shared with `getRates` (a rates block stops client info and the reverse), and `cooldown` on an upstream 429. Two fixtures added.
- **Task 3, commit 644f179:** unit tests for the stale fallback (reasons, 900 s cap, never for malformed or auth, no write-back, STALE prefix), limits and token safety (`JSON.stringify` and `util.inspect` of the client); e2e `auth and block signals` and `canary on failure paths` (raw sessions for 503, 403 JSON echoing the canary, 403 HTML and 429, each calling `get_client_info` twice); `src/limits.ts` comment (OpenAPI v250818, scope unverified); `03-LIVE-VERIFICATION.md` with rows L1 to L7, results blank.

## Verification

- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` (21 files, 336 tests) and `npm run build` pass; `npm run smoke` exits 0 (finds `get_client_info`).
- Plan checks: dependency gate `jq` prints true; `03-LIVE-VERIFICATION.md` exists and mentions L7; acceptance greps pass (`new RateLimiter(`, `describe('fail fast'`, `class AuthError`, `clears this local pause`, `isJsonObject`, `#authRejectedAt`, `peek('client-info'`, `v250818`).
- All commands run with `MONOBANK_TOKEN` unset. No real token and no real Monobank host was used; every e2e talks to a local loopback fake with a made-up canary.

## Mutation checks (each applied, observed failing, reverted)

1. Moved `acquire` from the loader to the top of `getClientInfo`: the 59.999 s cache case and the de-duplication case failed (2 failures, as required).
2. Made `isJsonObject` accept any parsed object including arrays: the `maps a 403 with an array to an IpBlockedError` case failed.
3. Added `MalformedResponseError` to the stale-eligible errors in `getClientInfo`: `never serves stale data for a malformed response or a rejected token` failed (the call resolved instead of rejecting).

## Note for the user: F-3 extends D-19

D-19 named 429, 5xx and network failures as the cases for serving cached client info. Finding F-3 widens that to also include the server's own local-limiter block (`limited-locally`) and the IP block (`ip-blocked`), mirroring what `get_currency_rates` already does. A malformed response and a rejected token still never fall back to cached data. Stale personal data lives only in process memory, is served only when younger than 15 minutes (900 s, discretion within D-19), carries its age and reason in a `STALE:` header, and is never written back to the cache.

## Deviations from Plan

### Auto-fixed Issues

None needed for Rules 1 to 3.

### Ordering note (not a behaviour deviation)

**1. [Process] Stale catch committed with Task 2**
- **Found during:** Task 2
- **Issue:** The `getClientInfo` catch block (Task 3's production code) and the loader policy (Task 2) live in the same hunk of `src/monobank/client.ts`; interactive partial staging is unavailable, so the stale fallback code landed in the Task 2 commit (2cda9f3). Its tests and the mutation check are in the Task 3 commit (644f179).
- **Fix:** None required; documented here for commit-to-task traceability.
- **Files modified:** src/monobank/client.ts
- **Commit:** 2cda9f3

**2. [TDD ordering] Tests and production code written in one pass for Task 2**
- Test cases were written before the production edits, but all the new tests were run together with the implementation rather than observed red first. The mutation checks above prove the key tests do fail when the behaviour is broken.

## Auth gates

None. The optional live checks (D-29) are a document for the user's own token and were not run.

## Known Stubs

None.

## Threat Flags

None. No new network endpoint, auth path or file access beyond the plan's threat model (T-03-06, T-03-07, T-03-09, T-03-10, T-03-25, T-03-SC are all covered by the tests above; no dependency was added).

## Deferred Issues

None.

## Self-Check: PASSED

- Files found: `src/monobank/client.ts`, `src/monobank/http.ts`, `src/errors.ts`, `src/limits.ts`, `test/unit/client-info.test.ts`, `test/e2e/client-info-limits.test.ts`, `test/fixtures/client-info/forbidden-json.json`, `test/fixtures/client-info/error-429.json`, `.planning/phases/03-client-info-and-net-worth/03-LIVE-VERIFICATION.md`.
- Commits found in HEAD: 2dbbca3, 2cda9f3, 644f179.
