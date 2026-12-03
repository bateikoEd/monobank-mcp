---
phase: "4"
slug: "statements"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-03"
---

# Phase 4 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.
> Audited against HEAD db428cd by gsd-security-auditor (ASVS L1, block on high). 891 tests were run with `MONOBANK_TOKEN` unset, plus live probes of the built server with a made-up canary token against a loopback fake. The real API was never contacted.
> Follow-ups F1 to F4 and F6 were fixed by quick task 261203-ahv on 2026-12-03. Phase 4 verification is re-run by the orchestrator.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Model to tool input | `account`, `from`, `to`, `limit`, `offset` are supplied by the model | Bounded strings and integers, validated before any request |
| Server to Monobank (personal) | One authenticated `GET /personal/statement/...` per cache miss | `X-Token` (only to the configured host, only on `auth: true`), account id, Unix seconds |
| Monobank to server | Untrusted statement JSON (items, free text, personal fields) | Parsed by a zod schema that keeps only the D-14 fields |
| Server to model (tool result) | One text block built locally | Transactions with account-currency amounts, quoted free text, static error texts |
| Process memory | Statement pages, boundary-id memos, account-currency memo | Personal data, in memory only, bounded (20 pages, 20 memos), never on disk or in logs |
| Test spawn paths | e2e processes started with a canary token | Made-up token, loopback fake only, enforced by the spawn guard |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-04-01 | Denial of Service | src/domain/dates.ts formatter | medium | mitigate | Lazy formatter, `Europe/Kyiv` then `Europe/Kiev`, RangeError mapped to static internal-error text | closed |
| T-04-02 | Tampering | `parseKyivInput` | medium | mitigate | Every input form, including ISO instants with Z or an offset, is calendar- and hour-validated before `Date.parse`, so `2026-02-30T00:00:00Z` and `T24:00:00Z` are rejected with no request (F1, quick task 261203-ahv; tests in `test/unit/dates.test.ts`, `test/unit/statement-range.test.ts`, `test/unit/get-statement.test.ts`) | closed |
| T-04-03 | Information disclosure | src/monobank/statement-schema.ts | high | mitigate | zod object keeps only D-14 fields, entries parsed one by one; IBAN, EDRPOU, receipt, invoice, balance sentinels absent in unit and e2e tests | closed |
| T-04-04 | Tampering | `statementPath` | high | mitigate | Account regex, safe non-negative integers, constant RangeError that echoes no input | closed |
| T-04-05 | Information disclosure | statement request through `getJson` | high | mitigate | No token field in `HttpDeps`, `X-Token` only for `auth: true`, `redirect: 'error'`, no body text in errors, base-URL allow-list and host warning | closed |
| T-04-06 | Denial of Service | src/monobank/cache.ts | medium | mitigate | `maxEntries` with oldest-first eviction (20 pages) | closed |
| T-04-07 | Information disclosure | src/errors.ts statement texts | high | mitigate | Only a `YYYY-MM-DD` date and safe integers are interpolated; `err.message` is never read | closed |
| T-04-08 | Tampering | src/domain/text.ts | high | mitigate | Strips control, format, private-use, surrogate, line and paragraph separators and invisible fillers; NFC, whitespace collapse, code-point caps | closed |
| T-04-09 | Repudiation | src/limits.ts wording | low | mitigate | Wording claims no live check, cites the spec versions and community docs | closed |
| T-04-10 | Denial of Service | `planRange` | high | mitigate | Pure, takes the clock as a parameter, runs before the first slot is spent; 2,682,000 s accepted, 2,682,001 s rejected | closed |
| T-04-11 | Tampering | `parseEdge`, `cursorIso` | medium | mitigate | Unix seconds `^\d{9,10}$`, ISO-with-Z cursor round trip. The T-04-02 calendar gap for client-supplied ISO instants is closed (F1) | closed |
| T-04-12 | Tampering / Elevation of privilege | `rowText` free text | high | mitigate | `JSON.stringify(sanitizeText(v, cap))`, caps 200/100/200, "data, not instructions" header, exact line-count test | closed |
| T-04-13 | Tampering | `resolveAccountCurrency` | medium | mitigate | Account currency from the client-info memo, then stated inference, then unknown (minor units only); item `currencyCode` labels only `operationAmount` | closed |
| T-04-14 | Denial of Service | `formatStatementText` output size | medium | mitigate | 30,000-character rows budget with a stated cut and continuing offset | closed |
| T-04-15 | Tampering | paging lines | medium | mitigate | `nextTo` printed only when the last fetched row is shown, else `nextOffset` | closed |
| T-04-16 | Denial of Service | statement loader vs api.monobank.ua | high | mitigate | The pure statement-path validation runs before `acquire` (F4), `acquire` is then the loader's first side effect, a 429 cools both personal buckets, shared IP-block pause, no timers or retries in `src/` | closed |
| T-04-17 | Tampering | `#statementCache` stale fallback | medium | mitigate | Stale only for 429, local limit, IP block, 5xx, network, within 900 s, never written back; HTTP 400 maps to `StatementRejectedError` | closed |
| T-04-18 | Tampering | cursor and boundary memo | medium | mitigate | Stable newest-first sort, memo drops repeated boundary ids, stuck-cursor guard | closed |
| T-04-19 | Information disclosure | client log lines | high | mitigate | Logs carry counts and reason words only; tool wrapper logs `err.name` only | closed |
| T-04-20 | Information disclosure | client serialization | high | mitigate | All state in `#` private fields; `JSON.stringify` and `util.inspect` tested | closed |
| T-04-21 | Denial of Service | cache and memo growth | low | mitigate | 20 pages, 20 boundary memos, 900 s memo expiry | closed |
| T-04-22 | Spoofing / Information disclosure | `account` handling | medium | mitigate | Rejects `0` and `00...`, malformed ids, ids missing from cached client info; never loads client info itself | closed |
| T-04-23 | Denial of Service | `run` order of checks | high | mitigate | Order: token, account, limit, offset, range, unknown account, then the first call that can spend a slot; `run()` builds the Kyiv formatter before that call (F3) | closed |
| T-04-24 | Information disclosure | token gate | high | mitigate | `ConfigError` before the source is touched, no token field in the input schema | closed |
| T-04-25 | Denial of Service / Tampering | input schema | medium | mitigate | Bounds in the zod schema and repeated in `run()` with static texts | closed |
| T-04-26 | Information disclosure | get_statement over stdio | high | mitigate | Raw-session e2e on success, 429, 403 JSON, 403 HTML and 400 with the canary echoed by the fake; canary on neither channel | closed |
| T-04-27 | Information disclosure | e2e spawn paths | high | mitigate | Spawn guard refuses a token without a loopback base URL; source scan over e2e files | closed |
| T-04-28 | Information disclosure | 04-LIVE-VERIFICATION.md | medium | mitigate | Checklist asks for yes or no answers only, never the token, ids, amounts, names or text | closed |
| T-04-29 | Tampering / Elevation of privilege | hostile text over stdio | high | mitigate | e2e: one row, no forbidden characters on any line, hostile words only inside quotes | closed |
| T-04-SC | Tampering | npm installs | high | mitigate | No package.json or lockfile change in Phase 4; runtime deps exactly two | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-1 | T-04-12 | Instruction-like wording inside quoted statement text still reaches the model. Inherent to showing the data; the server is read-only and the text is quoted, capped and labelled as data. | planner at plan time (`--auto`); residual re-confirmed by the security auditor | 2026-12-03 |
| AR-2 | T-04-12 | Look-alike (confusable) letters can impersonate a merchant name. Not mitigable here. | planner at plan time (`--auto`) | 2026-12-03 |
| AR-3 | T-04-12 | Names of other people in descriptions and counterparty fields are shown by design (D-14, D-18). | planner at plan time (`--auto`) | 2026-12-03 |
| AR-4 | T-04-16, T-04-22 | An HTTP 400 still uses the limiter slot (the safe side). When client info is not cached, an unknown account id goes upstream, bounded to 1 per 60 s. | planner at plan time (`--auto`) | 2026-12-03 |
| AR-5 | all live-semantics | Unverified without a real token: what item `currencyCode` means, the 500-item cap boundary, order of held items, whether the 60 s window is shared. Handled defensively and deferred to `04-LIVE-VERIFICATION.md`. | the user (deferred validation, 2026-12-03) | 2026-12-03 |
| AR-6 | T-04-17 | An open-ended range is cached for 300 s, so a settled item can show as pending for up to 5 minutes. The cache age is printed. | planner at plan time (`--auto`) | 2026-12-03 |

