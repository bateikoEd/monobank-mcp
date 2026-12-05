---
phase: 06-open-source-release
plan: 09
subsystem: release
tags: [release, ghcr, mcp-registry, branch-protection, server-json, claude-desktop]

requires:
  - phase: 06-open-source-release
    provides: "06-08 public repository, npm 0.1.3 with provenance, first GHCR image, trusted publisher"
provides:
  - "OIDC decision recorded: release.yml kept as D-10 wrote it, plus the ./ tarball path fix"
  - "ghcr.io/bateikoed/monobank-mcp public, multi-arch, container-check and 27-check smoke passed on the published image"
  - "server.json on master synced to 0.1.3 (PR #8, merge commit 41db39d)"
  - "io.github.bateikoEd/monobank-mcp@0.1.3 listed in the official MCP Registry with npm and OCI packages"
  - "Branch protection on master requiring ci (Phase 5 override closed)"
  - "Claude Desktop real check passed against the local build and the published package (Desktop spike closed)"
affects: []

actuals:
  tokens: 1870
  tasks: 3
  commits: 0
plan_head_before: b70212577a9f85c63a007d7fd6b3711ae3dc6efbd7c2d980fad1948868907e29
plan_head_after: b70212577a9f85c63a007d7fd6b3711ae3dc6efbd7c2d980fad1948868907e29

tech-stack:
  added: []
  patterns: []

key-files:
  created:
    - .planning/phases/06-open-source-release/06-09-SUMMARY.md
  modified:
    - server.json

key-decisions:
  - "Task 1 resolved as published: release.yml stays as D-10 wrote it (no registry-url fallback); the only workflow change is the ./release-artifact/*.tgz path fix shipped in 06-08"
  - "Branch protection uses enforce_admins false because 06-06 chose admin-merge (release PRs never get a ci result)"
  - "Registry publishing from CI stays deferred (D-19); the listing was published manually with mcp-publisher"

requirements-completed: [PKG-05, PKG-06, PKG-07]

duration: 1 sitting (user-run steps and agent verification, 2026-12-05)
completed: 2026-12-05
status: complete
---

# Phase 6 Plan 09: OIDC decision, public image, MCP Registry listing and branch protection Summary

**The OIDC publish needed no registry-url fallback, the GHCR image is public and multi-arch and passes container-check and the 27-check smoke, `io.github.bateikoEd/monobank-mcp@0.1.3` is listed in the official MCP Registry with npm and OCI packages, and master now requires `ci`, closing the Phase 5 branch-protection override.**

Every fact below was verified on 2026-12-05. The plan text says 0.1.1 or 0.1.2 throughout; read it as 0.1.3 (see 06-08). The code change in this plan (server.json) landed on master through PR #8, not on the phase branch.

## Task 1 decision (answered by the user)

