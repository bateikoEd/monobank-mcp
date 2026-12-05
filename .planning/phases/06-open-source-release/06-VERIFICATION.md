---
phase: 06-open-source-release
verified: 2026-12-05T19:20:00Z
status: passed
score: 6/6 roadmap success criteria verified (7/7 requirement IDs PKG-01..PKG-07 satisfied or already complete)
covered_files:
  - ".dockerignore"
  - ".github/workflows/ci.yml"
  - ".github/workflows/release.yml"
  - ".planning/phases/06-open-source-release/06-01-PLAN.md"
  - ".planning/phases/06-open-source-release/06-01-SUMMARY.md"
  - ".planning/phases/06-open-source-release/06-02-PLAN.md"
  - ".planning/phases/06-open-source-release/06-02-SUMMARY.md"
  - ".planning/phases/06-open-source-release/06-03-PLAN.md"
  - ".planning/phases/06-open-source-release/06-03-SUMMARY.md"
  - ".planning/phases/06-open-source-release/06-04-PLAN.md"
  - ".planning/phases/06-open-source-release/06-04-SUMMARY.md"
  - ".planning/phases/06-open-source-release/06-05-PLAN.md"
  - ".planning/phases/06-open-source-release/06-05-SUMMARY.md"
  - ".planning/phases/06-open-source-release/06-06-PLAN.md"
  - ".planning/phases/06-open-source-release/06-06-SUMMARY.md"
  - ".planning/phases/06-open-source-release/06-07-PLAN.md"
  - ".planning/phases/06-open-source-release/06-07-SUMMARY.md"
  - ".planning/phases/06-open-source-release/06-08-PLAN.md"
  - ".planning/phases/06-open-source-release/06-08-SUMMARY.md"
  - ".planning/phases/06-open-source-release/06-09-PLAN.md"
  - ".planning/phases/06-open-source-release/06-09-SUMMARY.md"
  - ".release-please-manifest.json"
  - "CHANGELOG.md"
  - "Dockerfile"
  - "LICENSE"
  - "README.md"
  - "README.uk.md"
  - "SECURITY.md"
  - "package.json"
  - "release-please-config.json"
  - "scripts/container-check.mjs"
  - "scripts/pack-check.mjs"
  - "scripts/smoke.mjs"
  - "scripts/sync-server-json.mjs"
  - "server.json"
covered_digest: "v4:sha256:9cbc0db73d99d2099c34e122ad061ba3767ce5aded89e989574d376ea54d2a18"
behavior_unverified: 0
overrides_applied: 0
advisory:
  - finding: "MCP Registry lists io.github.bateikoEd/monobank-mcp at 0.1.3; npm, GHCR and server.json are at 0.1.4. Registry publication is a manual mcp-publisher step and is not part of release.yml."
    category: other
    reason: "Not a gap against SC5 (find the server through server.json and mcpName); the 0.1.3 entry resolves to real npm and GHCR artifacts. Republish with mcp-publisher when a registry entry at the latest version matters."
    evidence_status: "registry.modelcontextprotocol.io search returned version 0.1.3, isLatest true; npm view returned 0.1.4"
  - finding: "WR-01 residual: release-please creates the tag and GitHub Release before the verify job, so a failed verify burns that version (0.1.1 and 0.1.2 were burned this way and are on GitHub but not on npm)."
    category: other
    reason: "Documented in the header of release.yml and in 06-REVIEW-FIX.md. Structural fix (draft releases or CI on the release PR via a PAT or App token) is an owner decision. Does not affect any success criterion."
    evidence_status: "npm versions are 0.0.0-stage, 0.1.0, 0.1.3, 0.1.4; GitHub releases v0.1.0 to v0.1.4 exist"
  - finding: "Release PRs opened by release-please with GITHUB_TOKEN do not trigger the ci workflow, and master requires ci with enforce_admins false; PR 13 merged with only a dependabot check run, so the maintainer merges release PRs as an admin bypass."
    category: other
    reason: "Works today for a sole maintainer. Becomes friction if a second maintainer joins, and is the same root cause as the WR-01 structural follow-up."
    evidence_status: "gh pr view 13: statusCheckRollup holds one dependabot check; merged_by bateikoEd"
---

# Phase 6: Open-Source Release Verification Report

