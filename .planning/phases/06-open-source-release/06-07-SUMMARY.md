---
phase: 06-open-source-release
plan: 07
subsystem: release
tags: [release, history-review, gitleaks, release-please-baseline, d-14]

requires:
  - phase: 06-open-source-release
    provides: "06-06 release automation (release-please, OIDC publish, GHCR image), 06-01..06-05 legal files, README, CHANGELOG, server.json, Dockerfile"
provides:
  - "Task 1 decisions and dispositions recorded"
  - "Dirty-tree dispositions applied and a clean working tree"
  - "Full local gate (including Docker) green on the release candidate"
affects: [06-08]

actuals:
  tokens: 1500
  tasks: 1
  commits: 3
plan_head_before: 11974b38ed3463687fabcc3d8479515997c1e690dade09f1635037c293b6b201
plan_head_after: 074a95c9faca1dd0a1bbbcb2a284811cf665d62a68dbe8050ee107b7f1e8aa0c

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
  - "History published as is (accept); the personal email in commit metadata was knowingly accepted by the user"
  - "The four planning files that contain the home-directory prefix are published without redaction"

requirements-completed: []

duration: partial
completed: 2026-12-03
status: partial
---

# Phase 6 Plan 07: Prepare history and land the release candidate (PARTIAL: stopped at a human checkpoint) Summary

**The agent-side work of 06-07 is done and green, but the plan is NOT complete: gitleaks is not installed and the install was blocked, so the history scan, the candidate record and the whole of Task 3 (user-run steps) are pending.**

Status: partial. The plan stops at a human-action checkpoint. `state.advance-plan` and the ROADMAP progress update were deliberately not run, because the plan is not finished. The continuation agent runs them after Task 3 verifies.

## Task 1 decision (answered by the user in this session)

- history: accept. Publish the history as it is. 225 commits carry the user's personal address, 1 carries the noreply address, no tags, remote branches are master and gsd/phase-1-walking-skeleton-and-handshake. The user knowingly accepted the personal email staying public in history.
- files:
  - `.planning/phases/01-walking-skeleton-and-handshake/01-RESEARCH.md`, `.planning/phases/01-walking-skeleton-and-handshake/SPIKE.md`, `.planning/phases/02-currency-rates-end-to-end/02-RESEARCH.md`, `.planning/phases/05-hardening-and-ci-gate/05-RESEARCH.md` contain the home-directory prefix: publish, no redaction, no removal.
  - No tracked file contains the commit email.
  - All other tracked `.claude` and `.planning` files: publish (default).
- worktree:
  - `.claude/CLAUDE.md`: commit (done, see below).
  - `.planning/config.json`: discard. Done earlier by the orchestrator (`git checkout -- .planning/config.json`, at the user's explicit instruction; its only change was a tooling-set `_auto_chain_active` flag). At the clean-tree check the file showed no diff, so no further revert was needed.
  - `.planning/state.json`: ignore (added to `.gitignore`).
- Because history is accept, the rewrite branch of Task 3 does not run: the filter-repo, force-push and old-run-deletion steps (2a to 2n) and the post-rewrite gate repetition are skipped by the user's choice.

## Task 2 progress (agent-runnable)

### Dispositions applied

| Disposition | Path | Commit |
|---|---|---|
| commit | `.claude/CLAUDE.md` | c476480 `chore(planning): commit .claude/CLAUDE.md before the public release` |
| ignore | `.planning/state.json` (added to `.gitignore`) | 074a95c `chore: ignore .planning/state.json` |

No redaction commit: history option is accept, so the home-path greps keep matching the four accepted planning files (`git grep -lF` with the home prefix lists exactly those four and nothing else; the acceptance check that expects exit 0 applies only to redact-tree and rewrite).

### Clean tree

`git status --porcelain` printed nothing after the two commits (the `.planning/config.json` flag was not re-set).

### Local gate (every command with `MONOBANK_TOKEN` unset)

| Check | Result |
|---|---|
| `npm ci` | pass (0 vulnerabilities) |
| typecheck | pass |
| lint | pass |
| format:check | pass |
| `npm test` | pass: 50 files, 1120 tests |
| build | pass |
| publint | "All good!" |
| `npm run smoke` | "smoke: passed (27 checks)" |
| `npm run pack-check` | "pack-check: passed (74 files packed, tools: get_client_info, get_currency_rates, get_net_worth, get_statement)" |
| `node scripts/container-check.mjs monobank-mcp:ci` | "container-check: passed (10 checks)" |
| `node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci` | "smoke: passed (27 checks)" |

### Other scans

- IBAN-shaped grep: no tracked line outside the SENTINEL fixtures.
- Remote branches: exactly master and gsd/phase-1-walking-skeleton-and-handshake.
- gitleaks: NOT RUN. `gitleaks` is not installed and the agent's `brew install gitleaks` was denied by the permission system. Not worked around. The user installs it (human step below) and runs the scan.

## Deviations from Plan

**1. [Rule 3 - Blocking] gitleaks cannot be installed by the agent**
- Found during: Task 2 step 5
- Issue: `brew install gitleaks` (authorised by the plan) was denied by the auto-mode permission classifier.
- Fix: none by the agent; the install and the scan are handed to the user as a human action, as a continuation prerequisite for Task 3.
- Files modified: none

**2. [Process] SUMMARY committed before the candidate record**
- The plan keeps the SUMMARY draft uncommitted until Task 3 verifies, but this run was instructed to commit the SUMMARY when stopping at a checkpoint. Committing it changes HEAD and its tree, so the candidate SHA, tree hash and notes files are written AFTER this commit, from the then-current HEAD. The SUMMARY cannot name its own commit id, so the authoritative candidate values live in the three temp-directory files below. Nothing may be committed between that record and Task 3.

## Candidate record

The release candidate is the HEAD commit that contains this SUMMARY (the commit after 074a95c). The candidate SHA, tree hash and release notes are written to the OS temp directory (outside the repository), and the checkpoint report gives their values and absolute paths:

- `monobank-mcp-v0.1.0-candidate.sha`
- `monobank-mcp-v0.1.0-candidate.tree`
- `monobank-mcp-v0.1.0-notes.md` (the body of the `## 0.1.0` section of CHANGELOG.md without the heading)

## Pending (human) work

1. Install gitleaks (`brew install gitleaks`) and run `gitleaks git --redact --no-banner --log-opts="--all" .`; expect no leaks. Required before step 4 of Task 3.
2. Task 3 steps 1, 3 to 8 (the rewrite step 2 is skipped): real-token history search, push the branch, tag-and-release v0.1.0 on the candidate after the same-tree check, open the PR, watch checks, merge with a merge commit, watch the release workflow. Repository stays private.
3. Continuation agent then records the candidate SHA and tree hash, the PR number, the ci and release run ids, runs the six verify commands, finalises this SUMMARY (`status: complete`), then runs `roadmap.update-plan-progress`, `state.advance-plan` (once) and the remaining state verbs.

## Threat Flags

None. No new network endpoints, auth paths or trust-boundary file access were added by this plan.

## Known Stubs

None.
