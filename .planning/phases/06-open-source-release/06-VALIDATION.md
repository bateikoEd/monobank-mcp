---
phase: "6"
slug: "open-source-release"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: true
wave_0_complete: false
created: "2026-12-03"
---

# Phase 6 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 (`npm test` runs `vitest run`; the global setup builds `dist` first; network is stubbed) |
| **Config file** | `vitest.config.ts` (include `test/**/*.test.ts`, 15 s test timeout) |
| **Quick run command** | `env -u MONOBANK_TOKEN npx vitest run test/unit/<touched file>.test.ts` |
| **Full suite command** | `env -u MONOBANK_TOKEN npm run typecheck && env -u MONOBANK_TOKEN npm run lint && env -u MONOBANK_TOKEN npm run format:check && env -u MONOBANK_TOKEN npm test && env -u MONOBANK_TOKEN npm run build && env -u MONOBANK_TOKEN npm run smoke && env -u MONOBANK_TOKEN npm run pack-check`, plus with Docker: `env -u MONOBANK_TOKEN node scripts/container-check.mjs monobank-mcp:ci && env -u MONOBANK_TOKEN node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci` |
| **Estimated runtime** | quick command under 10 seconds per unit file; full suite a few minutes (smoke, pack-check and the Docker build need the npm registry) |

---

## Sampling Rate

