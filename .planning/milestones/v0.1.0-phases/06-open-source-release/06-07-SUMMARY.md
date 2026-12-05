---
phase: 06-open-source-release
plan: 07
subsystem: release
tags: [release, history-review, gitleaks, release-please-baseline, d-14]

requires:
  - phase: 06-open-source-release
    provides: "06-06 release automation (release-please, OIDC publish, GHCR image), 06-01..06-05 legal files, README, CHANGELOG, server.json, Dockerfile"
provides:
  - "History published as is (accept) with the decision recorded"
  - "Clean working tree and a green full local gate (including Docker) on the release candidate"
  - "Whole-history secret scan reviewed: 4 findings, all accepted as test or example false positives"
  - "v0.1.0 GitHub release (non-draft) on the gated candidate commit: release-please baseline"
  - "Phase branch merged into master with a merge commit (PR #1); release workflow ran and published nothing"
affects: [06-08]

actuals:
  tokens: 4000
  tasks: 3
  commits: 3
plan_head_before: 11974b38ed3463687fabcc3d8479515997c1e690dade09f1635037c293b6b201
plan_head_after: 35fca83966b4f8e26d5bb4119415494775a45d5acd77242e7ea752a82d3f5fb3

tech-stack:
  added: []
  patterns: []

key-files:
  created:
    - .planning/phases/06-open-source-release/06-07-SUMMARY.md
  modified:
    - .gitignore
    - .claude/CLAUDE.md

key-decisions:
  - "History published as is (accept); the personal email in commit metadata was knowingly accepted by the user, and the rewrite steps (2a to 2n) were skipped"
  - "The four planning files that contain the home-directory prefix are published without redaction"
  - "The four gitleaks findings are reviewed false positives (test canaries and a fake curl example); no allowlist file was committed because the plan forbade commits after the candidate record"

requirements-completed: [PKG-04, PKG-05]

duration: 2 sittings (agent pre-flight 2026-12-03, user-run release steps and verification 2026-12-05)
completed: 2026-12-05
status: complete
---

# Phase 6 Plan 07: Prepare history and land the release candidate Summary

