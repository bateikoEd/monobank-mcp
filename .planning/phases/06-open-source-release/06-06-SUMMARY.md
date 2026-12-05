---
phase: 06-open-source-release
plan: 06
subsystem: release
tags: [release-please, github-actions, npm-oidc, ghcr, provenance, workflow-guard]

requires:
  - phase: 06-open-source-release
    provides: 06-01 scanWorkflow helper; 06-03 version markers in src/server.ts and server.json; 06-04 container-check and smoke override; 06-05 README marker blocks
provides:
  - release-please manifest config for the root package (v-prefixed tags, extra-files for the source version, both READMEs and server.json)
  - .release-please-manifest.json at the package.json version
  - release.yml with release-please, verify, publish-npm and publish-image jobs, each with least privilege
  - release-config.test.ts, which simulates the generic and JSON updaters and checks one version across every file
  - release-workflow.test.ts, the release.yml guard on scanWorkflow
affects: [06-07 first remote runs, 06-08 first automated release and npm trusted publisher, 06-09 branch protection]

requirements-completed: [PKG-05, PKG-07]

actuals:
  tokens: 7500
  tasks: 3
  commits: 2
plan_head_before: 7afe2b3c116ec0de1a41ab6d5e042fe013125ecea78a92901e9679d18c5b13c6
plan_head_after: 69f22cc3cb51ddbabb5d31766ee367990c555d99484e39409d7e905ae338686e

tech-stack:
  added: []
  patterns:
    - "In-memory simulation of release-please updaters, so a version bump is proven by npm test without running release-please"
    - "Per-job permission map compared exactly, and each write scope confined to one job"
    - "Publish job with no checkout or install: it only publishes a tarball verified in a read-only job"

key-files:
  created:
    - release-please-config.json
    - .release-please-manifest.json
    - .github/workflows/release.yml
    - test/unit/release-config.test.ts
    - test/unit/release-workflow.test.ts
  modified: []

key-decisions:
  - "Release PRs use the default GITHUB_TOKEN and are merged by the repository admin (user choice at Task 1); the verify job still gates publishing."
  - "The packed tarball is built and verified in the read-only verify job and published from an artifact, so no dependency code runs in the job that can mint an npm OIDC token."
  - "publish-image waits for publish-npm, so the image never appears for a version npm rejected."

patterns-established:
  - "jobText in the release guard drops comment lines, because the scanner's job slice also holds the comment above the next job"

duration: 12min
completed: 2026-12-03
status: complete
---

# Phase 6 Plan 06: Release automation Summary

**release-please in manifest mode bumps the source version, both READMEs and server.json, and a release.yml with a read-only verify gate, an OIDC-only npm publish of the verified tarball with provenance and a multi-arch GHCR push is locked by a SHA-pin and permission guard test.**

## Task 1 decision (blocking checkpoint, answered by the user)

release-PR CI option: admin-merge

What Tasks 2 and 3 changed because of it: release-please uses the default `GITHUB_TOKEN`, so the `rp` step has no `token:` input, no GitHub App step and no PAT, and no new secret or repository variable is created. `ci.yml` and its guard are unchanged (no manual trigger added). Release PRs show `ci` as pending and are merged by the repository admin, so branch protection in 06-09 must keep `enforce_admins` false. Publishing stays gated: when a release PR is merged, the `verify` job reruns the full gate on the merged commit before either publish job runs. The guard test asserts the choice: no `token:`, `app-id:` or `private-key:` input in the release-please job, no `vars.`, and `secrets.GITHUB_TOKEN` appears exactly once (the GHCR login `password:`).

## Accomplishments

- Task 2 (tracer): `release-please-config.json` (release-type node, `include-component-in-tag` false, `bump-minor-pre-major` true, five extra-files), `.release-please-manifest.json` (`{".": "0.1.0"}`, equal to package.json), and `release.yml` with the top-level block and the release-please job. `release-config.test.ts` reads every version from the files (never pins 0.1.0) and checks that package.json, the lockfile root and `packages[""]`, the SERVER_VERSION marker line, every README marker block, server.json `$.version` and `$.packages[0].version` (the npm entry) and the first CHANGELOG heading agree. `simulateBump` applies the generic and JSON updater semantics to in-memory copies with 9.9.9: every extra-file changes, the SERVER_VERSION line is the only changed line of src/server.ts, every README pin becomes `@9.9.9` with no line outside a marker block changed, server.json changes only its two plain versions and the OCI identifier is untouched, and server.json is byte-stable under re-serialisation.
- Task 3: `verify` (needs release-please, `if` on `release_created`, contents read) reruns npm ci, typecheck, lint, format:check, test, build, publint, smoke, pack-check, container-check, the container smoke, then packs and uploads `npm-tarball`. `publish-npm` (contents read, id-token write) has no checkout, install, `npm run` or `npx`, no cache and no registry input, asserts npm 11.5.1 or newer through a Node one-liner and runs `npm publish --provenance --access public release-artifact/*.tgz`. `publish-image` (contents read, packages write; needs verify and publish-npm) sets up QEMU and Buildx, logs in to GHCR with the built-in token, computes `X.Y.Z`, `X.Y` and `latest` from package.json in a shell step and pushes linux/amd64 and linux/arm64 to the lowercase `ghcr.io/bateikoed/monobank-mcp` with `provenance: false` and `sbom: false`. `release-workflow.test.ts` compares `JOB_PERMISSIONS` exactly, confines each write scope to one job, checks the job graph, the verify, publish-npm and publish-image step order, SHA pins with version comments, forbidden literals and the per-key expression allowlist.
- Pins: every `uses:` is a full SHA with a version comment. All nine SHAs (checkout v7.0.1, setup-node v7.1.0, release-please-action v5.0.0, login-action v4.8.0, setup-buildx-action v4.4.1, build-push-action v7.4.0, setup-qemu-action v4.4.0, upload-artifact v7.0.2, download-artifact v8.0.2) were resolved with read-only `gh api` calls, by SHA and by tag, and all matched. `create-github-app-token` was not used (the app-token option was not chosen), so its SHA was not checked.
- The two shell snippets that cannot run in Actions here were run locally: the npm version assertion exits 0 on npm 11.20.0 (and the comparison returns false for 11.4.9), and the tag step wrote `version=0.1.0` and the three tags to a scratch output file.

