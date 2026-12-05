---
phase: 06-open-source-release
reviewed: 2026-12-05T00:00:00Z
depth: standard
files_reviewed: 33
files_reviewed_list:
  - Dockerfile
  - .dockerignore
  - .github/workflows/ci.yml
  - .github/workflows/release.yml
  - .gitignore
  - .prettierignore
  - .release-please-manifest.json
  - CHANGELOG.md
  - LICENSE
  - README.md
  - README.uk.md
  - SECURITY.md
  - package.json
  - release-please-config.json
  - scripts/container-check.mjs
  - scripts/pack-check.mjs
  - scripts/package-policy.mjs
  - scripts/smoke.mjs
  - scripts/sync-server-json.mjs
  - server.json
  - src/server.ts
  - test/helpers/spawn.ts
  - test/helpers/workflow-guard.ts
  - test/unit/ci-workflow.test.ts
  - test/unit/dockerfile.test.ts
  - test/unit/package-metadata.test.ts
  - test/unit/readme.test.ts
  - test/unit/release-config.test.ts
  - test/unit/release-workflow.test.ts
  - test/unit/server-json.test.ts
  - test/unit/spawn-guard.test.ts
  - test/unit/version-sync.test.ts
  - test/unit/workflow-guard.test.ts
findings:
  critical: 1
  warning: 9
  info: 5
  total: 15
  necessity: 0
status: issues_found
---

# Phase 6: Code Review Report

**Reviewed:** 2026-12-05
**Depth:** standard
**Files Reviewed:** 33
**Status:** issues_found

## Summary

Phase 6 is well hardened on the points the brief singled out. Token handling is sound: no build ARG or ENV, an allowlist `.dockerignore`, scripts that spawn children with a PATH and HOME only environment, and a canary build argument check. `release.yml` keeps `id-token: write` on one job that has no checkout and no install, pins every action to a full SHA, allowlists workflow expressions by key and keeps all expressions out of `run` code. The Dockerfile uses exec form, runs as `node` (uid 1000), and leaves no CMD. I found no token leak into layers, argv, logs or published files.

The weaknesses are all in the release path, which is the same area where the two publish bugs escaped (the CHANGELOG shows 0.1.1 to 0.1.3 were each burned by a release-path defect). The shape of the problem is the same: the exact release-time artifacts and commands are asserted as strings but never executed before the irreversible step. The most serious is that the tarball that is published (with provenance) is packed after unpinned third-party code has run in the workspace, and is never itself inspected, installed or dry-run.

No Necessity findings. No external reviewer evidence or structural findings were supplied.

## Critical Issues

### CR-01: The tarball published with provenance is packed after third-party code runs, and is never verified itself

**File:** `.github/workflows/release.yml:57-86` (and `scripts/pack-check.mjs:243-259`)
**Issue:** In the `verify` job the order is `npm ci` (lifecycle scripts enabled) -> test -> build -> `npx --yes publint@^0.3.25` -> `npm run smoke` (which runs `npx --yes @modelcontextprotocol/inspector@^2`) -> pack-check -> container build -> and only then `npm pack` and upload (lines 78-86). `publint` and the Inspector are unpinned ranges resolved fresh at release time, and they run with write access to the same workspace that `dist/` lives in. A compromised release of either, or of any devDependency install script, can modify `dist/` before the final `npm pack`. That tarball is then published by `publish-npm` with a valid provenance attestation for this workflow. The comments (lines 35-37 and 90-92) say the publish job runs only "the tarball verified above", but that is not true: the pack-check step packs and checks its own, different tarball in a temp directory (`pack-check.mjs:245`), and the artifact that actually ships is produced afterwards and never inspected, installed, handshaked or checked against `package-policy.mjs`. Not holding credentials in `verify` does not protect the integrity of what it produces.
**Fix:** Pack immediately after `npm run build`, before any `npx --yes` tool, and verify that exact file:
```yaml
      - name: Build
        run: npm run build
      - name: Pack the tarball to publish
        run: |
          mkdir release-artifact
          npm pack --pack-destination release-artifact
      # ...then publint, smoke, pack-check, container checks...
      - name: Upload the tarball
```
Give `pack-check.mjs` a `--tarball <path>` option so it policy-checks, installs and handshakes the artifact that is uploaded (instead of packing a second one), and print its sha256 in verify and again in publish-npm to prove nothing changed in between. Pin `publint` and the Inspector to exact versions, and run `npm ci --ignore-scripts` in verify (dev tooling needs no install scripts; the Docker build already does this). Update `VERIFY_STEPS` in `release-workflow.test.ts` to match the new order.