Option: **published** (keep release.yml unchanged). Evidence: in release run 47501674886 (06-08) publish-npm succeeded through OIDC with no setup-node registry input and no token variable, and `@bateikoed/monobank-mcp@0.1.3` carries a SLSA provenance attestation (`https://slsa.dev/provenance/v1`). D-10 holds as written. The only workflow edit in the phase after 06-06 is the `./release-artifact/*.tgz` path fix (06-08 PR #6), which is a bug fix and not the registry-url fallback. The fallback branch, the worktree and the guard-test change were not needed.

## Task 2: public image, server.json sync and registry listing

### Published image (anonymous)

| Check | Result |
|---|---|
| image | `ghcr.io/bateikoed/monobank-mcp`, tags `0.1.3`, `0.1`, `latest`, pullable anonymously (the package was already public) |
| platforms | linux/amd64 and linux/arm64 |
| index digest | `sha256:4e8f96a0b5c970831c7f2f2beb5ac93c5926920f78e45576ab14b039a9d975d2` |
| `node scripts/container-check.mjs ghcr.io/bateikoed/monobank-mcp:0.1.3 --no-build` | passed (9 checks, 1 skipped) |
| `node scripts/smoke.mjs -- docker run -i --rm ghcr.io/bateikoed/monobank-mcp:0.1.3` | passed (27 checks) |

ROADMAP success criterion 6 is met against the published image.

### server.json sync

release-please bumped the plain version fields but not the image tag, so the image tag was synced to 0.1.3 on a branch cut from master with `node scripts/sync-server-json.mjs`, staged by explicit path (`server.json` only). PR #8, merge commit `41db39d`. After the merge, `server.json` on master names 0.1.3 in `version`, the npm entry and the OCI identifier tag.

### MCP Registry listing

- mcp-publisher 1.8.21; `mcp-publisher validate` ok.
- The user logged in with the GitHub device flow as `bateikoEd` and ran `mcp-publisher publish`; it succeeded for `io.github.bateikoEd/monobank-mcp@0.1.3`.
- The registry search endpoint returns the name, version 0.1.3, the npm package and the OCI package.
- The user logged out of mcp-publisher afterwards.

ROADMAP success criterion 5 is met.

## Task 3: branch protection

Applied on master through `gh api` and verified afterwards:

| Setting | Value |
|---|---|
| required status check | `ci` only |
| strict (require up to date) | false |
| required pull request reviews | none |
| push restrictions | none |
| `enforce_admins` | false |

release-PR CI option: admin-merge (from the `release-PR CI option:` line in 06-06-SUMMARY.md, which already contains it, so 06-06 needed no edit). The pairing is correct: admin-merge requires `enforce_admins` false because release PRs are created with the default `GITHUB_TOKEN` and never get a `ci` result. The Phase 5 branch-protection override (05-VERIFICATION) is closed.

## Harvested end-of-phase check: Claude Desktop

The real Claude Desktop check passed twice: first against the local build, then against the published package `@bateikoed/monobank-mcp@0.1.3` started through npx. The user received a USD/UAH answer through the tools. The Claude Desktop spike is therefore closed (the `serveStdio` handshake risk flagged in the stack notes is retired for Desktop).

## Deviations from Plan

**1. Version numbers.** The plan names 0.1.1 (or 0.1.2 after the fallback). The published version is 0.1.3 because 0.1.1 and 0.1.2 were burned by two failed first-release attempts (06-08). Every verify command was run for 0.1.3.

**2. GHCR visibility step was already satisfied.** The plan's Task 2 step 1 makes the package public; the package was already public, so no change was needed.

**3. [Process] Verify command counts.** container-check on the published image reported 9 checks and 1 skipped (the local-image run in 06-07 reported 10).

No auto-fixed bugs in this plan.

## Auth gates

The `mcp-publisher login github` device flow and the branch-protection `gh api` write are user steps by design (D-19, D-15), not failures.

## Phase-level closure

All six ROADMAP success criteria have evidence: 1 (Claude Code Connected and Claude Desktop answer with the published bin, 06-08/06-09), 2 (README, 06-05), 3 (legal files shipped through the tarball policy, 06-02 and 06-08), 4 (OIDC publish with provenance, 06-08), 5 (registry listing, this plan), 6 (public image, this plan).

## Threat Flags

None. T-6-45 to T-6-49 are met by the checks above: the listing was verified anonymously, the published image passed container-check and smoke, no token path was added to release.yml (T-6-47 not triggered), and `ci` is now required on master (T-6-48).

## Known Stubs

None.

## Self-Check: PASSED

- This summary exists under `.planning/phases/06-open-source-release/`: FOUND
- 06-08 summary commit b702125 on the phase branch: FOUND
- `release-PR CI option: admin-merge` line in 06-06-SUMMARY.md: FOUND
- Registry, image, protection and Desktop facts were verified by the orchestrator and the user on 2026-12-05; the agent re-verified none of them over the network.
