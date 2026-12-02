---
phase: "3"
slug: "client-info-and-net-worth"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-02"
---

# Phase 3 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. Source: `03-RESEARCH.md` § Validation Architecture. Quick command: `npx vitest run test/unit`. Full: `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`. Sampling: quick after every task commit, full after every wave, full plus `npm run smoke` before verification.

---

## Validation Architecture (from research)

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5.1.2 (+ `@vitest/coverage-v8` 5.1.2) |
| Config file | `vitest.config.ts` (exists; `globalSetup` builds `dist/` once; `setupFiles` installs the no-network guard) |
| Quick run command | `npx vitest run test/unit` |
| Full suite command | `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build` |
| Baseline | 15 test files, 209 tests, all green, about 3 s |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| TOOL-02 | Accounts and jars output, per-currency grouping, credit own funds, cashback as given, hostile title, dropped caveat | unit | `npx vitest run test/unit/get-client-info.test.ts` | ❌ Wave 0 |
| TOOL-02 | Real server returns client info over stdio with a token; absent without token; `tools/list` shows both tools with `readOnlyHint` and described fields | e2e | `npx vitest run test/e2e/client-info.test.ts test/e2e/stdio.test.ts` | ❌ Wave 0 (client-info), ✅ stdio (to update) |
| TOOL-05 | Net worth fixture total 94923.27, `includeJars`, cross-rate fallback, not-converted, rates unavailable is non-error, UAH-only makes no rates call | unit | `npx vitest run test/unit/net-worth.test.ts` | ❌ Wave 0 |
| TOOL-05 | No request to any statement path during `get_net_worth`; one client-info and one currency request | e2e | `npx vitest run test/e2e/net-worth.test.ts` | ❌ Wave 0 (plan 03-04) |
| NORM-01 | `formatMinor` and `formatAmount` tables, exponent 0/2/3, negatives, null exponents, no float operators in money source | unit | `npx vitest run test/unit/money.test.ts` | ❌ Wave 0 (plan 03-03) |
| NORM-01 | `decimalOf`, `formatDecimal`, `convertMinor` tables, tie rounding, 200-case property loop, no float operators in conversion source | unit | `npx vitest run test/unit/decimal.test.ts` | ❌ Wave 0 (plan 03-04) |
| NORM-01 | Float, non-integer and above-2^53 amounts are rejected by the schema; withdrawn/unknown exponent shows minor only | unit | `npx vitest run test/unit/client-info-schema.test.ts test/unit/get-client-info.test.ts` | ❌ Wave 0 |
| NORM-04 | No cross-currency total in `get_client_info`; conversion only in net worth and labelled | unit | `npx vitest run test/unit/get-client-info.test.ts test/unit/net-worth.test.ts` | ❌ Wave 0 |
| RELI-01 | Limiter 59.999 s / 60 s, failed-attempt stamping, cooldown, backwards clock, per-bucket | unit | `npx vitest run test/unit/rate-limiter.test.ts` | ❌ Wave 0 |
| RELI-01 | Cache TTL, in-flight dedup shared by both tools, stale matrix, sticky auth, shared IP block, 429 cooldown | unit | `npx vitest run test/unit/client-info.test.ts` | ❌ Wave 0 |
| RELI-01 | Fail-fast with `retryAfterSeconds` end to end (503 then second call, upstream hit once) | e2e | `npx vitest run test/e2e/client-info-limits.test.ts -t "fail fast"` | ❌ Wave 0 (plan 03-05) |
| RELI-01 | `AuthError` and local `RateLimitedError` texts static; 403 JSON vs non-JSON; 401; 429 | unit | `npx vitest run test/unit/http.test.ts test/unit/errors.test.ts` | ✅ (extend) |
| SEC-02 | Sentinels for iban, maskedPan, sendId, clientId, name, webHookUrl, permissions, managedClients tin never appear in parse result or any output | unit | `npx vitest run test/unit/client-info-schema.test.ts test/unit/get-client-info.test.ts` | ❌ Wave 0 |
| SEC-02 | Same sentinels absent from the stdio result, stderr and raw stdout | e2e | `npx vitest run test/e2e/client-info.test.ts -t "PII"` | ❌ Wave 0 (plan 03-01) |
| D-01/D-22 | `x-token` equals the canary on client-info, absent on `/bank/currency`; canary on no channel on success and failure paths; client `JSON.stringify`/`inspect` clean | unit + e2e | `npx vitest run test/unit/client-info.test.ts test/unit/http.test.ts test/e2e/client-info.test.ts test/e2e/client-info-limits.test.ts test/e2e/net-worth.test.ts test/e2e/stdio.test.ts` | ❌ Wave 0 / ✅ (update) (plans 03-01, 03-04, 03-05) |
| F-9 | Harness guard: `runRawSession` and `createServerTransport` refuse a token without a loopback base URL (token alone, token with remote https refused; token with loopback, no token allowed); no e2e file spawns the server itself | unit | `npx vitest run test/unit/spawn-guard.test.ts` | ❌ Wave 0 (plan 03-01) |
| D-02/D-03 | Base URL allow-list (26 cases), credentials rejected, token sanity, startup exit 1; host-only warning | unit + e2e | `npx vitest run test/unit/config.test.ts test/e2e/startup.test.ts test/e2e/client-info.test.ts` | ✅ (extend) / ❌ Wave 0 (plans 03-02, 03-01) |
| D-17 | `sanitizeText` | unit | `npx vitest run test/unit/text.test.ts` | ❌ Wave 0 |
| D-23 | Rate bounds and `formatRate(1e30)`, `(1e-13)` | unit | `npx vitest run test/unit/rates.test.ts test/unit/schemas.test.ts` | ✅ (extend) |
| D-24 | Generator validates and escapes; committed `src/data/currencies.ts` still satisfies the invariants test | unit | `npx vitest run test/unit/currency.test.ts` plus `node scripts/generate-currencies.mjs` with the downloaded ISO lists reproducing the committed file (manual, lists are not committed) | ✅ |
| D-25 | Instructions and descriptions carry the documented-limit wording | e2e | `npx vitest run test/e2e/stdio.test.ts -t instructions` | ✅ (extend) |
| Regression | Phase 1 and 2 behaviour (handshake, purity, rates e2e, canary) | all | `npm test` | ✅ |

