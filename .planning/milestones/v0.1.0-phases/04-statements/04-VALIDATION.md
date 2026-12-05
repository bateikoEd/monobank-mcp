---
phase: "4"
slug: "statements"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-02"
---

# Phase 4 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. Source: `04-RESEARCH.md` § Validation Architecture. Quick command: `npx vitest run test/unit`. Full: `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`. Sampling: quick after every task commit, full after every wave, full plus `npm run smoke` before verification. Always run with `MONOBANK_TOKEN` unset (`env -u MONOBANK_TOKEN`).

---

## Validation Architecture (from research)

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5.1.2 (installed), `@vitest/coverage-v8` same version |
| Config file | `vitest.config.ts` (`include: ['test/**/*.test.ts']`, `globalSetup` builds `dist/`, `setupFiles` stubs global `fetch`, `testTimeout` 15 s) |
| Quick run command | `env -u MONOBANK_TOKEN npx vitest run test/unit/dates.test.ts test/unit/statement-range.test.ts test/unit/statement-schema.test.ts test/unit/cache.test.ts test/unit/statement.test.ts test/unit/client-statement.test.ts test/unit/get-statement.test.ts` (about 2 s, includes the build) |
| Full suite command | `env -u MONOBANK_TOKEN npm test` (baseline 28 files, 522 tests, about 3.3 s) plus the gates `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`, `npm run smoke` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? | Status |
|--------|----------|-----------|-------------------|-------------|
| NORM-03 | Kyiv date and datetime parsing, both DST transitions of 2026 and 2027, day start and end, gap and overlap rules, zone alias fallback, offset printing, TZ independence | unit | `npx vitest run test/unit/dates.test.ts` | Wave 0 (04-01) | green |
| TOOL-03 | Range matrix (31 d + 1 h passes, +1 s fails, from after to, future from, floor, clamping, open-ended), order of checks and zero fetch calls and no slot spent on invalid input, account id rules (`0`, bad format, unknown vs cached info) | unit | `npx vitest run test/unit/statement-range.test.ts test/unit/get-statement.test.ts` | Wave 0 (04-04, 04-07) | green |
| TOOL-03 | Tool lists with five described properties, `readOnlyHint`, no-token ConfigError text, success over stdio, invalid range sends zero requests to the fake | e2e | `npx vitest run test/e2e/statement.test.ts test/e2e/stdio.test.ts` | Wave 0 (04-08) | green |
| TOOL-04 | `[PENDING]` marker, holds excluded from totals and counted, signs, foreign currency and exponent 0 and unknown exponent, single-currency footer, `operationAmount` and commission and cashback display, local `limit`/`offset` slices, `nextTo` only at the last row, size budget | unit | `npx vitest run test/unit/statement.test.ts` | Wave 0 (04-05) | green |
| TOOL-03, TOOL-04 (contract) | Statement path built only from a checked id and integers, X-Token and redirect refusal on the statement request, 400/403/429/5xx mapping on that path, per-item schema keeping only the D-14 fields (D-16 sentinels dropped), malformed shape and items counted, every D-23 fixture parses, the page factory, bounded `TtlCache` (oldest evicted, refreshed key moves to newest) | unit | `npx vitest run test/unit/statement-schema.test.ts test/unit/cache.test.ts` | Wave 0 (04-02) | green |
| RELI-05 | Exactly 500 (and 501, 499, malformed counted, oldest at `from`, one-second page) cursor logic, boundary de-duplication across two pages, cache key `now` sentinel, bounded cache, limiter 59.999 s vs 60 s, serialisation, in-flight de-dup, both-bucket cooldown, stale rules, 400 mapping | unit | `npx vitest run test/unit/client-statement.test.ts test/unit/cache.test.ts` | Wave 0 (04-06, 04-02) | green |
| RELI-05 | Cursor flow across two spawned processes, same-process second call fails fast with one fake request, cache gives one fake request for two calls | e2e | `npx vitest run test/e2e/statement.test.ts` | Wave 0 (04-08) | green |
| SEC-03 | Hostile fixture: stripped characters (including the invisible fillers), exact line count, quoting, caps 200/200/100, canary absent on success and failure paths over stdio, dropped-field sentinels absent | unit and e2e | `npx vitest run test/unit/statement.test.ts test/unit/text.test.ts test/unit/text-fillers.test.ts test/e2e/statement.test.ts` | Wave 0 (04-03, 04-05, 04-08) | green |
| TOOL-03 (D-20) | Out-of-range or non-integer `limit` (0, 501, -5, 1.5) and `offset` (-1, 1001, 2.5) get the static bad-limit or bad-offset text from `run()` with zero requests and no limiter slot spent; the schema keeps the 1..500 and 0..1000 bounds in tools/list; over stdio the SDK rejects them with zero requests | unit and e2e | `npx vitest run test/unit/errors.test.ts test/unit/get-statement.test.ts test/e2e/statement.test.ts` | Wave 0 (04-03, 04-07, 04-08) | green |
| (guard) | No raw `getHours`, `toLocale*`, `new Date(y, m, d)` in the three new domain files; no float-guard tokens in `statement.ts` | unit | `npx vitest run test/unit/dates.test.ts test/unit/statement.test.ts` | Wave 0 | green |