## Warnings

### WR-01: The tag and GitHub Release are created before the verify gate, so every release-path failure burns a version

**File:** `.github/workflows/release.yml:17-40`
**Issue:** `release-please` creates the tag and the GitHub Release in the same run; `verify` only starts afterwards. Release PRs are opened with the default `GITHUB_TOKEN`, so the `ci` workflow never runs on them (the test comment at `release-workflow.test.ts:280` confirms "admin-merge"), which means the version bump commit is first tested after it is already tagged. If verify or publish fails, the tag exists, the Release exists, and npm has nothing. A full re-run re-executes `release-please`, which finds the release already created, so `release_created` is `false` and `verify` is skipped: there is no in-workflow recovery. Re-running only failed jobs fails once the one-day artifact (`retention-days: 1`, line 88) expires. The CHANGELOG already shows this happening twice (0.1.1 -> 0.1.2 -> 0.1.3).
**Fix:** Either run the CI gate on the release PR (use a PAT or GitHub App token for release-please so `pull_request` workflows fire, and make `ci` a required check), or create the release as a draft (`"draft": true` in `release-please-config.json`) and publish it only after npm and the image succeed. At minimum raise `retention-days` to a few days and document the manual recovery (`npm publish` of the retained tarball, `docker buildx` push).

### WR-02: The exact publish command is never exercised before it runs for real

**File:** `.github/workflows/release.yml:124-125`, `test/unit/release-workflow.test.ts:94,215-218`
**Issue:** The unprefixed-tarball-path bug escaped because the publish argument was only ever checked as a string. The test still does exactly that (`occurrences(workflow, 'npm publish --provenance --access public ./release-artifact/*.tgz')`). Nothing runs `npm publish` against the tarball in verify, so a bad argument form, a missing `files` entry, a `publishConfig` problem or a name/version collision first shows up in the irreversible step. Provenance and OIDC cannot be dry-run, but the argument parsing and tarball resolution can.
**Fix:** Add to `verify`, after the artifact is packed:
```yaml
      - name: Dry-run the publish
        run: npm publish --dry-run --access public ./release-artifact/*.tgz
```
(without `--provenance`). Also add `npm view @bateikoed/monobank-mcp@<version>` expecting "not found" so a re-published version fails early with a clear message.

### WR-03: Published bits come from `github.sha`, not from the release commit or tag, and nothing ties them together

