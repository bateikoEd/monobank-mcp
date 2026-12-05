---
phase: "5"
slug: "hardening-and-ci-gate"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-03"
---

# Phase 5 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. Derived from `05-RESEARCH.md` § Validation Architecture.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 |
| **Config file** | `vitest.config.ts` (globalSetup builds `dist/`, no-network setup file) |
| **Quick run command** | `npx vitest run test/matrix test/e2e/matrix.test.ts` |
| **Full suite command** | `npm test` |
| **Estimated runtime** | ~10 seconds (997 tests, 42 files) |

---

## Sampling Rate

- **After every task commit:** Run the touched test file, then `npm run typecheck && npm run lint && npm run format:check`
- **After every plan wave:** Run `npm test`; for script waves also `npm run build && npm run smoke && npm run pack-check`
- **Before `/gsd-verify-work`:** Full suite green locally, plus a green `ci` check on both CI legs
- **Max feedback latency:** 30 seconds

---

## Per-Task Verification Map

| Requirement | Behavior | Test Type | Automated Command | File Exists | Status |
|-------------|----------|-----------|-------------------|-------------|--------|
| TEST-03 | Manifest covers every tool x scenario cell (covered or N/A with reason); tool list equals `expected-tools.json` | unit | `npx vitest run test/matrix/manifest.test.ts` | ✅ | ✅ green |
| TEST-03 | Covered cells run through built `dist/index.js`; stdout JSON-RPC only; canary absent everywhere; content asserted | e2e | `npx vitest run test/e2e/matrix.test.ts` | ✅ | ✅ green |
| TEST-04 | Inspector smoke: initialize, four tools with `readOnlyHint`, config error without token | script | `npm run build && npm run smoke` | ✅ | ✅ green |
| PKG-02 | CI workflow valid, Prettier-clean, aggregate `ci` job | static | `npx prettier --check .github` | ✅ | ✅ green |
| PKG-02 | Packed tarball policy, clean install, `npx --no monobank-mcp` handshake | script | `npm run build && npm run pack-check` | ✅ | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `test/matrix/expected-tools.json`
- [x] `test/matrix/manifest.ts` and `manifest.test.ts`
- [x] `test/e2e/matrix.test.ts`
- [x] `scripts/smoke.mjs`, `scripts/pack-check.mjs`, `package.json` script changes
- [x] `.github/workflows/ci.yml`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| `ci` check runs green on both Node legs on GitHub, aggregate fails when one leg fails | PKG-02 | Workflow cannot run locally | DONE 2026-12-03: run 47117263771 green on Node 22 and 24; scratch-branch failing test turned both legs and `ci` red (see 05-UAT.md tests 4 and 5) |
| Branch protection requires `ci` on `master` | PKG-02 | Repository setting, not committable; GitHub refuses it on a private repo on the free plan (HTTP 403) | OPEN, deferred to Phase 6: enable in GitHub settings once the repo is public |
| Negative controls (extra tool name, planted `.env`, deleted manifest cell) fail as expected | TEST-03, TEST-04, PKG-02 | Need mutation | DONE during execution, recorded in 05-04-SUMMARY.md and 05-05-SUMMARY.md |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 30s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** validated 2026-12-03

## Validation Audit 2026-12-03

| Metric | Count |
|---|---|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |
