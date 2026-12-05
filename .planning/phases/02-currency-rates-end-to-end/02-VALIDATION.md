---
phase: "2"
slug: "currency-rates-end-to-end"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-02"
---

# Phase 2 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. Source: `02-RESEARCH.md` § Validation Architecture.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 (+ `@vitest/coverage-v8` 5.1.2, already installed) |
| **Config file** | `vitest.config.ts` (exists; `globalSetup` runs `npm run build` once) |
| **Quick run command** | `npx vitest run test/unit` |
| **Full suite command** | `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build` |
| **Estimated runtime** | ~10 seconds |

---

## Sampling Rate

- **After every task commit:** `npx vitest run test/unit` plus `npm run typecheck`
- **After every plan wave:** the full suite command
- **Before `/gsd-verify-work`:** full suite green and `npm run smoke` green
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Req | Behavior | Test Type | Automated Command | File Exists | Status |
|-----|----------|-----------|-------------------|-------------|--------|
| TOOL-01 | Default pairs, `USD/UAH`, bare `EUR`, `ALL`, unknown pair reported not found (non-error), output shape, cache age note | unit | `npx vitest run test/unit/rates.test.ts test/unit/get-currency-rates.test.ts` | ✅ | ✅ green |
| TOOL-01 | Built server returns rates over stdio with no token; `tools/list` shows `get_currency_rates` with `readOnlyHint` and a described `pairs` | e2e | `npx vitest run test/e2e/rates.test.ts` | ✅ | ✅ green |
| TOOL-01 | No `X-Token` header is ever sent to `/bank/currency`, even with a canary token set | e2e | `npx vitest run test/e2e/rates.test.ts -t "no x-token"` | ✅ | ✅ green |
| NORM-02 | Currency table invariants; every numeric code in the rates fixture resolves; withdrawn codes present | unit | `npx vitest run test/unit/currency.test.ts` | ✅ | ✅ green |
| NORM-02 | `describeCurrency` and `describeMcc` never throw and return the documented fallback labels | unit | `npx vitest run test/unit/currency.test.ts test/unit/mcc.test.ts` | ✅ | ✅ green |
| RELI-02 | TTL boundary, one `fetch` for concurrent calls, failure not cached, stale cap | unit | `npx vitest run test/unit/cache.test.ts test/unit/client.test.ts` | ✅ | ✅ green |
| RELI-02 | Two tool calls through the built server hit the fake upstream once | e2e | `npx vitest run test/e2e/rates.test.ts -t cache` | ✅ | ✅ green |
| RELI-03 | 403 gives `IpBlockedError`, local cooldown, no fetch during cooldown, no retry | unit / e2e | `npx vitest run test/unit/client.test.ts -t 403` and `test/e2e/rates.test.ts -t 403` | ✅ | ✅ green |
| RELI-04 | 429 (with and without `Retry-After`), 5xx, network, timeout, non-JSON, wrong shape, hostile string map to static errors | unit | `npx vitest run test/unit/http.test.ts test/unit/schemas.test.ts test/unit/errors.test.ts` | ✅ | ✅ green |
| TEST-01 | Domain and client layers covered with injected `fetch` and clock, with a guard that fails any real network call in unit tests | unit | `npx vitest run test/unit` | ✅ | ✅ green |
| regression | The 50 Phase 1 tests (canary, stdout purity, handshake) still pass | e2e | `npm test` | ✅ | ✅ green |
| TOOL-01 / T-02-04 | Canary token absent from raw stdout and stderr of a rates session (security F5) | e2e | `npx vitest run test/e2e/rates.test.ts -t "raw stdout"` | ✅ | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `test/unit/{currency,mcc,rates,cache,http,schemas,client,get-currency-rates}.test.ts`; extend `test/unit/errors.test.ts`
- [x] `test/helpers/fetch-stub.ts` and `test/helpers/fake-monobank.ts`
- [x] `test/fixtures/currency/` (`rates-ok.json`, `rates-unknown-code.json`, `rates-hostile-string.json`, `rates-wrong-shape.json`, `forbidden.html`, `forbidden-plain.txt`)
- [x] `test/e2e/rates.test.ts`
- [x] `scripts/generate-currencies.mjs`, `scripts/generate-mcc.mjs` and the generated `src/data/*.ts`
- [x] Update `test/unit/define-tool.test.ts` for the new `ToolDeps.rates`
- [x] No framework install needed

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Rates are readable in real Claude Desktop and Claude Code with no token | TOOL-01 | Real clients cannot be automated | Rebuild `dist/`, relaunch Desktop, ask "what is the dollar rate?". Check pairs, alpha codes and cache note. Optional: the live public endpoint is rate-friendly, so one call is fine |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 15s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** validated 2026-12-02 (209 tests green; manual Claude Desktop row remains Manual-Only: connect, initialize and tools/list verified in the Desktop log, in-chat reply not observed, accepted per 02-VERIFICATION.md disposition)