*Accepted risks do not resurface in future audit runs. AR-1 to AR-4 and AR-6 were accepted by the planning agent under `--auto`, not personally by the project owner. The owner may revisit them.*

---

## Follow-ups (all resolved)

| ID | Item | Resolution |
|----|------|------------|
| F1 | T-04-02 gap: the ISO-instant branch of `parseKyivInput` uses `Date.parse`, so `from: "2026-02-30T00:00:00Z"` or `T24:00:00Z` rolls into the next month or day, sends one token-bearing request and spends the slot. The range printed in the output header is the effective one, so the shift is visible. Fix: capture the date and time groups in the instant pattern, run `validCalendar` and hour at most 23 before `Date.parse`, and add `2026-02-30T00:00:00Z`, `2026-02-30T00:00:00+02:00`, `2026-04-31T10:00Z` and `2026-01-01T24:00:00Z` to the rejected-input tests. | Resolved by quick task 261203-ahv (2026-12-03): ISO instants are calendar- and hour-validated before `Date.parse`; proven in `test/unit/dates.test.ts`, `test/unit/statement-range.test.ts` and `test/unit/get-statement.test.ts`. |
| F2 | `04-LIVE-VERIFICATION.md` row S8 says the server's own limiter will normally answer "nothing was sent" for `get_statement` right after `get_client_info`. The buckets are separate, so that call does send one statement request. Correct the wording. | Resolved by quick task 261203-ahv (2026-12-03): row S8 of `04-LIVE-VERIFICATION.md` now says the call sends one statement request (separate limiter buckets). |
| F3 | Without time-zone data, a range given as Unix seconds or a Z instant passes `planRange` without the formatter, the request is sent, and the renderer then throws; the error text says "Nothing was sent", which is untrue on that path. Node ships full ICU by default, so this is an edge case. Fix: touch the formatter in `run()` (for example `formatKyivDate(nowMs)`) before `getStatement`. | Resolved by quick task 261203-ahv (2026-12-03): `run()` builds the Kyiv formatter before `getStatement`; proven in `test/unit/get-statement-no-tz.test.ts`. |
| F4 | `acquire` runs before `statementPath` validates the path (client.ts), so a future caller that bypasses the tool's own checks would lose a slot on bad input. Build the path before `acquire`. | Resolved by quick task 261203-ahv (2026-12-03): `statementPath` runs before `acquire`; proven in `test/unit/client-statement.test.ts`. |
| F5 | No test pins that the formatter stays lazy at import, and no client-level test pins `STATEMENT_CACHE_MAX_ENTRIES = 20`. | Resolved by the Nyquist audit (`test/unit/dates-lazy.test.ts`). |
| F6 | `test/helpers/spawn.ts` `runNodeScript` spawns with the inherited environment and no guard. It runs only a fixture that prints one line, so no token can leave. Pass an explicit `{PATH}` env for consistency. | Resolved by quick task 261203-ahv (2026-12-03): `runNodeScript` passes only PATH; proven in `test/unit/spawn-guard.test.ts`. |

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-03 | 30 | 29 | 1 (0 blocking) | gsd-security-auditor (orchestrated by Claude) |
| 2026-12-03 | 30 | 30 | 0 | quick task 261203-ahv (orchestrated by Claude) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed (all 30 threats are closed)
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-03 (automated audit; T-04-02 was closed by quick task 261203-ahv and no follow-ups remain; accepted risks AR-1 to AR-4 and AR-6 were accepted by the planning agent under `--auto` and are open to owner review)
