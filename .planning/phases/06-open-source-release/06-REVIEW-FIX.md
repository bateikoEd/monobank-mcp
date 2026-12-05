---
phase: 06-open-source-release
fixed_at: 2026-12-05T18:50:00Z
review_path: .planning/phases/06-open-source-release/06-REVIEW.md
iteration: 1
findings_in_scope: 10
fixed: 10
skipped: 0
status: all_fixed
---

# Phase 6: Code Review Fix Report

**Fixed at:** 2026-12-05
**Source review:** `.planning/phases/06-open-source-release/06-REVIEW.md`
**Iteration:** 1
**Branch:** `fix/phase6-review-findings` (edited and committed in the main checkout at the caller's request, so no
isolated worktree and no recovery sentinel were created; nothing was pushed, tagged, released or merged)

**Summary:**

- Findings in scope: 10 (CR-01, WR-01 to WR-09). Info findings IN-01 to IN-05 were out of scope as instructed.
- Fixed: 10 (WR-01 and WR-07 are partial by design, see below)
- Skipped: 0

None of the `release.yml` changes has run on a GitHub runner yet. Each release-path change is backed by a test that
extracts the real `run` script from the workflow and executes it (bash -e, like a runner), or runs the real script, but
the first real release after this branch merges is still the first end-to-end run. Watch it.

## Fixed Issues

### CR-01: The tarball published with provenance is packed after third-party code runs, and is never verified itself

**Status:** fixed: requires human verification (release-path logic)
**Files modified:** `scripts/pack-check.mjs`, `scripts/smoke.mjs`, `.github/workflows/release.yml`,
`test/unit/pack-check.test.ts`, `test/unit/release-workflow.test.ts`, `test/helpers/run-script.ts`,
`test/helpers/workflow-steps.ts`
**Commits:** `2d182f3` (pack-check), `07a493c` (workflow)
**Applied fix:**

- `pack-check.mjs` has `--tarball <path>`: it policy-checks, installs and handshakes that exact file instead of packing a
  second one, never modifies it and prints its sha256. It does not need `dist/` when a tarball is named.
- `verify` now packs right after `npm run build`, before publint, the Inspector, pack-check or any repository script.
  Every later check and the artifact upload use that one file (`./release-artifact/*.tgz`).
- `verify` exports the tarball sha256 as a job output; `publish-npm` re-computes it on the downloaded file and refuses
  any other bytes (also refuses an empty digest or two tarballs).
- publint is pinned to `0.3.25` and the Inspector to `2.17.0` (exactly, in `smoke.mjs`; the CLAUDE.md note about
  `@^2` is now stale).
- `npm ci --ignore-scripts` in `verify`. Justified by running it: in a clean copy of HEAD, `npm ci --ignore-scripts`
  followed by typecheck, lint, test and build all passed, so no install script is needed.
- Tests: `pack-check.test.ts` runs the real script offline against crafted tarballs. `release-workflow.test.ts` runs the
  real pack step (one tarball, correct sha256, fails when the directory is not empty) and the real digest check (passes
  for the right digest, fails for a wrong or empty digest, a modified file and a second tarball), and asserts the order
  invariant (pack before every `npx`, script or smoke step), exact pins and `--ignore-scripts`.

### WR-01: The tag and GitHub Release are created before the verify gate, so every release-path failure burns a version

**Status:** fixed in part (mitigation only); structural fix recorded as a follow-up
**Files modified:** `.github/workflows/release.yml`, `test/unit/release-workflow.test.ts`
**Commit:** `07a493c`
**Applied fix:** artifact retention raised from 1 to 7 days (test asserts it), and the header of `release.yml` now
documents exactly what recovery works: re-running failed jobs of the same run works for `publish-npm`, `publish-image`,
`verify-image` and `promote-image` while the artifact lives; a failed `verify` spends the version (delete tag and Release,
fix, release again). No manual trigger was added: the workflow guard forbids one and the trusted publisher is bound to
this file's trigger set (D-10).
**Follow-up (not done on purpose):** to stop a failed verify burning a version, either run CI on the release PR (needs a PAT
or GitHub App token for release-please so `pull_request` workflows fire) or make the Release a draft
(`"draft": true`) that a last job publishes. Both change the release-please setup and the secrets model, which is a
decision for the owner and should not be made inside a review fix.

### WR-02: The exact publish command is never exercised before it runs for real