**File:** `.github/workflows/release.yml:12-14,46-48,138-141`
**Issue:** `verify` and `publish-image` check out the default ref, which is the SHA of the push that triggered the run. `release-please` can create the release for an earlier merge commit (the action releases the merged release PR's commit). With `concurrency: group: release, cancel-in-progress: false`, GitHub keeps only one pending run per group and cancels older pending ones, so if the run for the release-PR merge is queued behind another run and a third push arrives, the merge run is cancelled and the third run later reports `release_created == 'true'` for a release whose tag points at the earlier commit. The tarball and image would then be built from a newer commit than the tag `vX.Y.Z` while carrying that version. No step asserts that the checked-out `package.json` version equals the released version or that HEAD equals the tag.
**Fix:** Expose `tag_name` and `sha` as job outputs of `release-please`, check out `ref: ${{ needs.release-please.outputs.sha }}` (add the expression to `EXPRESSION_RULES` under key `ref`), and add a verify step that compares `package.json` version with the tag passed through `env:`.

### WR-04: The production image resolves runtime dependencies without the lockfile

**File:** `Dockerfile:19-21`
**Issue:** The build stage uses `npm ci` (lockfile) but the final stage runs `npm install --prefix /app ... /out/*.tgz`. A packed tarball carries no `package-lock.json`, so `@modelcontextprotocol/server ^2.4.0`, `zod ^4.6.7` and every transitive dependency are resolved fresh from the registry at image build time. The tests and the Inspector smoke ran against the lockfile versions, so the shipped image can contain versions nobody tested, and a newly published malicious transitive version lands directly in a container that is handed a financial-data token. `container-check` (in verify) and `publish-image` also build at different moments, so the verified and published images can differ in dependencies.
**Fix:** Install from the lockfile in the final stage, for example copy `package.json` and `package-lock.json` into `/app`, run `npm ci --omit=dev --ignore-scripts`, then `npm install --no-save --ignore-scripts --omit=dev --no-deps /out/*.tgz` (or extract the tarball into `node_modules/@bateikoed/monobank-mcp`). `dockerfile.test.ts` currently asserts the `npm install ... --omit=dev` shape and will need updating.

### WR-05: The pushed multi-arch image is never verified, and it is not the image that was checked

**File:** `.github/workflows/release.yml:74-77,165-175`, `scripts/container-check.mjs:154-156`
**Issue:** `verify` builds one amd64 image tagged `monobank-mcp:ci` and checks it. `publish-image` then rebuilds from scratch for `linux/amd64,linux/arm64` (the arm64 final stage runs `npm install` under QEMU) and pushes to `latest`, the minor tag and the version tag with no check afterwards. `container-check.mjs` already has a `--no-build` mode "for example the published one", but no workflow uses it. A broken arm64 image, a wrong label, or a root user in the pushed image would ship and move `:latest` with no failing gate.
**Fix:** Build and push to a staging tag (or `load` the amd64 image and push only after checks), then run `node scripts/container-check.mjs ghcr.io/bateikoed/monobank-mcp:$VERSION --no-build` and `node scripts/smoke.mjs -- docker run -i --rm ghcr.io/bateikoed/monobank-mcp:$VERSION` (and the arm64 variant with `--platform linux/arm64`) before promoting `latest` and the minor tag.

### WR-06: README states a false security guarantee about `docker inspect`

**File:** `README.md:81`, `README.uk.md:81`
**Issue:** "Docker copies the value from the environment ... so the token never appears in the arguments, in the process list or in `docker inspect`." `docker run -e MONOBANK_TOKEN` copies the value into the container's configured environment, and `docker inspect <container>` (while the container runs) lists it under `Config.Env` with its value. The statement is true for argv and `ps`, false for `docker inspect`. This is the one document users read to decide how to handle a financial-data token, and `container-check` only inspects the image, not a running container, so no test catches it.
**Fix:** Reword in both READMEs, for example: "so the token never appears in the arguments or the process list. While the container runs, anyone who can run `docker inspect` on your machine can read it from the container environment, which is the same exposure as reading your Claude Desktop config." Keep `readme.test.ts` as is; add an assertion that the sentence does not claim `docker inspect` is safe.

### WR-07: The only mechanism that keeps the OCI tag in `server.json` current is unwired and untested

**File:** `scripts/sync-server-json.mjs:1-143`, `test/unit/server-json.test.ts:48-49,91-93`, `release-please-config.json:12-13`
**Issue:** release-please bumps the two plain version fields but cannot bump the tag inside `ghcr.io/bateikoed/monobank-mcp:<version>`. The only fix is a manual run of `sync-server-json.mjs` before a manual `mcp-publisher publish`. The script is not in `package.json` scripts, not run in CI or in the release workflow, and has no test (the only mention outside the script is a comment in `server-json.test.ts`). `OCI_IDENTIFIER` in that test accepts any semver, so after every release the repository is in an undetected inconsistent state until someone remembers (the history already contains a `chore(registry): sync server.json image tag` commit). `mcp-publisher publish` is also manual, so the registry listing can lag the image.
**Fix:** Add `"sync-server-json": "node scripts/sync-server-json.mjs"` and run `--check` in `verify` (after the release commit, so it fails fast if the tag lags), or avoid the problem by pointing the OCI identifier at the version through a release-please `generic`/`json` entry that can express it (or by using the `latest` tag the test already allows). Add a unit test that runs the script with `--file` against a fixture for both `--check` and write modes.

### WR-08: `.gitignore` does not cover `.env.*` files in a repo whose whole purpose is handling a token

**File:** `.gitignore:153-154`
**Issue:** Only `.env` and `.envrc` are ignored. A developer who keeps a real `MONOBANK_TOKEN` in `.env.local`, `.env.test` or `.env.development` (common conventions, and the scripts explicitly tell people to run with the token unset) would see those files as untracked and committable. The npm tarball and the image are protected by `files`, `package-policy.mjs` and the allowlist `.dockerignore`, but git history is not.
**Fix:**
```gitignore
.env
.env.*
!.env.example
.npmrc
```

### WR-09: SHA-pinned actions have no update mechanism, and `ci.yml` uses mutable tags

**File:** `.github/workflows/ci.yml:25,29,59,63`, `.github/workflows/release.yml:30,47,51,83,103,109,143,145,147,166`
**Issue:** There is no `.github/dependabot.yml` (the project's own stack notes call for Dependabot on npm and github-actions). Every action in `release.yml` is frozen at a SHA and will never be refreshed, so security fixes to `setup-node`, `docker/*` or `release-please-action` will not arrive. `ci.yml`, which runs on `push` and on `pull_request` and also installs unpinned `npx --yes publint@^0.3.25` and the Inspector, pins `actions/checkout@v7` and `actions/setup-node@v7` by mutable tag, and `ci-workflow.test.ts:174-175` pins the tags as the required state. The two workflows therefore have inconsistent supply-chain postures.
**Fix:** Add a `dependabot.yml` for `npm` and `github-actions` (group dev dependencies, leave `@modelcontextprotocol/*` and `zod` ungrouped). Pin `ci.yml` actions to SHAs with version comments and change the ci guard to the same regex the release guard uses.

## Info

### IN-01: Base image is a moving tag and the test enforces it

**File:** `Dockerfile:2,12`, `test/unit/dockerfile.test.ts:47-49`
**Issue:** Both stages use `node:22-alpine` with no digest, and the test asserts the exact `FROM` strings, so adding a digest would fail the suite. Two builds on different days produce different base layers, including the verified image versus the published image.
**Fix:** Pin `node:22-alpine@sha256:...` (let Dependabot's docker ecosystem refresh it) and relax the test to match the `node:22-alpine` prefix plus an optional digest.

### IN-02: Image has no provenance or signature, `latest` is mutable, and the npm publish job has no `environment`

**File:** `.github/workflows/release.yml:93-101,174-175`, `README.md:71`
**Issue:** The npm package gets provenance but the image is pushed with `provenance: false` and `sbom: false` and is unsigned, while the README tells Docker users to run the mutable `:latest`. `publish-npm` mints an OIDC token with no `environment:` gate, so any workflow change that reaches `master` can publish.
**Fix:** Enable build provenance (or `actions/attest-build-provenance`) for the image, document a version-pinned image reference, and bind the npm trusted publisher to a protected `environment` with a required reviewer.

### IN-03: Tag computation is wrong for pre-release versions and `latest` is always moved

**File:** `.github/workflows/release.yml:155-162`
**Issue:** `MINOR=${VERSION%.*}` turns `1.0.0-rc.1` into `1.0.0-rc`, and `latest` is pushed unconditionally, so a hotfix release of an older line or a pre-release would move `latest`. Not reachable today (release-please emits plain versions) but the guard in `release-workflow.test.ts` pins this exact snippet.
**Fix:** Derive the minor with a regex and skip `latest` and the minor tag when the version contains `-`.

### IN-04: Script child environments drop Docker client configuration

**File:** `scripts/container-check.mjs:55-57`, `scripts/smoke.mjs:141`
**Issue:** `childEnv()` passes only `PATH` and `HOME`. This is the right default for token safety, but it also drops `DOCKER_HOST`, `DOCKER_CONTEXT` and `DOCKER_CONFIG`, so the scripts fail on Colima, rootless Docker or remote contexts with a confusing "docker is not available".
**Fix:** Pass through an explicit allowlist (`DOCKER_HOST`, `DOCKER_CONTEXT`, `DOCKER_CONFIG`, `XDG_RUNTIME_DIR`) and keep refusing the Monobank variables.

### IN-05: Several release tests re-implement the tool they guard or pin incidental text

**File:** `test/unit/release-config.test.ts:61-101`, `test/unit/package-metadata.test.ts:148-150`, `test/unit/release-workflow.test.ts:157-158`
**Issue:** This is the same class of brittleness that let the earlier bugs through. The bump simulation is a hand-written copy of release-please's generic and JSON updaters, so it passes when its assumptions drift from the real tool (regex, indentation, trailing newline). `versionHeadings.at(-1) === '## 0.1.0'` pins the seed section forever and will fail the day the old changelog is trimmed. `occurrences(workflow, 'id-token: write') === 1` and `'packages: write'` also count comments and would fail on a harmless explanatory comment.
**Fix:** Prefer one real end-to-end rehearsal (`npx release-please` in dry-run or a throwaway fork) recorded in the phase notes, and match permissions through the scanned `jobs[...].permissions` maps (already available) instead of raw substring counts.

---

_Reviewed: 2026-12-05_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
