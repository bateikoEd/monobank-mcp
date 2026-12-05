---
phase: "2"
slug: "currency-rates-end-to-end"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-02"
---

# Phase 2 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.
> Audited against HEAD c77f389 by gsd-security-auditor (ASVS L1, block on high). 188 unit and 20 e2e tests were run, plus a live probe of the built server.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Monobank upstream to server | Public `GET /bank/currency` response, untrusted (status, headers, body) | Rate numbers; any hostile text is dropped by the zod schema and never forwarded |
| Server to model (tool result) | Only locally formatted text and static error sentences reach the model | Rate lines, static errors, locally computed seconds |
| Server to Monobank | One outbound `fetch` per cache miss, no token header, no redirects, no retries | Request line, `Accept`, `User-Agent` |
| Dev-time generators to committed data | `scripts/generate-*.mjs` read downloaded ISO lists and write `src/data/*.ts` | Public code tables, no secrets |
| Model to tool input | `pairs` array supplied by the model | Bounded strings (at most 20 entries of at most 32 characters) |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-02-01 | Tampering | src/data/currencies.ts, mcc.ts | medium | mitigate | Generators reject conflicting or duplicate rows; source and licence cited in headers; table invariants tested (currency.test.ts, mcc.test.ts) | closed |
| T-02-02 | Tampering | scripts/generate-*.mjs inputs | low | mitigate | Inputs only read and regex or CSV parsed, never executed; no .xml or .csv ever committed | closed |
| T-02-03 | Denial of Service | src/domain/currency.ts, mcc.ts | low | mitigate | Map lookups with non-throwing fallbacks; `__proto__` and invalid-input tests | closed |
| T-02-SC | Tampering | npm installs | high | mitigate | No package.json or lockfile change in Phase 2; runtime deps exactly two; Inspector pinned to `@^2` | closed |
| T-02-04 | Information disclosure | src/monobank/http.ts | high | mitigate | `HttpDeps` has no token field; headers are only Accept and User-Agent; unit and e2e tests assert no `x-token` even with a canary token set | closed |
| T-02-05 | Information disclosure | src/errors.ts, http.ts | high | mitigate | Caught errors discarded; status checked before parsing; constant error messages; only `err.name` logged | closed |
| T-02-06 | Tampering | schemas.ts, domain/rates.ts | high | mitigate | Numeric-only zod fields, unknown keys stripped, invalid entries dropped; output built from table lookups. See Follow-ups F1 | closed |
| T-02-07 | Denial of Service | src/monobank/http.ts | medium | mitigate | `AbortSignal.timeout` (10 s) covers the body read; no sleep or retry | closed |
| T-02-08 | Spoofing | src/monobank/http.ts | medium | mitigate | `redirect: 'error'`; live probe: a 302 target received 0 hits | closed |
| T-02-09 | Information disclosure | src/index.ts, client.ts | medium | mitigate | Logs carry numbers or a reason enum only, through the redacting stderr logger; `no-console` lint; stdout JSON-RPC test | closed |
| T-02-10 | Spoofing | MONOBANK_API_BASE_URL override | low | accept | See Accepted Risks Log AR-1 | closed |
| T-02-11 | Tampering | rates.ts parsePairRequests | medium | mitigate | Input upper-cased, stripped to `[A-Z0-9/-_]`, capped at 16 characters, at most 10 echoes | closed |
| T-02-12 | Denial of Service | get-currency-rates.ts input schema | medium | mitigate | `z.array(z.string().max(32)).max(20)`; SDK rejects oversized input before the handler runs | closed |
| T-02-13 | Denial of Service | ALL output size | low | accept | See Accepted Risks Log AR-2 | closed |
| T-02-14 | Denial of Service | http.ts body read | medium | mitigate | `readCappedText` cancels the stream past 1 MiB; truncated 2xx becomes a malformed-response error | closed |
| T-02-15 | Tampering | parseRetryAfter | medium | mitigate | Only `^\d{1,6}$` accepted, clamped to 1..3600; header text never reaches the model | closed |
| T-02-16 | Information disclosure | errors.ts toToolError | high | mitigate | 403 and 429 decided by status before parsing; fixed sentences with only a local number | closed |
| T-02-17 | Denial of Service | unit tests vs api.monobank.ua | medium | mitigate | Global `fetch` stubbed to reject in every unit test (`test/setup/no-network.ts`), and the guard is itself tested | closed |
| T-02-18 | Denial of Service | getJson retry behavior | high | mitigate | One fetch per call, no retry, no timers in src; per-case call counts asserted | closed |
| T-02-19 | Denial of Service | client.ts vs api.monobank.ua | high | mitigate | 300 s TTL, in-flight de-duplication, 24 h 403 cooldown and 429 cooldown checked before any fetch | closed |
| T-02-20 | Tampering | stale or poisoned cache | medium | mitigate | Only parsed arrays cached, failures never cached, stale capped at 1 h and labelled, never for malformed responses | closed |
| T-02-21 | Information disclosure | in-memory cache | low | accept | See Accepted Risks Log AR-3 | closed |
| T-02-22 | Repudiation | INSTRUCTIONS and limits.ts wording | low | mitigate | Wording states a refresh cadence, not a request limit; asserted by stdio.test.ts and client.test.ts | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-1 | T-02-10 | The base URL override is test-only and validated by `z.url()`. Phase 2 sends no token, so a wrong target can only return data, which goes through the same schema and static errors. Phase 3 must add a stderr warning when it is set, before any token-bearing endpoint. | planner at plan time (`--auto`); premises re-verified by the security auditor | 2026-12-02 |
| AR-2 | T-02-13 | `ALL` returns about 107 lines (roughly 9 KB) only when explicitly requested. The default is three pairs. | planner at plan time (`--auto`); premises re-verified by the security auditor | 2026-12-02 |
| AR-3 | T-02-21 | The cache holds only the public rates array in process memory. Nothing personal or token-related, nothing persisted. | planner at plan time (`--auto`); premises re-verified by the security auditor | 2026-12-02 |

*Accepted risks do not resurface in future audit runs. They were accepted by the planning agent under `--auto`, not personally by the project owner. The owner may revisit them.*

---

## Follow-ups (informational, none blocking, threat status unchanged)

| ID | Item | Where to handle |
|----|------|-----------------|
| F1 | Rate fields in `schemas.ts` have no upper bound, and `formatRate` prints extreme values wrongly (for example 1e30 as `1e+3`, tiny values as `0`). Only a broken or hostile upstream can trigger this. Add `.max()` or fix the notation handling. | Phase 3 hardening or a quick task |
| F2 | `scripts/generate-currencies.mjs` writes the alpha code without escaping (the MCC generator uses `JSON.stringify`). Validate `^[A-Z]{3}$` and `^\d{3}$` before writing. The committed file is clean and a test asserts it. | Quick task |
| F3 | `z.url()` for `MONOBANK_API_BASE_URL` accepts `file:`, `javascript:` and `data:`. Limit it to http and https, together with the Phase 3 stderr warning. | Phase 3 |
| F4 | `getJson` never reads `endpoint.auth`. When Phase 3 adds `X-Token`, send it only when `auth: true`, so `/bank/currency` stays tokenless. | Phase 3 |
| F5 | The T-02-04 e2e test checks the canary against the result and stderr but not the raw stdout of a rates session. Add a raw-stdout scan. | Quick task or Phase 5 |

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-02 | 23 | 23 | 0 | gsd-security-auditor (orchestrated by Claude) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-02 (automated audit; accepted risks AR-1 to AR-3 were accepted by the planning agent under `--auto` and are open to owner review)