**Status:** fixed: requires human verification
**Files modified:** `.github/workflows/release.yml`, `test/unit/release-workflow.test.ts`
**Commit:** `07a493c`
**Applied fix:** `verify` runs `npm publish --dry-run --access public ./release-artifact/*.tgz` after pack-check. I ran this
form against the real registry from a scratch directory: it reaches the registry and fails with "You cannot publish over the
previously published versions: 0.1.3", so it also catches a taken version, and the unprefixed form fails (the 0.1.1 to
0.1.3 bug). Tests assert the dry-run, pack-check and real publish use the same path expression (`./release-artifact/*.tgz`)
and execute `npm install --dry-run --offline` with that expression against a real tarball, plus a control that the same
path without `./` fails. The review's separate `npm view` check was not added: the dry-run already rejects a published
version, with a clear message.

### WR-03: Published bits come from `github.sha`, not from the release commit or tag

**Status:** fixed: requires human verification
**Files modified:** `.github/workflows/release.yml`, `test/unit/release-workflow.test.ts`
**Commit:** `07a493c`
**Applied fix:** `release-please` exposes `tag_name` and `sha` (both exist as outputs of the pinned action; I read its
source at the pinned SHA). `verify` and `publish-image` (and `verify-image`) check out
`ref: needs.release-please.outputs.sha`, and `verify` and `publish-image` run an identical "Check the release commit" step
that requires a non-empty tag, `v<package.json version>` equal to the tag, and `git rev-parse HEAD` equal to the release
sha. The step passes values through `env:` only. The test runs this real script in a temporary git repository for both
jobs: it passes only when all three agree and fails for a wrong or empty tag, a wrong or empty sha, and a tag without `v`.
The workflow expression allowlist was extended key by key.

### WR-04: The production image resolves runtime dependencies without the lockfile

**Status:** fixed
**Files modified:** `Dockerfile`, `scripts/container-check.mjs`, `test/unit/dockerfile.test.ts`
**Commit:** `aea5d71`
**Applied fix:** the final stage copies `package.json` and `package-lock.json`, runs
`npm ci --omit=dev --ignore-scripts`, then unpacks the packed tarball from the bind mount with `tar -xzf` into
`node_modules/@bateikoed/monobank-mcp` (no resolving install, no tarball in any layer). `container-check` gained a check that
every installed runtime package is exactly the lockfile version and that none is missing or extra. I proved it can fail by
building an image with `zod` edited to 4.0.0 (it failed with "zod is 4.0.0, the lockfile has 4.6.7"). Note the old image
also passes today because the registry versions currently equal the lockfile; the new check protects the future.
`dockerfile.test.ts` asserts the new shape (copy of both files, `npm ci --omit=dev --ignore-scripts`, no `npm install` in
the final stage, tar from the bind mount after the install, `USER node` after both).

### WR-05: The pushed multi-arch image is never verified, and it is not the image that was checked

**Status:** fixed: requires human verification
**Files modified:** `.github/workflows/release.yml`, `test/unit/release-workflow.test.ts`
**Commit:** `0dab416`
**Applied fix:** `publish-image` now pushes the version tag only and exposes the image digest. A new `verify-image` job
(`contents: read`, no registry login, no secret) pulls that digest, requires both `linux/amd64` and `linux/arm64` in the
manifest list, runs `container-check.mjs ... --no-build` and the Inspector smoke against the amd64 image, and starts the arm64
image under QEMU (`node -p process.arch` must print `arm64`). A new `promote-image` job (`packages: write`, no checkout, no
script) moves the minor and `latest` tags to the verified digest with `docker buildx imagetools create`. Scripts and npx
tools therefore never run in a job holding a write token (a test asserts this for every job). Tests execute the real step
scripts against a fake `docker`; they caught a real bug in my first promote script (`test -n A && test -n B` does not stop
`bash -e` when A fails), fixed before commit.
**Assumption to confirm:** `verify-image` pulls without logging in, so the GHCR package must be public (the 06-09 plan
records a public image). If it were private the job would fail after the version tag is pushed, and `latest` would simply not
move (fails safe).
**Residual:** the version tag is pushed before it is verified (a broken image stays under that version tag); only `latest` and
the minor tag are protected.

### WR-06: README states a false security guarantee about `docker inspect`

**Status:** fixed
**Files modified:** `README.md`, `README.uk.md`, `test/unit/readme.test.ts`
**Commit:** `af8c9d8`
**Applied fix:** both READMEs now say the token never appears in the arguments or the process list and is not stored in the
image, and that while the container runs anyone who can run `docker inspect` on the machine can read it from the container
environment (the same exposure as the Claude Desktop config file). `readme.test.ts` rejects the old claim in either language,
requires the new statements, and proves the guard matches the old wording. Code-fence parity between the READMEs is unchanged.

### WR-07: The only mechanism that keeps the OCI tag in `server.json` current is unwired and untested

