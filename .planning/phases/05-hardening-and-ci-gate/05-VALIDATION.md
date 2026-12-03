---
phase: "5"
slug: "hardening-and-ci-gate"
status: draft
nyquist_compliant: false
wave_0_complete: false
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
| **Estimated runtime** | ~10 seconds (baseline 920 tests) |

---

## Sampling Rate

- **After every task commit:** Run the touched test file, then `npm run typecheck && npm run lint && npm run format:check`
- **After every plan wave:** Run `npm test`; for script waves also `npm run build && npm run smoke && npm run pack-check`
- **Before `/gsd-verify-work`:** Full suite green on Node 26 and Node 22, plus a green `ci` check on both CI legs
- **Max feedback latency:** 30 seconds

---

## Per-Task Verification Map

| Requirement | Behavior | Test Type | Automated Command | File Exists | Status |
|-------------|----------|-----------|-------------------|-------------|--------|
| TEST-03 | Manifest covers every tool x scenario cell (covered or N/A with reason); tool list equals `expected-tools.json` | unit | `npx vitest run test/matrix/manifest.test.ts` | ❌ W0 | ⬜ pending |
| TEST-03 | Covered cells run through built `dist/index.js`; stdout JSON-RPC only; canary absent everywhere; content asserted | e2e | `npx vitest run test/e2e/matrix.test.ts` | ❌ W0 | ⬜ pending |
| TEST-04 | Inspector smoke: initialize, four tools with `readOnlyHint`, config error without token | script | `npm run build && npm run smoke` | ❌ W0 | ⬜ pending |
| PKG-02 | CI workflow valid, Prettier-clean, aggregate `ci` job | static | `npx prettier --check .github` | ❌ W0 | ⬜ pending |
| PKG-02 | Packed tarball policy, clean install, `npx --no monobank-mcp` handshake | script | `npm run build && npm run pack-check` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `test/matrix/expected-tools.json`
- [ ] `test/matrix/manifest.ts` and `manifest.test.ts`
- [ ] `test/e2e/matrix.test.ts`
- [ ] `scripts/smoke.mjs`, `scripts/pack-check.mjs`, `package.json` script changes
- [ ] `.github/workflows/ci.yml`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| `ci` check runs green on both Node legs on GitHub, aggregate fails when one leg fails | PKG-02 | Workflow cannot run locally; remote repo not confirmed | First push, inspect Actions; failing leg on a scratch branch |
| Branch protection requires `ci` on `master` | PKG-02 | Repository setting, not committable | GitHub settings |
| Negative controls (extra tool name, planted `.env`, deleted manifest cell) fail as expected | TEST-03, TEST-04, PKG-02 | Need network or mutation | Run once during execution, record in summary |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