**Phase Goal:** Anyone can install monobank-mcp from npm with one config snippet, and the maintainer can ship new versions without manual publishing
**Verified:** 2026-12-05
**Status:** passed
**Re-verification:** No, initial verification
**Checked against:** master at `563ba8f` (equals origin/master and HEAD of the working branch), plus live npm, GHCR, MCP Registry and GitHub API reads. No GitHub, npm or registry setting was changed. `.env` was not read and no token was used.

Note on mode: ROADMAP marks Phase 6 `mode: mvp`, but the goal is not in "As a ..., I want ..., so that ..." form. Like Phases 4 and 5, I applied the standard goal-backward method against the six roadmap success criteria and produced no User Flow Coverage table.

## Goal Achievement

### Observable Truths (ROADMAP success criteria)

| #   | Truth | Status | Evidence |
| --- | ----- | ------ | -------- |
| 1 | User can run `npx @bateikoed/monobank-mcp` from public npm and a client completes the handshake with the `monobank-mcp` bin | VERIFIED | `npm view` returns version 0.1.4, dist-tag `latest` 0.1.4, `bin: { monobank-mcp: dist/index.js }`. I ran `npx -y @bateikoed/monobank-mcp@latest` from an empty scratch directory with `MONOBANK_TOKEN` unset and sent `initialize`, `initialized`, `tools/list` over stdio: serverInfo `{"name":"monobank-mcp","version":"0.1.4"}`, tools `get_client_info, get_currency_rates, get_net_worth, get_statement`, stderr carried the expected no-token warning. The user's real Claude Desktop check on the published package passed (06-09-SUMMARY, user-reported), and Claude Code showed Connected (06-08). |
| 2 | User can follow the README to set up Claude Desktop and Claude Code, with PATH workaround, security notes and troubleshooting | VERIFIED | `README.md` (241 lines) has Option A npx and Option B Docker for Desktop (config paths for macOS, Windows, Linux), `claude mcp add` for both npx and `docker run -i --rm`, a "PATH workaround" section (absolute `which npx` and a `PATH` env entry for `node`), "Security", and "Troubleshooting" (EBADENGINE, PATH, Docker, version pinning). `README.uk.md` is the same length. Snippet-safety and parity tests pass in the local gate. Whether the text is clear enough to need no other documentation is a reading judgement I could not exercise; the structure and all named sections are present. |
| 3 | User can find LICENSE, SECURITY.md and CHANGELOG in the repository and in the published package | VERIFIED | Present in the repo (LICENSE 21 lines MIT, SECURITY.md 31 lines with private-reporting URL, security model and scope, CHANGELOG.md release-please managed). I downloaded the published 0.1.4 tarball with `npm pack @bateikoed/monobank-mcp@0.1.4`: it contains `package/LICENSE`, `package/CHANGELOG.md`, `package/SECURITY.md`, `package/README.md`, `package/README.uk.md`, `package/package.json` plus `dist/`. GitHub reports the repo licence as MIT. |
| 4 | Maintainer merges conventional commits, gets a release-please PR, and merging it publishes to npm via OIDC with no long-lived npm token | VERIFIED | Release PR #13 (head `release-please--branches--master--components--monobank-mcp`, author github-actions) changed exactly manifest, CHANGELOG, README x2, lockfile, package.json, server.json and `src/server.ts`, and merged. Run 47545211192 on that commit: release-please, verify, publish-npm, publish-image, verify-image, promote-image all `success`. `release.yml` has no `NPM_TOKEN` or `NODE_AUTH_TOKEN`; the only secret reference is `secrets.GITHUB_TOKEN` for GHCR login (lines 208, 288). `publish-npm` has `id-token: write`, checks npm >= 11.5.1 and the tarball sha256 from `verify`, then `npm publish --provenance`. The registry attestation endpoint for 0.1.4 returns a `https://slsa.dev/provenance/v1` predicate whose workflow is `.github/workflows/release.yml` on `refs/heads/master` of `bateikoEd/monobank-mcp`, plus a publish attestation. 0.1.3 also has attestations; 0.1.0 (the manual first publish) correctly has none. The manual first publish preceded automation as PKG-05 requires. |
| 5 | User can find the server in the official MCP Registry through `server.json` and `mcpName` | VERIFIED | `registry.modelcontextprotocol.io/v0.1/servers?search=monobank` lists `io.github.bateikoEd/monobank-mcp`, status active, isLatest true, version 0.1.3, packages `npm:@bateikoed/monobank-mcp@0.1.3` and `oci:ghcr.io/bateikoed/monobank-mcp:0.1.3`. `package.json` `mcpName` equals `server.json` `name` equals the Docker label `io.modelcontextprotocol.server.name`. Both pinned artifacts exist (npm 0.1.3, GHCR tag 0.1.3 returns 200). Repo `server.json` is at 0.1.4 and `npm run sync-server-json:check` reports in sync. The registry has not been republished for 0.1.4, see Advisory: this does not contradict the criterion. |
| 6 | User can run the server from `ghcr.io/bateikoed/monobank-mcp` with `docker run -i --rm`; non-root; token only at run time via `-e MONOBANK_TOKEN`, never in an image layer | VERIFIED | Anonymous token fetch plus manifest GET on `ghcr.io/v2/bateikoed/monobank-mcp` for tags `0.1.4`, `0.1` and `latest` all return HTTP 200 with the same digest `sha256:84209265b3e2cdf5058fb2bfbc2a3dd3f233415afadb09023d8bea4380893e4d`, an index with `linux/amd64` and `linux/arm64`. The arm64 image config shows `User: node`, entrypoint `node /app/node_modules/@bateikoed/monobank-mcp/dist/index.js`, label `org.opencontainers.image.version: 0.1.4`, no token variable in `Env`, and no history step mentioning a token. The Dockerfile has `USER node`, no `ARG`/`ENV` token, and installs runtime dependencies from the lockfile (`npm ci --omit=dev --ignore-scripts`). `verify-image` and `promote-image` ran green so `latest` only moved after the pushed digest passed the container check, Inspector smoke and an arm64 start. I did not run `docker run` locally. |