**Status:** fixed in part: wired and tested, but the exact-equality test the brief asked for was deliberately not added
**Files modified:** `package.json`, `.github/workflows/ci.yml`, `test/unit/ci-workflow.test.ts`,
`test/unit/server-json.test.ts`, `test/unit/sync-server-json.test.ts`
**Commit:** `e78c679`
**Applied fix:** `sync-server-json` and `sync-server-json:check` npm scripts; a ci step "Registry manifest in sync" that runs
the check on `pull_request` events; `sync-server-json.test.ts` runs the real script with `--file` against fixtures in check
and write modes (in sync passes, every stale field named, nothing written in check mode, write mode fixes and is idempotent,
identity mistakes are never rewritten and exit 1, bad arguments exit 2).
**Why not an exact tag test:** release-please bumps `package.json` in the release commit but cannot reach the tag inside the
OCI identifier, and `npm test` (also in `release.yml` verify) runs on that commit. A test requiring the tag to equal the
package version, or a check step in verify or on push to master, would fail on every release and burn the version, which is
the exact failure this phase keeps hitting. So `server-json.test.ts` now rejects a tag that is newer than the package
version (an image that cannot exist yet), and the exact match is enforced on pull requests, where a lag is loud but cannot
block a release.
**Consequence to expect:** after the next release, pull requests (including Dependabot's) fail the sync check until a commit
runs `npm run sync-server-json` on master. **Follow-up:** remove the lag instead: either use the `latest` tag in the OCI
identifier (the test already allows it) or add a release job with a write token that commits the sync.

### WR-08: `.gitignore` does not cover `.env.*` files

**Status:** fixed
**Files modified:** `.gitignore`, `test/unit/gitignore.test.ts`
**Commit:** `76b4855`
**Applied fix:** `.env.*` and `!.env.example` added. The test asks `git check-ignore` about `.env`, `.env.local`,
`.env.test`, `.env.development`, `.env.production.local`, `.envrc`, a nested `.env.local`, and that `.env.example` and
ordinary source files are not ignored. It fails without the rule (verified by stashing the change). No `.env` file was read.

### WR-09: SHA-pinned actions have no update mechanism, and `ci.yml` uses mutable tags

**Status:** fixed
**Files modified:** `.github/dependabot.yml` (new), `.github/workflows/ci.yml`, `test/unit/ci-workflow.test.ts`,
`test/unit/dependabot.test.ts` (new), `test/helpers/mini-yaml.ts` (new), `test/unit/mini-yaml.test.ts` (new)
**Commit:** `e55a9e8`
**Applied fix:** Dependabot for `github-actions` (one group) and `npm` (development dependencies grouped;
`@modelcontextprotocol/*` and `zod` excluded and so ungrouped), weekly, with conventional commit prefixes
(`chore(ci)`, `chore(deps)`) so release-please reads the bot commits. `ci.yml` pins `actions/checkout` and
`actions/setup-node` to the same SHAs as `release.yml` with version comments, and publint to `0.3.25`. The ci guard now
requires full SHAs with a version comment (same regex as the release guard), identical SHAs across both workflows, and the
same publint pin in both. The dependabot test parses the real file with a small YAML-subset parser (no new dependency) and
checks the policy against the real `package.json` (including that the SDK client, a devDependency, stays ungrouped).

## Skipped Issues

None in scope. Out of scope by instruction: IN-01 to IN-05.

## Other things worth knowing

- The `release-please` job now also needs the pinned action's `tag_name` and `sha` outputs; both are documented in its
  README and set by its source at the pinned SHA, but no runner has produced them for this repository yet.
- `docs`: `.claude/CLAUDE.md` still says to pin the Inspector as `@^2`; the code now pins `2.17.0`. That file was not edited.
- No commit carries a `Release-As` footer. The two `fix(...)` commits that change release behaviour will make
  release-please propose a patch release; releasing is left to the orchestrator.

## Local gate (run in the main checkout, after the last commit)

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm run format:check` | pass |
| `npx vitest run` | 55 files, 1184 tests, all pass (baseline was 50 files, 1120 tests) |
| `npm run build` | pass |
| `npx --yes publint@0.3.25` | All good |
| `node scripts/smoke.mjs` (Inspector 2.17.0 exact) | passed, 27 checks |
| `node scripts/pack-check.mjs` | passed, 74 files |
| `node scripts/pack-check.mjs --tarball <npm pack output>` | passed, same sha256 as the self-packed run |
| `node scripts/container-check.mjs monobank-mcp:ci` (builds the image) | passed, 11 checks |
| `node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci` | passed, 27 checks |

Also run once by hand: `npm ci --ignore-scripts` plus typecheck, lint, test and build in a clean copy of HEAD (all passed),
and `npm publish --dry-run` against the real registry from a scratch directory (reached the registry; rejected the already
published 0.1.3 and rejected the unprefixed path form).

---

_Fixed: 2026-12-05_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