## Negative controls (Task 3, reverted)

The finished release.yml and test were staged first. (1) `id-token: write` added to the verify job: the guard failed in two tests (exact job permissions, write-scope confinement). (2) A run step echoing the ref expression added to publish-image: the guard failed in two tests (no expression in run code, expression allowlist). After each, `git checkout -- .github/workflows/release.yml` restored the staged file and `git diff --exit-code .github/workflows/release.yml` exited 0.

## Expected file set of every release-please release PR

06-08 Task 3 asserts this against the real PR before it is merged. It is the Node strategy's files plus the extra-files, eight paths in total (identical to the plan's expectation, so the 06-08 comparison string needs no change):

.release-please-manifest.json, CHANGELOG.md, README.md, README.uk.md, package-lock.json, package.json, server.json, src/server.ts

## Task Commits

1. Task 1 (checkpoint:decision): no commit; the user's answer is recorded above.
2. Task 2 (tracer): `65e7231` feat(06-06): add release-please config, manifest and release-please job
3. Task 3: `69f22cc` feat(06-06): add verify, OIDC npm publish and GHCR image publish jobs

## Deviations from Plan

### Auto-fixed issues

**1. [Rule 1 - Bug] `npm pack --pack-destination` does not create the directory**
- **Found during:** Task 3, while checking the pack step locally
- **Issue:** `npm pack --pack-destination release-artifact` exits with ENOENT when the directory does not exist, so the verify job would have failed at the pack step.
- **Fix:** the step is a `run: |` block with `mkdir release-artifact` followed by the pack command; the guard asserts both lines.
- **Files modified:** .github/workflows/release.yml, test/unit/release-workflow.test.ts
- **Commit:** 69f22cc

**2. [Rule 3 - Blocking] Guard helper counted comment lines**
- **Found during:** Task 3
- **Issue:** the scanner's job slice includes the comment above the next job, so the "no publint in other jobs" assertion matched a comment in the neighbouring job.
- **Fix:** `jobText` in release-workflow.test.ts drops comment lines. No scanner change.
- **Commit:** 69f22cc

**Total deviations:** 2 auto-fixed. **Impact:** none on scope.

Notes: acceptance grep 2 of Task 2 (`grep -c '"jsonpath": "$.packages\[0\].version"'`) prints 0 on macOS BSD grep because it treats the `$` in a basic pattern differently; `grep -F -c` with the same text prints 1, and the config text is as specified. The earlier Task 2 test line "no `secrets.` anywhere" was relaxed in Task 3 to "exactly one, `secrets.GITHUB_TOKEN`, in publish-image", because the GHCR login needs it.

## Authentication Gates

None. Nothing was published, pushed or changed in GitHub settings; only read-only `gh api` calls were made.

## Known Stubs

None.

## Threat Flags

None beyond the plan's threat register (T-6-26 to T-6-32 mitigations are asserted by release-workflow.test.ts; T-6-33 accepted; T-6-34 does not apply because no PAT or App key is used).

## Open items for later plans (all user-gated, none done here)

- 06-08: enable the repository setting "Allow GitHub Actions to create and approve pull requests"; attach the npm trusted publisher for `release.yml` with `npm publish` allowed, only when a release PR is ready to merge (first publish must happen within 2 days); set the GHCR package public after its first push.
- 06-09: branch protection with `enforce_admins` false (from the option line above).
- If the first OIDC publish fails because the setup-node registry input is absent, 06-09 Task 1 decides the fallback (research Assumption A1).

## Verification

Token unset throughout. Typecheck, lint, format:check, `npm test` (50 files, 1120 tests), build, `npm run smoke` (27 checks) and `npm run pack-check` (74 files) passed after the last commit. The Task 3 acceptance greps print 1, 1, 2, 1, 1, 2 as specified, and `git diff --exit-code .github/workflows/release.yml` exits 0. GitHub Actions cannot run locally; the workflow's first real runs are in 06-07 and 06-08.

## Self-Check: PASSED

Files release-please-config.json, .release-please-manifest.json, .github/workflows/release.yml, test/unit/release-config.test.ts, test/unit/release-workflow.test.ts exist; commits 65e7231 and 69f22cc are ancestors of HEAD.