### Sampling Rate
- **Per task commit:** the quick command for the files the task touched (under 5 s).
- **Per wave merge:** `env -u MONOBANK_TOKEN npm test` plus `npm run typecheck && npm run lint && npm run format:check`.
- **Phase gate:** the full suite and every gate green (including `npm run smoke`) before `/gsd-verify-work`.

### Wave 0 Gaps
- [x] `test/unit/dates.test.ts`: tables above as `it.each`, oracle-style loop over 2026 and 2027 transition days (a few hundred minutes, not a million), `buildFormatter(['Not/AZone','Europe/Kiev'])` and the all-unknown RangeError case.
- [x] `test/unit/statement-range.test.ts`, `statement-schema.test.ts`, `statement.test.ts`, `client-statement.test.ts`, `get-statement.test.ts`, `test/e2e/statement.test.ts`.
- [x] `test/helpers/statement-factory.ts` and `test/fixtures/statement/*`.
- [x] `test/helpers/fake-monobank.ts` prefix routes and `requestsUnder`.
- [ ] No framework install needed.


### Nyquist audit additions (2026-12-03)
- `test/unit/dates-lazy.test.ts` (F5): the Kyiv formatter is not built at import and is built once on first use; `STATEMENT_CACHE_MAX_ENTRIES = 20` is pinned at the source (not observable through the client: the 60 s limiter and the 900 s stale window keep at most 15 keys alive; eviction itself is covered in `cache.test.ts`).
- Implementation follow-ups from `04-SECURITY.md`, resolved by quick task 261203-ahv (2026-12-03): F1 (ISO instants are calendar-validated before `Date.parse`; `2026-02-30T00:00:00Z`, `2026-02-30T00:00:00+02:00`, `2026-04-31T10:00Z`, `2026-01-01T24:00:00Z` and `2027-02-29T12:00:00Z` are rejected; proven in `test/unit/dates.test.ts`, `test/unit/statement-range.test.ts`, `test/unit/get-statement.test.ts`), F2 (row S8 of `04-LIVE-VERIFICATION.md` reworded), F3 (the Kyiv formatter is built in `run()` before `getStatement`; proven in `test/unit/get-statement-no-tz.test.ts`), F4 (`statementPath` runs before `acquire`; proven in `test/unit/client-statement.test.ts`), F6 (`runNodeScript` passes only PATH; proven in `test/unit/spawn-guard.test.ts`).

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Real statement: `currencyCode` meaning, `operationAmount`, the inclusive `to` boundary, the exact 2,682,000 s limit, `hold` items, real 400, 403 and 429 bodies, whether the 60 s window is shared with client info | TOOL-03, TOOL-04, RELI-05 | Needs the user's own token, never available to agents | Optional spike in `04-LIVE-VERIFICATION.md` (one call per item, never looped, token never pasted in chat). Deferred by the user together with the Phase 2 and 3 checks |
| "What did I spend last week?" in real Claude Desktop and Claude Code | TOOL-03 | Real clients and a real token | Rebuild `dist/`, relaunch, ask with a token set |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 15s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** validated 2026-12-03 (36 files, 891 tests green before additions)
