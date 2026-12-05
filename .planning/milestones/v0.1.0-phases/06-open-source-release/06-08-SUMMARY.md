---
phase: 06-open-source-release
plan: 08
subsystem: release
tags: [release, npm, trusted-publishing, provenance, ghcr, public-repo, release-please]

requires:
  - phase: 06-open-source-release
    provides: "06-07 release candidate merged into master, v0.1.0 baseline release, repository still private"
provides:
  - "Repository public, private vulnerability reporting on, Actions tokens read-only with PR creation allowed"
  - "@bateikoed/monobank-mcp@0.1.0 on npm (manual publish, no provenance), proven by a 27-check registry smoke and a Claude Code handshake"
  - "npm trusted publisher bound to bateikoEd/monobank-mcp and release.yml, with publish allowed"
  - "@bateikoed/monobank-mcp@0.1.3 on npm latest with SLSA provenance, published by the release workflow with no stored npm token"
  - "ghcr.io/bateikoed/monobank-mcp tags 0.1.3, 0.1 and latest from the same release run"
affects: [06-09]

actuals:
  tokens: 2230
  tasks: 3
  commits: 0
plan_head_before: 18d3d8e8aa077f20df168acc25d2f50386dd50c7bd94db970bd6c5e30790d4b1
plan_head_after: 18d3d8e8aa077f20df168acc25d2f50386dd50c7bd94db970bd6c5e30790d4b1

tech-stack:
  added: []
  patterns:
    - "Registry smoke runs from a neutral directory, never from inside the repository"

key-files:
  created:
    - .planning/phases/06-open-source-release/06-08-SUMMARY.md
  modified:
    - test/unit/package-metadata.test.ts
    - .github/workflows/release.yml
    - test/unit/release-workflow.test.ts

key-decisions:
  - "Versions 0.1.1 and 0.1.2 were burned by two failed first-release attempts; the first real automated publish is 0.1.3 (the plan expected 0.1.1)"
  - "The two release-path bugs were fixed through ordinary fix PRs to master (#4, #6) while nothing had been published, each with a Release-As footer for the next patch"
  - "The trusted publisher's default permission (npm stage publish only) was edited in the npm UI to also allow npm publish"

requirements-completed: [PKG-01, PKG-04, PKG-05, PKG-07]

duration: 1 sitting (user-run steps and agent verification, 2026-12-05)
completed: 2026-12-05
status: complete
---

# Phase 6 Plan 08: Public repository, manual 0.1.0 and the first automated release Summary

**The repository is public, 0.1.0 was published by hand and proven from the registry, and after two failed attempts that burned 0.1.1 and 0.1.2 and two fix PRs, release run 47501674886 published @bateikoed/monobank-mcp@0.1.3 through npm trusted publishing with SLSA provenance and pushed the first GHCR image, with no npm token stored anywhere.**