- **After every task commit:** Run the quick command for the test file the task touched (each new Phase 6 test is a text or JSON check that runs in seconds)
- **After every plan wave:** Run the full suite command; waves 3 and later also run the two Docker commands
- **Before `/gsd-verify-work`:** Full suite green, and every human-gated verification command from plans 06-07 to 06-09 recorded in their SUMMARY files
- **Max feedback latency:** 10 seconds for the quick command

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 6-01-01 | 01 | 1 | PKG-01, PKG-05 | T-6-01, T-6-04 | Late stderr is collected before the canary check; SERVER_VERSION is marker-managed | unit + e2e | `env -u MONOBANK_TOKEN npm run build && env -u MONOBANK_TOKEN npx vitest run test/unit/version-sync.test.ts test/unit/spawn-guard.test.ts test/e2e/stdio.test.ts test/e2e/matrix.test.ts` | ❌ W0 (version-sync.test.ts) | ⬜ pending |
| 6-01-02 | 01 | 1 | PKG-05 | T-6-03 | Empty expected list refused; SIGTERM leaves no process group or temp dir | script exit code | `node scripts/pack-check.mjs --expected <file holding []>` exits 1; SIGTERM run exits 143 with no `monobank-pack-check-*` dir | ✅ | ⬜ pending |
| 6-01-03 | 01 | 1 | PKG-05 | T-6-02 | No expression in run lines or run block scalars | unit | `env -u MONOBANK_TOKEN npx vitest run test/unit/workflow-guard.test.ts test/unit/ci-workflow.test.ts` | ❌ W0 (workflow-guard) | ⬜ pending |
| 6-02-01 | 02 | 2 | PKG-01 | T-6-07 | User confirms scope ownership before the name is baked in | checkpoint:decision | manual (blocking-human) | n/a | ⬜ pending |
| 6-02-02 | 02 | 2 | PKG-04, PKG-06 | T-6-05, T-6-06 | LICENSE holder is not an email; tarball admits only policy paths | unit + integration | `env -u MONOBANK_TOKEN npx vitest run test/unit/package-metadata.test.ts` then `env -u MONOBANK_TOKEN npm run build && env -u MONOBANK_TOKEN node scripts/pack-check.mjs` | ❌ W0 (package-metadata) | ⬜ pending |
| 6-02-03 | 02 | 2 | PKG-04 | T-6-05, T-6-08 | SECURITY.md uses private vulnerability reporting, no email | unit + integration | same two commands as 6-02-02 | ❌ W0 | ⬜ pending |
| 6-03-01 | 03 | 3 | PKG-01 | T-6-09, T-6-12 | repository.url exact; versions agree; no private flag | unit + integration | `env -u MONOBANK_TOKEN npx vitest run test/unit/package-metadata.test.ts test/unit/version-sync.test.ts` then publint and pack-check | ❌ W0 | ⬜ pending |
| 6-03-02 | 03 | 3 | PKG-06 | T-6-10, T-6-11 | Only MONOBANK_TOKEN declared, isSecret in both packages; name equals mcpName | unit + script | `env -u MONOBANK_TOKEN npx vitest run test/unit/server-json.test.ts` and `node scripts/sync-server-json.mjs --check` | ❌ W0 (server-json) | ⬜ pending |
| 6-04-01 | 04 | 3 | PKG-07 | T-6-16, T-6-18 | Clean stdout over docker run -i --rm; token-bearing override refused | integration (Docker) | `docker build -t monobank-mcp:ci . && env -u MONOBANK_TOKEN node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci` | ❌ W0 (smoke override) | ⬜ pending |
| 6-04-02 | 04 | 3 | PKG-07 | T-6-13, T-6-14, T-6-15 | No token in any layer (canary build argument); non-root; allowlist context | unit + integration (Docker) | `env -u MONOBANK_TOKEN npx vitest run test/unit/dockerfile.test.ts` and `env -u MONOBANK_TOKEN node scripts/container-check.mjs monobank-mcp:ci` | ❌ W0 (dockerfile, container-check) | ⬜ pending |
| 6-04-03 | 04 | 3 | PKG-07 | T-6-19 | Container job read-only, no push; ci needs it | unit | `env -u MONOBANK_TOKEN npx vitest run test/unit/ci-workflow.test.ts test/unit/workflow-guard.test.ts` | ✅ (after 6-01-03) | ⬜ pending |
| 6-05-01 | 05 | 3 | PKG-03, PKG-07 | T-6-20, T-6-21, T-6-23, T-6-25 | No token value in args, no TTY flag, pins inside markers | unit + integration | `env -u MONOBANK_TOKEN npx vitest run test/unit/readme.test.ts` then pack-check | ❌ W0 (readme) | ⬜ pending |
| 6-05-02 | 05 | 3 | PKG-03 | T-6-22 | Ukrainian code blocks byte-identical and ASCII | unit | `env -u MONOBANK_TOKEN npx vitest run test/unit/readme.test.ts` | ❌ W0 | ⬜ pending |
| 6-06-01 | 06 | 4 | PKG-05 | T-6-34 | User chooses the release-PR CI mechanism | checkpoint:decision | manual (blocking-human) | n/a | ⬜ pending |
| 6-06-02 | 06 | 4 | PKG-05 | T-6-26, T-6-28 | Simulated bump reaches every version file; SHA pins | unit | `env -u MONOBANK_TOKEN npx vitest run test/unit/release-config.test.ts test/unit/release-workflow.test.ts` | ❌ W0 (release-config, release-workflow) | ⬜ pending |
| 6-06-03 | 06 | 4 | PKG-05, PKG-07 | T-6-27, T-6-29, T-6-30, T-6-31, T-6-32 | id-token only in publish-npm, packages only in publish-image; no npm token; no cache | unit | `env -u MONOBANK_TOKEN npx vitest run test/unit/release-workflow.test.ts test/unit/release-config.test.ts test/unit/ci-workflow.test.ts` | ❌ W0 | ⬜ pending |
| 6-07-01 | 07 | 5 | PKG-04 | T-6-36, T-6-50 | User decides the history handling and gives a disposition for every D-14 review finding and every uncommitted path (review output shown first) | checkpoint:decision | manual (blocking-human) | n/a | ⬜ pending |
| 6-07-02 | 07 | 5 | PKG-04, PKG-05 | T-6-35, T-6-50 | Dispositions applied; clean working tree; whole-history secret scan clean; full gate green; candidate SHA and tree hash recorded | integration | clean-tree check `git status --porcelain` (SUMMARY draft and STATE.md excluded) is empty, full suite command, `gitleaks git --redact --no-banner --log-opts="--all" .`, candidate-file check against HEAD | ✅ | ⬜ pending |
| 6-07-03 | 07 | 5 | PKG-05 | T-6-37, T-6-38, T-6-39 | v0.1.0 baseline in master's history; the tagged tree is the gated tree (also on the rewrite path); repository still private | human-action + read-only verify | `git merge-base --is-ancestor v0.1.0 origin/master`, `git rev-parse 'v0.1.0^{tree}'` equals the recorded tree, gitleaks rerun, and the gh run and visibility checks | n/a | ⬜ pending |
| 6-08-01 | 08 | 6 | PKG-04 | T-6-43 | Public; private vulnerability reporting on; read-only workflow tokens | human-action + gh api | `gh api repos/bateikoEd/monobank-mcp --jq .visibility` and the two settings checks | n/a | ⬜ pending |
| 6-08-02 | 08 | 6 | PKG-01, PKG-04 | T-6-40, T-6-41, T-6-51 | Registry package matches the verified tarball; a Claude client (Claude Code) completes the handshake with the published bin (ROADMAP SC1) | human-action + registry smoke + Claude Code handshake | `env -u MONOBANK_TOKEN node scripts/smoke.mjs -- npx --yes @bateikoed/monobank-mcp@0.1.0`, `npm view` checks, and a throwaway token-free local-scope `claude mcp add` in a temp directory whose `claude mcp get` must report Connected, removed in the same command | n/a | ⬜ pending |
| 6-08-03 | 08 | 6 | PKG-05, PKG-07 | T-6-42, T-6-44, T-6-52 | Release PR changes exactly the eight version-bearing files (checked before merge); OIDC publish with provenance; no stored npm token | human-action + gh pr view + npm view | user-run `gh pr view <n> --json files` comparison before the merge, re-checked by the agent on the merged PR; `npm view @bateikoed/monobank-mcp@0.1.1 dist.attestations.provenance.predicateType` and the release run job check | n/a | ⬜ pending |
| 6-09-01 | 09 | 7 | PKG-05 | T-6-47 | User decides on the OIDC result or fallback | checkpoint:decision | manual (blocking-human) | n/a | ⬜ pending |
| 6-09-02 | 09 | 7 | PKG-06, PKG-07 | T-6-45, T-6-46, T-6-49 | Published image passes container-check and smoke; registry listing | human-action + Docker | `env -u MONOBANK_TOKEN node scripts/container-check.mjs ghcr.io/bateikoed/monobank-mcp:0.1.1 --no-build` and the registry search | n/a | ⬜ pending |
| 6-09-03 | 09 | 7 | PKG-05 | T-6-48 | master requires ci; enforce_admins matches the 06-06 option | human-action + gh api | `gh api repos/bateikoEd/monobank-mcp/branches/master/protection/required_status_checks --jq '[.checks[].context] \| join(",")'` and the enforce_admins command that derives the expected value from the 06-06 SUMMARY and exits non-zero on a mismatch | n/a | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