**Score:** 6/6 truths verified (0 behavior-unverified)

### Repository and platform state

| Check | Result | Status |
| ----- | ------ | ------ |
| Repo visibility | `gh api repos/bateikoEd/monobank-mcp`: `private: false`, `visibility: public`, licence MIT | VERIFIED |
| Private vulnerability reporting | `private-vulnerability-reporting` returns `{"enabled":true}`; SECURITY.md points to the advisory form | VERIFIED |
| Branch protection (closes Phase 5 override) | master requires status check `ci` (strict false), `enforce_admins` false. The latest three master pushes show `ci` success, including head `563ba8f` | VERIFIED |
| `.env` files tracked | `git ls-files` shows no `.env*` file | VERIFIED |

### Required Artifacts

| Artifact | Expected | Status | Details |
| -------- | -------- | ------ | ------- |
| `package.json` | public, `@bateikoed/monobank-mcp`, bin, mcpName, files allowlist, publishConfig, engines | VERIFIED | version 0.1.4, no `private`, files `dist, LICENSE, README.md, SECURITY.md, CHANGELOG.md`, engines `>=22` |
| `server.json` | npm and OCI packages, `MONOBANK_TOKEN` secret env var | VERIFIED | both packages at 0.1.4, `isSecret: true`, in sync with package.json |
| `release-please-config.json`, `.release-please-manifest.json` | node release, extra-files version bumps | VERIFIED | manifest 0.1.4; extra-files cover `src/server.ts`, both READMEs, both `server.json` paths; the 0.1.4 PR touched all of them |
| `.github/workflows/release.yml` | SHA-pinned, read-only verify, OIDC-only publish, multi-arch image | VERIFIED | read in full; ran green end to end |
| `Dockerfile`, `.dockerignore` | multi-stage, non-root, allowlist | VERIFIED | see SC6 |
| `README.md`, `README.uk.md`, `LICENSE`, `SECURITY.md`, `CHANGELOG.md` | documented in SC2, SC3 | VERIFIED | packed in the live tarball |
| `scripts/pack-check.mjs`, `smoke.mjs`, `container-check.mjs`, `sync-server-json.mjs` | release gate scripts | VERIFIED | `pack-check` ran locally: 74 files packed, four tools handshaken, passed; `sync-server-json --check` in sync |

### Key Link Verification