Every fact below was verified on 2026-12-05. The plan text says 0.1.1 throughout; read it as 0.1.3 wherever it names the first automated release. Code changes made by this plan landed on master through pull requests (#2 to #7), not on the phase branch, so the phase branch has no code commits for it.

## Task 1: repository public and settings

The user ran the three commands. Verified read-only with `gh api` after the reply:

| Setting | Result |
|---|---|
| repository visibility | public (LICENSE readable anonymously on master) |
| private vulnerability reporting | enabled |
| Actions default workflow permissions | `read`, `can_approve_pull_request_reviews` true |

## Task 2: manual 0.1.0 publish and registry proof

### Publish

The first `npm publish --access public` failed with E403 because the npm account needed two-factor authentication. The user added a passkey and the second attempt succeeded. npm also created a stray `0.0.0-stage` version during this; it is not a release.

Published 0.1.0 has no provenance (a manual publish from a laptop cannot carry it, research Pitfall 9).

### Registry smoke

`npx --yes @bateikoed/monobank-mcp@0.1.0` fetched from the registry passed the Inspector smoke: 27 checks.

**Pitfall to remember:** run the registry smoke from a neutral directory (for example a fresh `mktemp -d`). Running `npx @bateikoed/monobank-mcp` inside this repository fails with `sh: monobank-mcp: command not found`, because the package name equals the local project's name. Treat it as a local-checkout artefact of running inside the repository, not as a defect in the published package.

### Claude Code handshake

The throwaway local-scope entry running the published package through npx was added, `claude mcp get` reported it Connected, and the entry was removed in the same command. No token was configured. This closes the Claude Code part of ROADMAP success criterion 1.

## Task 3: first automated release

### Trusted publisher

Attached in the npm UI for `bateikoEd/monobank-mcp`, workflow `release.yml`, no environment. Its default permission was only "npm stage publish"; the user edited it to also allow "npm publish" (research Pitfall 2 was real and applies to the UI path too).

### Release attempts

| Attempt | Release PR | Tag | Result |
|---|---|---|---|
| 1 | #3 (squash-merged; file-set gate printed "file set ok" before the merge) after the Release-As 0.1.1 empty commit PR #2 | v0.1.1 | `verify` failed: `test/unit/package-metadata.test.ts:149` required exactly one CHANGELOG version section, which the first real release PR no longer satisfies. Nothing published. |
| 2 | #5, after fix PR #4 (the test now requires only that the 0.1.0 seed is the oldest section; Release-As 0.1.2) | v0.1.2 | `verify` passed, `publish-npm` failed with exit 128: `npm publish release-artifact/*.tgz` was parsed as a git `owner/repo` shorthand. Nothing published. |
| 3 | #7 (squash-merged), after fix PR #6 (`./release-artifact/*.tgz` in `release.yml` and `release-workflow.test.ts`; Release-As 0.1.3) | v0.1.3 | run 47501674886: release-please, verify, publish-npm and publish-image all succeeded. |

The GitHub releases v0.1.1 and v0.1.2 are annotated "Never published to npm or GHCR, use 0.1.3 or later". The file-set gate result ("file set ok") is recorded for release PR #3 only; it is not separately recorded in this summary for #5 and #7.

### Registry results (verified 2026-12-05)

| Check | Result |
|---|---|
| `@bateikoed/monobank-mcp@0.1.3` on npm `latest` | yes |
| provenance attestation | present, predicate `https://slsa.dev/provenance/v1` |
| stored npm token | none; publish went through OIDC |
| GitHub release `v0.1.3` | present |
| GHCR `ghcr.io/bateikoed/monobank-mcp` tags | `0.1.3`, `0.1`, `latest` (made by the same run) |

ROADMAP success criterion 4 is met for the real publish path: merging a release-please PR published to npm through OIDC with no long-lived token.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] CHANGELOG guard test required exactly one version section**
- **Found during:** Task 3, attempt 1 (v0.1.1, `verify` job)
- **Issue:** `test/unit/package-metadata.test.ts:149` asserted exactly one CHANGELOG version section.
- **Fix:** relaxed to "the 0.1.0 seed is the oldest section" (PR #4, Release-As 0.1.2).
- **Files modified:** `test/unit/package-metadata.test.ts`
- **Commit:** merged to master through PR #4

**2. [Rule 1 - Bug] `npm publish` parsed the tarball glob as a git shorthand**
- **Found during:** Task 3, attempt 2 (v0.1.2, `publish-npm` job, exit 128)
- **Issue:** `npm publish release-artifact/*.tgz` expanded to `release-artifact/<name>.tgz`, which npm read as a GitHub `owner/repo` shorthand and tried to clone.
- **Fix:** `./release-artifact/*.tgz` in `.github/workflows/release.yml` and the matching expectation in `test/unit/release-workflow.test.ts` (PR #6, Release-As 0.1.3). D-10 stays unchanged: no setup-node registry input, no token variable.
- **Files modified:** `.github/workflows/release.yml`, `test/unit/release-workflow.test.ts`
- **Commit:** merged to master through PR #6

### Plan-level deviations

**3. Version numbers 0.1.1 and 0.1.2 were burned.** release-please had already tagged both before their publish steps failed, and a tag is never released twice. The plan's verify commands for 0.1.1 were therefore run for 0.1.3. The two GitHub releases stay, annotated as never published.

**4. [Process] npm account two-factor and stray version.** The first manual publish failed with E403 until a passkey was added; npm created an unwanted `0.0.0-stage` version as a side effect. Neither affects the published 0.1.x line.

**5. [Process] Trusted publisher default.** The UI default was "npm stage publish" only; it was edited to allow "npm publish" before the successful run.

## Threat Flags

None. No new network endpoints, auth paths or trust-boundary file access beyond the plan's own threat model (T-6-40 to T-6-52). T-6-44 is met (0.1.3 carries provenance; 0.1.0 is documented as having none).

## Known Stubs

None.

## Self-Check: PASSED

- This summary and its plan file exist under `.planning/phases/06-open-source-release/`: FOUND
- Phase branch HEAD at write time is 18d3d8e (06-07 close): FOUND
- Registry, release-run and GHCR facts were verified by the orchestrator on 2026-12-05; the agent re-verified none of them over the network.