### Sampling Rate
- **Per task commit:** `npx vitest run test/unit` plus `npm run typecheck`
- **Per wave merge:** the full suite command
- **Phase gate:** full suite green and `npm run smoke` green before `/gsd-verify-work`; max feedback latency 15 s

### Wave 0 Gaps
- [ ] `test/unit/{money,text,rate-limiter,client-info-schema,client-info,get-client-info,net-worth,decimal,spawn-guard}.test.ts` (spawn-guard: plan 03-01, the F-9 harness guard and the source scan over `test/e2e`)
- [ ] `test/e2e/{client-info,client-info-limits,net-worth,startup}.test.ts` (separate files so the wave-2 plans never share a test file)
- [ ] `test/fixtures/client-info/*` (list above)
- [ ] `test/helpers/fake-monobank.ts` route support and `requestsTo`; `test/helpers/` `childEnv` helper that refuses a token without a base URL; `readClientInfoFixture`
- [ ] Updates to `test/e2e/stdio.test.ts`, `test/unit/define-tool.test.ts` (new `ToolDeps` member), `errors.test.ts`, `http.test.ts`, `config.test.ts`, `rates.test.ts`
- [ ] Framework install: none (vitest already present)


---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Real client info, credit-card `balance` semantics, real 429 and 403 bodies, shared-versus-per-endpoint 60 s limit | TOOL-02, RELI-01 | Needs the user's own Monobank token, never available to agents | Optional spike (D-29): one `get_client_info` call with a real token in the user's own client, never looped. Record findings in the Phase 3 verification note |
| Rates and client info readable in real Claude Desktop and Claude Code | TOOL-02, TOOL-05 | Real clients cannot be automated | Rebuild `dist/`, relaunch, ask "what are my balances?" with and without a token |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