**The gated release candidate (commit 35fca83, tree a16a0f9...) carries the v0.1.0 baseline release and is merged into master with a merge commit (PR #1); master CI and the release workflow are green, nothing was published, and the repository is still private.**

## Task 1 decision (answered by the user)

- history: accept. Publish the history as it is. 225 commits carry the user's personal address, 1 carries the noreply address, remote branches are master and gsd/phase-1-walking-skeleton-and-handshake. The user knowingly accepted the personal email staying public in history.
- files:
  - `.planning/phases/01-walking-skeleton-and-handshake/01-RESEARCH.md`, `.planning/phases/01-walking-skeleton-and-handshake/SPIKE.md`, `.planning/phases/02-currency-rates-end-to-end/02-RESEARCH.md`, `.planning/phases/05-hardening-and-ci-gate/05-RESEARCH.md` contain the home-directory prefix: publish, no redaction, no removal.
  - No tracked file contains the commit email.
  - All other tracked `.claude` and `.planning` files: publish (default).
- worktree:
  - `.claude/CLAUDE.md`: commit (done, c476480).
  - `.planning/config.json`: discard. Done earlier by the orchestrator at the user's explicit instruction (its only change was a tooling-set `_auto_chain_active` flag).
  - `.planning/state.json`: ignore (added to `.gitignore`, 074a95c).
- Because history is accept, the rewrite branch of Task 3 (filter-repo, force-push, old-run deletion, post-rewrite gate repetition) was skipped by the user's choice.

## Task 2: pre-flight (agent-run)

### Dispositions applied

| Disposition | Path | Commit |
|---|---|---|
| commit | `.claude/CLAUDE.md` | c476480 `chore(planning): commit .claude/CLAUDE.md before the public release` |
| ignore | `.planning/state.json` (added to `.gitignore`) | 074a95c `chore: ignore .planning/state.json` |

No redaction commit: history option is accept, so the home-path grep keeps matching exactly the four accepted planning files (the acceptance check that expects exit 0 applies only to redact-tree and rewrite).

### Local gate (every command with `MONOBANK_TOKEN` unset)

| Check | Result |
|---|---|
| `npm ci` | pass (0 vulnerabilities) |
| typecheck, lint, format:check | pass |
| `npm test` | pass: 50 files, 1120 tests |
| build | pass |
| publint | "All good!" |
| `npm run smoke` | "smoke: passed (27 checks)" |
| `npm run pack-check` | "pack-check: passed (74 files packed, tools: get_client_info, get_currency_rates, get_net_worth, get_statement)" |
| `node scripts/container-check.mjs monobank-mcp:ci` | "container-check: passed (10 checks)" |
| `node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci` | "smoke: passed (27 checks)" |

IBAN-shaped grep: no tracked line outside the SENTINEL fixtures. Remote branches: exactly master and the phase branch.

## Task 3: release steps (user-run) and verification

### Candidate record

- Candidate commit: `35fca83966b4f8e26d5bb4119415494775a45d5acd77242e7ea752a82d3f5fb3`
- Candidate tree: `a16a0f915342a92f822be1eb7537c053d9f3d49c6166b516c30149475d55a51d`
- The tree was verified identical to the recorded one before the push and before the release was created. The agent re-verified after the merge: `v0.1.0^{tree}` equals the recorded tree.
- Files in the OS temp directory (outside the repository): `monobank-mcp-v0.1.0-candidate.sha`, `monobank-mcp-v0.1.0-candidate.tree`, `monobank-mcp-v0.1.0-notes.md`.

### What happened

| Step | Result |
|---|---|
| 1. Real-token history search (user-run, `git log --all -p`) | "not found in history": the real token was never committed |
| 2. Rewrite | skipped (history: accept) |
| 3. Push | branch `gsd/phase-1-walking-skeleton-and-handshake` pushed |
| 4. Release | GitHub release `v0.1.0` (non-draft) created on the candidate commit |
| 5. PR | #1 https://github.com/bateikoEd/monobank-mcp/pull/1 |
| 6. PR checks | green: ci aggregate, container, test (node 22), test (node 24); PR run 47494617114, push run 47494632690 |
| 7. Merge | merge commit `2a9a7801fac6249546a01cc3926b453caf9b008bd7fedc1b0947d71892841b1c`; branch kept |
| 8. Release workflow | run 47494877043 on the merge commit: release-please success; verify, publish-npm and publish-image skipped; nothing published; no release PR opened |

Master CI on the merge commit: run 47494877014, success (container, test node 22, test node 24, ci).

### Gitleaks (8.30.1, installed by the user)

`gitleaks git --redact --no-banner --log-opts="--all"` scanned 221 commits and reported 4 findings. All four were reviewed and accepted as false positives:

| File | Line | What it is |
|---|---|---|
| `.planning/phases/05-hardening-and-ci-gate/05-03-SUMMARY.md` | 55 | canary-smoke test canary |
| `.planning/phases/05-hardening-and-ci-gate/05-03-PLAN.md` | 204 | canary-smoke test canary |
| `.planning/phases/02-currency-rates-end-to-end/02-VERIFICATION.md` | 72 | `canary_tok_9` test canary |
| `.planning/phases/03-token-tools-and-net-worth/03-LIVE-VERIFICATION.md` | 27 | fake `X-Token: invalid-token-for-check` curl example |

No gitleaks allowlist file was committed: the plan forbade commits after the candidate record. The agent re-ran the scan during verification and got the same 221 commits and 4 findings, so the history scan verify command exits non-zero by design and is satisfied by the reviewed dispositions above, not by a zero exit. If a zero exit is wanted in CI later, add a `.gitleaksignore` for these four fingerprints.

### Agent verification results (2026-12-05)

| Verify command | Result |
|---|---|
| `git fetch origin --tags --prune && git merge-base --is-ancestor v0.1.0 origin/master` | pass |
| `v0.1.0^{tree}` equals the recorded candidate tree | pass |
| gitleaks over all refs | 4 findings, all reviewed false positives (see above) |
| nine release files on `origin/master` (LICENSE, SECURITY.md, README.md, README.uk.md, CHANGELOG.md, server.json, Dockerfile, release-please-config.json, .release-please-manifest.json) | pass, none missing |
| release.yml and ci.yml latest master runs success, no open `autorelease: pending` PR | pass (ci.yml run was still in progress at first check, then completed success) |
| repository visibility is private | pass |

Acceptance: for accept the non-noreply identities stay in history (expected, accepted); the home-path grep still matches the four accepted planning files (expected).

## Deviations from Plan

**1. [Rule 3 - Blocking] gitleaks could not be installed by the agent**
- Found during: Task 2 step 5
- Issue: `brew install gitleaks` was denied by the permission system.
- Fix: the user installed gitleaks and ran the scan; the agent re-ran it for verification.
- Files modified: none

**2. [Process] SUMMARY committed before the candidate record**
- The plan keeps the SUMMARY draft uncommitted until Task 3 verifies, but the pre-flight run committed it when stopping at the checkpoint (35fca83). That commit is therefore the candidate; the candidate SHA, tree and notes were recorded from it. This final SUMMARY is committed on top of the candidate and is not part of the v0.1.0 tag.

**3. [Scope] Gitleaks verify command is not a zero exit**
- The plan's verify expects exit 0; the scan reports 4 reviewed false positives and no allowlist was committed. Recorded above as accepted.

## Threat Flags

None. No new network endpoints, auth paths or trust-boundary file access were added by this plan.

## Known Stubs

None.

## Self-Check: PASSED

- v0.1.0 tag commit 35fca83 is an ancestor of origin/master (2a9a780): FOUND
- Candidate commits c476480, 074a95c, 35fca83 on the phase branch: FOUND
- Recorded tree equals `v0.1.0^{tree}`: FOUND