Each new file is created by the task that first needs it (the tests are fast text or JSON checks, so no separate Wave 0 plan is needed):

- [ ] `test/unit/version-sync.test.ts` (06-01 Task 1): SERVER_VERSION marker and version agreement
- [ ] `test/helpers/workflow-guard.ts` and `test/unit/workflow-guard.test.ts` (06-01 Task 3): the scanner that WR-04, ci.yml and release.yml guards share
- [ ] `test/unit/package-metadata.test.ts` (06-02 Task 2, extended in 06-02 Task 3 and 06-03 Task 1): PKG-01, PKG-04
- [ ] `test/unit/server-json.test.ts` and `scripts/sync-server-json.mjs` (06-03 Task 2): PKG-06
- [ ] `test/unit/dockerfile.test.ts`, `scripts/container-check.mjs` and the `smoke.mjs` override (06-04 Tasks 1 and 2): PKG-07
- [ ] `test/unit/readme.test.ts` (06-05 Task 1): PKG-03, D-02 snippet guard
- [ ] `test/unit/release-config.test.ts` and `test/unit/release-workflow.test.ts` (06-06 Task 2): PKG-05
- No framework install: vitest and Node built-ins only (no YAML or schema library).

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| History handling, D-14 review dispositions, secret scan sign-off and the real-token history search | PKG-04 | The search must read the token from the dot-env file, which agents may never touch; rewrite and force-push are one-way; what becomes public is the user's call | 06-07 Tasks 1 and 3; the agent then verifies with the clean-tree check, gitleaks (rerun after a rewrite), the tree-identity check, and identity and path gates |
| Merge to master with the v0.1.0 baseline | PKG-05 | Push, release creation and merge use the user's GitHub credentials | 06-07 Task 3; verified with `git merge-base --is-ancestor v0.1.0 origin/master` |
| Repository visibility, private vulnerability reporting, Actions workflow permissions | PKG-04 | Repository settings, admin only, not committable | 06-08 Task 1; verified with `gh api` |
| Manual 0.1.0 npm publish | PKG-01 | npm credentials with 2FA (D-09) | 06-08 Task 2; verified with `npm view` and the registry smoke |
| Trusted publisher attach and the first release-PR merge | PKG-05 | npm account action with a 2-day expiry; merge rights | 06-08 Task 3; verified with the release run's job results and the provenance attestation |
| OIDC outcome decision and optional fallback | PKG-05 | Deviating from D-10 needs the user's choice | 06-09 Task 1 |
| GHCR package public and the MCP Registry publish | PKG-06, PKG-07 | Package setting in the GitHub UI; registry login by GitHub device flow | 06-09 Task 2; verified by anonymous pull, container-check, smoke and the registry search |
| Branch protection requiring ci | PKG-05 (D-15) | Repository setting | 06-09 Task 3; verified with `gh api` |
| Claude Desktop setup from the README with Docker and npx | PKG-03, PKG-07 | Claude Desktop's GUI launch environment cannot be driven by the agent | Harvested human check in 06-05 Task 1, run after 06-09. ROADMAP SC1's Claude-client handshake does not wait for it: it is gated by the agent-run Claude Code check in 06-08 Task 2 |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies (decision checkpoints have no runnable command; every human-action checkpoint carries agent-run verify commands)
- [x] Sampling continuity: no 3 consecutive tasks without automated verify (the longest run is one decision checkpoint between automated tasks)
- [x] Wave 0 covers all MISSING references (each new test file is created by the task that uses it)
- [x] No watch-mode flags
- [x] Feedback latency under 10 s for the quick command
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** {pending / approved YYYY-MM-DD}