| From | To | Via | Status | Details |
| ---- | -- | --- | ------ | ------- |
| merged release PR | npm package | `release.yml` verify then publish-npm | WIRED | run 47545211192, tarball digest check, provenance attestation names this workflow |
| npm publish | GHCR image | `publish-image needs publish-npm`, then verify-image, promote-image | WIRED | tags 0.1.4, 0.1, latest share one digest |
| `package.json` version | `server.json`, READMEs, `src/server.ts` | release-please extra-files | WIRED | PR #13 file list; serverInfo returned 0.1.4 from the live package |
| `mcpName` | registry entry | `server.json` name and Docker label | WIRED | registry entry present; names match |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| -------- | ------- | ------ | ------ |
| Published bin handshakes and lists tools | `npx -y @bateikoed/monobank-mcp@latest` with initialize and tools/list on stdin, token unset | serverInfo 0.1.4, 4 tools | PASS |
| Published tarball ships legal files | `npm pack @bateikoed/monobank-mcp@0.1.4` then `tar -tzf` | LICENSE, SECURITY.md, CHANGELOG.md, READMEs present | PASS |
| Local tarball policy and handshake | `npm run pack-check` | passed, 74 files, 4 tools | PASS |
| Registry file sync | `npm run sync-server-json:check` | in sync (0.1.4) | PASS |

### Local gate on this checkout (token unset)

| Step | Result |
| ---- | ------ |
| `npm run typecheck` | pass |
| `npm run lint` | pass |
| `npm run format:check` | pass ("All matched files use Prettier code style!") |
| `npx vitest run` | pass: 55 files, 1184 tests |
| `npm run build` | pass |
| `git status` after the gate | clean (no tracked changes) |

### Probe Execution

Step 7c: SKIPPED. No `scripts/*/tests/probe-*.sh` exist and no PLAN declares a probe script; the equivalent runnable checks are `smoke.mjs`, `pack-check.mjs` and `container-check.mjs`, covered above and in the green CI and release runs.

### Requirements Coverage

| Requirement | Description | Status | Evidence |
| ----------- | ----------- | ------ | -------- |
| PKG-01 | Published as `@bateikoed/monobank-mcp` with a `monobank-mcp` bin, runs via `npx` | SATISFIED | SC1 |
| PKG-03 | README: Desktop and Code setup, PATH workaround, security, troubleshooting | SATISFIED | SC2 |
| PKG-04 | LICENSE, SECURITY.md, CHANGELOG present | SATISFIED | SC3 |
| PKG-05 | release-please and npm trusted publishing (OIDC) after a manual first publish | SATISFIED | SC4; 0.1.0 manual, 0.1.3 and 0.1.4 OIDC with provenance |
| PKG-06 | Listed in the official MCP Registry via `server.json` and `mcpName` | SATISFIED | SC5 (listed at 0.1.3) |
| PKG-07 | Multi-stage non-root Dockerfile and `.dockerignore`, token only at run time, README documents `docker run -i --rm` | SATISFIED | SC6 and README Option B |

No orphaned requirements: PKG-02 is mapped to Phase 5, not Phase 6, and REQUIREMENTS.md lists PKG-01, 03 to 07 for Phase 6, matching the ROADMAP.

### Anti-Patterns Found

None blocking. I scanned the phase's shipped files (workflow, Dockerfile, scripts, READMEs) for `TBD|FIXME|XXX` debt markers and stubs and found none that is unreferenced. The 06-REVIEW findings (1 critical, 9 warnings) are all addressed in 06-REVIEW-FIX.md, with commits on master; the live release run after those fixes (0.1.4) is the end-to-end proof for CR-01 and WR-02, WR-03, WR-05, which the fix report said were untested on a runner. Two items remain partial by design and are recorded as advisories above (WR-01, and the release-PR CI interaction). WR-07 is covered: the server.json sync check is wired and ran in sync.

### Human Verification Required

None outstanding for this phase. The Claude Desktop check, the only item that only a human can observe, was completed by the user against the published package. Known deferrals that do not block: real-token spikes L1 to L7 and S1 to S8, and the Phase 5 security audit.

### Gaps Summary

No gaps. All six success criteria hold against live evidence, not summaries: the published package handshakes from a clean directory, the legal files ship in the registry tarball, the release pipeline published 0.1.4 through OIDC with SLSA provenance and no long-lived token, the image is public, multi-arch and non-root, the repo is public with private reporting and `ci` branch protection, and the local gate is green. The three advisories (registry at 0.1.3, burned versions on a failed verify, admin-bypass merge of release PRs) are outside what the criteria require.

---

_Verified: 2026-12-05_
_Verifier: Claude (gsd-verifier)_
