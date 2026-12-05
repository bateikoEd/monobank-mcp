# Phase 6: Open-Source Release - Research

**Researched:** 2026-12-03
**Domain:** npm trusted publishing (OIDC), release-please, MCP Registry, Docker/GHCR packaging, public-repo hardening, README
**Confidence:** HIGH on registry/npm/Docker mechanics (read from source and verified by a local build); MEDIUM on the untestable-before-publish steps (first OIDC publish, release PR checks, Claude Desktop PATH)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** Deliver a minimal multi-stage `Dockerfile` that runs as a non-root user over stdio, plus a `.dockerignore`. The final image has no shell-wrapper or `npm start` in the entrypoint: the entrypoint is `node` on the installed bin (or the bin itself), so nothing but JSON-RPC ever reaches stdout. The user needs `docker run -i --rm` (stdin open, no `-t`).
- **D-02:** Token injection is strictly at run time with `-e MONOBANK_TOKEN` (name only, no value, so Docker forwards the value from the caller's environment). The token is never a `build-arg`, `ENV`, `ARG` or `COPY` in any layer, never appears in `docker history`, and the README example never puts the token value inside the `args` array (it would show in the process list and `docker inspect`); in Claude Desktop the value goes in the config's `env` block and `args` carries only `-e MONOBANK_TOKEN`. Reversibility: costly.
- **D-03:** Base image `node:22-alpine` (built-in non-root `node` user, matches `engines >=22`). The server is pure JavaScript with two runtime dependencies, so there are no native-module constraints.
- **D-04:** The Dockerfile installs the `npm pack` tarball (build stage runs `npm pack`, final stage installs that tarball with production dependencies only). The image therefore contains exactly what npm users get, the `files` allowlist applies, and pack-check's content policy is the single source of truth for what ships.
- **D-05:** Registry is GHCR only: `ghcr.io/bateikoed/monobank-mcp`, pushed from GitHub Actions with the built-in `GITHUB_TOKEN` (no stored Docker Hub secret). The package must be set to public. The image is built on every PR (no push) and pushed only by the release job. Tag scheme (version tags plus `latest`) and multi-arch (at least `linux/amd64` and `linux/arm64`) are Claude's discretion. Reversibility: costly.
- **D-06:** Container verification reuses the existing scripts. `scripts/smoke.mjs` gains a command override so it can spawn `docker run -i --rm <image>` instead of `node dist/index.js` and run the same 27 checks with the token unset. CI builds the image on every PR and runs that smoke against it. Extra container assertions beyond smoke (non-root uid, no token in `docker history`, no stray files) are Claude's discretion, but the token-not-in-layers property must be asserted by some check.
- **D-07:** README documents Claude Desktop setup with `docker run -i --rm` side by side with `npx`. Claude Desktop often cannot find `docker` on its PATH, so the snippet notes the absolute-path workaround (as it already does for node and npx).
- **D-08:** First published version is `0.1.0`. `package.json` keeps `version` consistent with the release-please manifest. Move to 1.0.0 only after real-client validation. Reversibility: one-way.
- **D-09:** The very first npm publish is manual: the user runs `npm publish --access public` once, locally with 2FA, after the packed-tarball check passes. Claude prepares everything (remove `private: true`, set `repository`, `license`, `publishConfig`, `mcpName`, `files`) but never handles npm credentials. Then the user attaches the OIDC trusted publisher on npmjs.com, bound to `release.yml`. All later releases come from release-please. `private: true` is removed in the plan that prepares the first publish, not earlier. Reversibility: one-way.
- **D-10:** Release automation lives in a new `.github/workflows/release.yml` containing release-please, `npm publish` (OIDC, `id-token: write`, publish from the Node 24 job, no `NPM_TOKEN`, no `registry-url` that would set `NODE_AUTH_TOKEN`), and the GHCR image push. `ci.yml` stays `contents: read` only and its guard test stays strict. The guard test is extended to cover `release.yml` with the same no-interpolation and pinned-expression rules, and a justified allowance for the write and `id-token` permissions scoped to the release jobs only.
- **D-11:** Carryover from Phase 5 is fixed in the first Phase 6 plan, before any publish job exists: WR-01 (switch `exit` to `close` in `scripts/smoke.mjs` and `test/helpers/spawn.ts`) and WR-04 (`test/unit/ci-workflow.test.ts` must cover `run: |` block bodies and stop allowlisting attacker-controlled expressions). WR-02 and WR-03 are small; fix in the same plan if cheap, otherwise leave them noted.
- **D-12:** Licence is MIT. LICENSE is in the repository root and is included in the published package. Reversibility: one-way.
- **D-13:** SECURITY.md directs reporters to GitHub private vulnerability reporting (enabled in repo settings); no email address is published. The user enables the setting. SECURITY.md also states the security model in short.
- **D-14:** The repository becomes public before the first npm publish, so the 0.1.0 package has provenance and OIDC trusted publishing can work. Before flipping visibility: LICENSE, SECURITY.md, README and CHANGELOG are merged, and a secret scan of the whole git history is clean. `.planning/` and `.claude/` are reviewed. Flipping visibility is a user-run human-gated step. Reversibility: one-way.
- **D-15:** Branch protection requiring the `ci` check on `master` is a blocking human-gated checkpoint in the last plan: the plan shows the exact settings and a `gh api` command, the user confirms, and the plan verifies with `gh api` that `ci` is required. Never committed.
- **D-16:** CHANGELOG is created and owned by release-please (conventional commits), seeded so the first release entry is correct. `files` in `package.json` is extended so LICENSE, README, SECURITY.md and CHANGELOG are in the published tarball, and `scripts/pack-check.mjs` REQUIRED/ALLOW/DENY policy is extended in its one data block to match.
- **D-17:** `mcpName` is `io.github.bateikoEd/monobank-mcp`, using the exact GitHub username casing, but the researcher must verify the registry's validation and auth rules for case before it is committed. `mcpName` must equal `name` in `server.json`. Reversibility: one-way.
- **D-18:** `server.json` lists two packages: the npm package `@bateikoed/monobank-mcp` and the OCI image `ghcr.io/bateikoed/monobank-mcp`. The image carries the registry's name label matching `mcpName`. `MONOBANK_TOKEN` is declared once under environment variables with `isSecret: true`. `description` stays within 100 characters.
- **D-19:** The first MCP Registry listing is made manually with `mcp-publisher` once npm and GHCR exist. Automation inside `release.yml` is added only after the preview registry proves stable; it is noted, not built, in this phase unless research shows it is trivial and safe.
- **D-20:** Documentation is English plus a Ukrainian `README.uk.md`. The English README contains: what it is and that it is read-only; the tool table; Claude Desktop setup (npx and `docker run -i --rm`), Claude Code setup (`claude mcp add`), the PATH workaround; security notes (token only from the environment, never paste it into chat, the Inspector secrets-storage warning, use a read-only token); and a troubleshooting section (missing token, rate limit 429, EBADENGINE on old Node, PATH problems, Docker not found). The Ukrainian file covers the same sections and links to the English one as the source of truth.

### Claude's Discretion

- Docker tag scheme, multi-arch build mechanics, and the extra container assertions beyond smoke (D-05, D-06).
- release-please manifest/config layout, and how the Docker image is built in the release job.
- Exact README wording and section order, as long as D-20's contents are present.
- Whether to add Dependabot and action SHA pinning (see Deferred).

### Deferred Ideas (OUT OF SCOPE)

- Dependabot (npm and github-actions ecosystems) and SHA pinning of actions: valuable once the repo is public, but not asked for; Claude may include them if cheap, otherwise next milestone. Review note IN-01 applies (the workflow guard asserts the literal `@v7` tags, so moving to SHAs means updating the guard).
- Image signing and SLSA provenance for the container (cosign, build attestations).
- Automating the MCP Registry publish inside `release.yml` (D-19).
- Docker Hub mirror.
- Coverage gate, extra OS runners.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| PKG-01 | Published as `@bateikoed/monobank-mcp` with a `monobank-mcp` bin, runs via `npx` | Package metadata block, `files` behaviour (verified by `npm pack`), first-publish checklist, name is unclaimed (`npm view` 404) |
| PKG-03 | README documents Claude Desktop and Claude Code setup, PATH workaround, security notes, troubleshooting | README section: config paths, `claude mcp add` syntax, PATH and docker pitfalls, snippet JSON test |
| PKG-04 | LICENSE, SECURITY.md and CHANGELOG present (repo and tarball) | `files` must list CHANGELOG.md and SECURITY.md (verified); pack-check policy edit; CHANGELOG seed format |
| PKG-05 | Releases automated with release-please + npm trusted publishing after manual first publish | release-please config, release.yml design, OIDC bootstrap order, 2-day expiry, GITHUB_TOKEN limitation |
| PKG-06 | Listed in official MCP Registry via `server.json` and `mcpName` | Registry source read: case-sensitive namespace, OCI label, `version` rules, per-package env vars |
| PKG-07 (new, suggested) | Multi-stage Dockerfile, `.dockerignore`, container verification, README `docker run -i --rm` setup | Dockerfile built and run locally; smoke override verified against the Inspector; container-check design |
</phase_requirements>

## Summary

Every external mechanism this phase depends on was checked against primary sources (registry Go source on GitHub, npm docs source, release-please source, GitHub docs), and the Docker design was built and exercised locally on Docker Desktop. The decisive findings: the MCP Registry grants `io.github.<Login>/*` using the login string from the GitHub API and matches it with a case-sensitive prefix test, so `io.github.bateikoEd/monobank-mcp` is correct and a lowercase name would be rejected; the OCI ownership label is read from the image config (`LABEL`), and OCI packages must not carry a `version` field; npm trusted-publisher configurations expire if the first OIDC publish does not happen within 2 days, and (for configurations created after 2026-09-03) the allowed action `npm publish` must be ticked explicitly.

Three CONTEXT assumptions need correcting for the planner. (1) D-14 says the repo goes public first "so the 0.1.0 package has provenance": a manual local `npm publish` can never carry provenance (it needs the OIDC identity of a CI run), so only the first automated release will. (2) `SERVER_VERSION` is hard-coded to `'0.0.0'` in `src/server.ts` and is sent in `serverInfo` and the User-Agent, so it needs a release-please marker or every release reports 0.0.0. (3) release PRs opened with the default `GITHUB_TOKEN` do not trigger `ci.yml`, so the required `ci` check never reports on them; this needs a user decision (see Open Questions).

The Docker image verified locally: a build stage on `$BUILDPLATFORM` runs `npm ci`, `tsc`, `npm pack` and installs the tarball with `--omit=dev` into `/app`; the final stage is `node:22-alpine` with `COPY --from=build /app /app`, `USER node` and `ENTRYPOINT ["node", ".../dist/index.js"]`. It handshakes with clean stdout, runs as uid 1000, survives `--read-only --cap-drop=ALL`, exits 0 on stdin EOF, and the Inspector CLI accepts `docker run -i --rm <image>` as its server command unchanged, so the smoke override is a few lines.

**Primary recommendation:** Build the phase as six plans in this order: carryover fixes and guard-test restructure; package metadata, legal files, `server.json`, `SERVER_VERSION` marker and pack-check policy; Docker (Dockerfile, smoke override, container-check, ci.yml container job); release.yml plus release-please config with a three-stage least-privilege layout (verify, publish-npm, publish-image); READMEs; and a final human-gated runbook (secret scan, go public, manual 0.1.0, tag, trusted publisher within 2 days of the first automated release, branch protection, GHCR public, `mcp-publisher publish`).

## Architectural Responsibility Map

This is a CLI/stdio package with no browser, SSR or database tiers; the tiers that matter are the release pipeline stages.

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Package contents and metadata | `package.json` `files`/`bin`/`mcpName` | `scripts/pack-check.mjs` policy | One source feeds npm, the Docker tarball install and `server.json` |
| Version and changelog ownership | release-please (PR + manifest) | `src/server.ts` marker, `server.json` JSON paths | Single bump point; everything else follows |
| npm publish credential | npm trusted publisher (OIDC) | `release.yml` `publish-npm` job only | No stored token; `id-token: write` confined to one job |
| Image build, verify, push | `release.yml` `verify` (read-only) then `publish-image` (`packages: write`) | `ci.yml` `container` job on PRs | Third-party code (Inspector, npm deps) never runs with write credentials |
| Registry listing | Maintainer machine (`mcp-publisher`, GitHub device login) | `server.json` in repo | D-19: manual, after npm and GHCR exist |
| Repo-setting gates (public, branch protection, vuln reporting, GHCR visibility) | Human (GitHub UI or `gh api`) | Plans verify with `gh api` | Settings are not committable |
| Guard tests | vitest unit tests reading files as text | none | Fails `npm test` on any silent weakening |

## Standard Stack

### Core

| Tool | Version | Purpose | Why Standard |
|------|---------|---------|--------------|
| `googleapis/release-please-action` | `v5.0.0` (2026-04-22, runs on node24) | Release PR, CHANGELOG, tag, GitHub Release | CLAUDE.md choice; version [VERIFIED: gh api releases, action.yml@v5.0.0 `using: 'node24'`] |
| npm CLI | `>=11.5.1` for OIDC (Node 24.23.0 ships npm 11.21.3) | `npm publish` with OIDC, automatic provenance | [VERIFIED: nodejs.org/dist/index.json `v24.23.0 npm 11.21.3`; Node 22.23.5 ships npm 10.9.9, too old] [CITED: docs.npmjs.com/trusted-publishers] |
| `actions/checkout` | `v7.0.1` | Checkout | already used in ci.yml as `@v7` |
| `actions/setup-node` | `v7.1.0` (2026-10-08; v7.2.0 is 1 day old, skip) | Node 24 in publish jobs | two-week rule |
| `docker/build-push-action` | `v7.4.0` (2026-09-15) | Build and push | [VERIFIED: gh api] |
| `docker/login-action` | `v4.8.0` (2026-11-05) | GHCR login with `GITHUB_TOKEN` | [VERIFIED: gh api] |
| `docker/setup-buildx-action` | `v4.4.1` (2026-09-16) | Buildx builder for multi-arch push | [VERIFIED: gh api] |
| `docker/setup-qemu-action` | `v4.4.0` (2026-09-15) | Insurance only (see Docker section) | [VERIFIED: gh api] |
| `mcp-publisher` | binary, latest tag `v1.8.21` (2026-11-27); every tag from `v1.8.14` up (2026-11-22 onward) is under two weeks old, so for this user-run tool take the Homebrew version or the newest tag dated on or before 2026-11-19 | Manual registry publish | [VERIFIED: gh api registry releases]; install per [CITED: modelcontextprotocol.io/registry/quickstart] (`brew install mcp-publisher`) |
| gitleaks | 8.30.1 (Homebrew bottle) | One-shot history scan before going public | [VERIFIED: `brew info gitleaks`] |

Pinned commit SHAs resolved this session (for `release.yml`, with the `# vX.Y.Z` comment kept):

```
actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1            # v7.0.1
actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1          # v7.1.0
googleapis/release-please-action@45996ed1f6d02564a971a2fa1b5860e934307cf7  # v5.0.0
docker/login-action@8aa5831fb8d48d8f76594c7ddde61ae58019f550          # v4.8.0
docker/setup-buildx-action@f87e5991a6d7451dcb8d9637bfbc97413f497069   # v4.4.1
docker/build-push-action@c3c9e263c25d99ce0380d002d59b67737d91b0dc     # v7.4.0
docker/setup-qemu-action@99012661954931238ded8c8b007157a8430204e1     # v4.4.0
```
[VERIFIED: `gh api repos/<repo>/git/ref/tags/<tag>`, annotated tags dereferenced]. Add `actions/upload-artifact@v7.0.2` (2026-10-07) and `actions/download-artifact@v8.0.2` (2026-10-07) if the tarball-artifact layout below is adopted (resolve their SHAs the same way). `docker/metadata-action` is not needed (see tags below).

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| SHA pins in release.yml | `@v7`-style tags | Tags are mutable; release.yml holds `id-token: write` and `packages: write`, so pin it. Keep ci.yml on tags (its guard asserts them) |
| Tarball artifact between jobs | `npm ci` + build inside the OIDC job (the npm docs example) | Simpler, but dev-dependency code (tsc, vitest) then runs in a job that can mint an npm-scoped OIDC token. Recommended: artifact layout |
| QEMU multi-arch | Native arm64 runners / `docker/github-builder` (Docker's recommended path for heavy builds) | Not needed: the final stage executes nothing on arm64 (see Docker section) |
| PAT for release-please | default `GITHUB_TOKEN` | See Open Question 5 |

**Installation:** nothing is added to `package.json`. `publint` and the Inspector keep running through `npx`.

**Version verification:**
```bash
npm view publint version            # 0.3.25 (2026-10-01)
npm view @bateikoed/monobank-mcp    # E404: name is unclaimed
gh api repos/googleapis/release-please-action/releases/latest --jq .tag_name   # v5.0.0
```

## Package Legitimacy Audit

No new npm package is installed into the project. The seam was run on every package this phase touches.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| publint | npm | long-lived (latest 2026-10-01) | 2.7M/wk | github.com/publint/publint | OK | Approved (already used via `npx`) |
| @modelcontextprotocol/inspector | npm | latest 2026-11-27 | 715k/wk | github.com/modelcontextprotocol/inspector | SUS (`too-new`, has `postinstall: node scripts/install-clients.mjs`) | Pre-existing Phase 5 `npx` use; flagged. Never run it in a job holding `id-token`/`packages: write` (verify job is read-only); consider pinning the exact version `2.17.0` in `INSPECTOR_SPEC` |
| @modelcontextprotocol/server, /client | npm | 2026-10-23 | 35M, 23M/wk | github.com/modelcontextprotocol/typescript-sdk | OK | Existing deps |

**Packages removed due to SLOP:** none.
**Packages flagged SUS:** `@modelcontextprotocol/inspector` (existing, see above). No new install, so no new `checkpoint:human-verify` for installation; the planner should still add a pin decision to the smoke plan.
Note: an unrelated npm package named `mcp-publisher` (0.4.2) exists; do not install it. `mcp-publisher` here is the Go binary from github.com/modelcontextprotocol/registry releases or Homebrew [ASSUMED: that the npm package is unrelated; irrelevant because it is not used].

## Architecture Patterns

### System Architecture Diagram

```
 developer pushes to master (via PR; `ci` required)
        |
        v
 release.yml  (on: push, branches: [master])
        |
        v
 [job release-please]  perms: contents+pull-requests+issues write
   release-please-action --config release-please-config.json
        |-- no releasable commits ---------> nothing
        |-- opens/updates "release PR" (bumps package.json, package-lock.json,
        |     .release-please-manifest.json, server.json versions, src/server.ts
        |     marker, README npx pin; prepends CHANGELOG.md)
        |        PR merged by maintainer  --> next push to master
        |-- release_created == true  (tag vX.Y.Z + GitHub Release made)
              |
              +--> [job verify]  perms: contents read
              |       npm ci, typecheck, lint, test, build, pack-check
              |       docker build (load) + smoke over `docker run -i --rm`
              |       + container-check; npm pack -> upload tarball artifact
              |
              +--> [job publish-npm]  needs verify; perms: contents read, id-token write
              |       setup-node 24 (no registry-url, no cache)
              |       download tarball -> npm publish ./tarball  (OIDC, provenance auto)
              |
              +--> [job publish-image]  needs verify; perms: contents read, packages write
                      buildx (+qemu insurance) -> login ghcr (GITHUB_TOKEN)
                      build-push linux/amd64,linux/arm64 -> ghcr.io/bateikoed/monobank-mcp:{X.Y.Z,X.Y,latest}

 afterwards (human, D-19): GHCR package -> public; `mcp-publisher login github`;
 `mcp-publisher publish` (server.json) -> registry fetches npm metadata (mcpName)
 and the GHCR image config (label) anonymously and validates both.
```

### Recommended Project Structure

```
.github/
  workflows/ci.yml          # + container job; aggregate `ci` needs [test, container]
  workflows/release.yml     # new, filename is bound to the npm trusted publisher
  dependabot.yml            # optional, cheap
Dockerfile
.dockerignore               # allowlist style, see below
LICENSE  SECURITY.md  CHANGELOG.md  README.md  README.uk.md
server.json                 # not in the npm tarball (not listed in files)
release-please-config.json
.release-please-manifest.json
scripts/smoke.mjs           # + `-- <server command...>` override, WR-01
scripts/container-check.mjs # new: image-level assertions
scripts/pack-check.mjs      # policy block extended, WR-03
test/unit/ci-workflow.test.ts      # reworked into a parser, covers ci.yml and release.yml
test/unit/server-json.test.ts      # new
test/unit/package-metadata.test.ts # new (private absent, files, license, repository, mcpName)
test/unit/dockerfile.test.ts       # new (D-01/D-02 invariants as text assertions)
test/unit/readme.test.ts           # new (snippets parse as JSON, no token value in args, uk heading parity)
```

### Pattern 1: package.json release metadata

**What:** fields to set in the plan that removes `private: true` (D-09). Current values read this session: `"name": "@bateikoed/monobank-mcp"`, `"version": "0.0.0"`, `"private": true`, `"files": ["dist"]`, `"engines": {"node": ">=22"}` [VERIFIED: package.json:2-4,10-12,15-17].
```json
{
  "version": "0.1.0",
  "license": "MIT",
  "mcpName": "io.github.bateikoEd/monobank-mcp",
  "repository": { "type": "git", "url": "git+https://github.com/bateikoEd/monobank-mcp.git" },
  "homepage": "https://github.com/bateikoEd/monobank-mcp#readme",
  "bugs": { "url": "https://github.com/bateikoEd/monobank-mcp/issues" },
  "keywords": ["mcp", "model-context-protocol", "monobank", "claude"],
  "files": ["dist", "LICENSE", "README.md", "SECURITY.md", "CHANGELOG.md"],
  "publishConfig": { "access": "public" },
  "scripts": { "prepublishOnly": "npm run build" }
}
```
`package-lock.json` also carries `"version": "0.0.0"` at root and in `packages[""]` [VERIFIED: node check this session]; bump with `npm version 0.1.0 --no-git-tag-version` so `npm ci` stays consistent. `repository.url` must match the GitHub repo exactly (casing included) or OIDC provenance publishing fails with a 422 or a misleading 404 [CITED: stuffbucket.github.io npm-trusted-publishing guide; blog-level source, MEDIUM].

### Pattern 2: npm `files` behaviour (empirical)

Tested with `npm pack --dry-run --json` in a scratch copy with `"files": ["dist"]` and every candidate file present [VERIFIED: local run, npm 11.20.0]:
- Auto-included without being listed: `package.json`, `README.md`, `LICENSE`, and also `README.uk.md` (matches the readme pattern).
- NOT auto-included: `CHANGELOG.md`, `SECURITY.md`, `NOTICE`, `HISTORY.md`, `CONTRIBUTING.md`, `server.json`. List `CHANGELOG.md` and `SECURITY.md` in `files` (success criterion 3).
- `!README.uk.md` in `files` does not remove it. Accept it: it ships, and the pack-check ALLOW list must allow it.

`scripts/pack-check.mjs` current policy block, read this session (lines 34-46):
```js
const REQUIRED = ['package.json', 'dist/index.js'];
const ALLOW = [/^package\.json$/, /^dist\/.+\.js$/, /^dist\/.+\.js\.map$/];
const DENY = [ /^src\//, /^test\//, /^scripts\//, /^\.planning\//, /^\.claude\//, /^\.github\//, /(^|\/)\.env/, /\.tgz$/, /tsconfig/ ];
```
Required edit (one data block, D-16):
```js
const REQUIRED = ['package.json', 'dist/index.js', 'LICENSE', 'README.md', 'SECURITY.md', 'CHANGELOG.md'];
const ALLOW = [
  /^package\.json$/, /^dist\/.+\.js$/, /^dist\/.+\.js\.map$/,
  /^LICENSE$/, /^README\.md$/, /^README\.uk\.md$/, /^SECURITY\.md$/, /^CHANGELOG\.md$/,
];
```
Keep `server.json` out of ALLOW (it must not ship). `checkInstalledFiles` reads every packed file as UTF-8 and fails if any contains the repository path: READMEs and CHANGELOG must not contain an absolute local path (they will not). WR-03 fix (reject an empty or non-string expected-tools list) is the 5-line snippet in `05-REVIEW.md`; apply the same non-empty check in `smoke.mjs` `loadExpectedTools`.

### Pattern 3: server.json (verified against the registry source)

Facts read from `modelcontextprotocol/registry` (this session):
- Latest schema file in `internal/validators/schemas/` is `2025-12-11.json`; `$id` is `https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json`. `ServerDetail.required` is `["name","description","version"]`; `description` has `"maxLength":100,"minLength":1`; `name` pattern `^[a-zA-Z0-9.-]+/[a-zA-Z0-9._-]+$` (uppercase allowed). `Package.required` is `["registryType","identifier","transport"]`. `environmentVariables` is a property of **each package**, not of the server, so D-18's "declared once" must be read as "one variable, repeated in each of the two package entries" [VERIFIED: schema 2025-12-11 definitions].
- npm package entries require `version` (`ErrMissingVersionForNPM`) and it must be a specific version, not a range or a dist-tag. OCI entries **must not** have `version`, `registryBaseUrl` or `fileSha256`; the tag goes in `identifier` [VERIFIED: registries/npm.go, registries/oci.go].
- OCI registries accepted include `ghcr.io`; the image is fetched with anonymous auth, so it must be public; a 401/403 gives "private or requires authentication"; ownership is the image **config label** `io.modelcontextprotocol.server.name` compared with `!=` against the server name; multi-arch indexes are resolved by go-containerregistry [VERIFIED: oci.go].
- npm ownership: published `package.json` `mcpName` compared with `!=` to the server name [VERIFIED: npm.go lines 90-96], so `mcpName` must already be in the published 0.1.0 tarball.
```json
{
  "$schema": "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
  "name": "io.github.bateikoEd/monobank-mcp",
  "title": "Monobank",
  "description": "Read-only Monobank Personal API: accounts, jars, statements, rates, net worth.",
  "repository": { "url": "https://github.com/bateikoEd/monobank-mcp", "source": "github" },
  "version": "0.1.0",
  "packages": [
    {
      "registryType": "npm",
      "identifier": "@bateikoed/monobank-mcp",
      "version": "0.1.0",
      "runtimeHint": "npx",
      "transport": { "type": "stdio" },
      "environmentVariables": [
        { "name": "MONOBANK_TOKEN", "description": "Personal Monobank API token (read-only).", "isRequired": true, "format": "string", "isSecret": true }
      ]
    },
    {
      "registryType": "oci",
      "identifier": "ghcr.io/bateikoed/monobank-mcp:0.1.0",
      "runtimeHint": "docker",
      "transport": { "type": "stdio" },
      "environmentVariables": [
        { "name": "MONOBANK_TOKEN", "description": "Personal Monobank API token (read-only).", "isRequired": true, "format": "string", "isSecret": true }
      ]
    }
  ]
}
```
The description above is 78 characters [ASSUMED: count by eye; the guard test must assert `<= 100`]. Replace both `0.1.0` values with the version actually published when the listing is made (see Open Question 10).

### Pattern 4: mcpName and the namespace (D-17, answered)

`mcp-publisher login github` authenticates through a GitHub App, the registry reads the caller's `login` from the GitHub API and grants `fmt.Sprintf("io.github.%s/*", username)` (`github_at.go:297`), and `publish.go:53` calls `HasPermission(input.Body.Name, ...)` which for a pattern ending in `*` is `strings.HasPrefix(resource, ...)`: a plain case-sensitive comparison. `gh api user --jq .login` and `gh api users/bateikoEd` both return `bateikoEd`. Therefore `io.github.bateikoEd/monobank-mcp` is required exactly; `io.github.bateikoed/...` would be refused with the "no permission" error. Image references are the opposite: Docker/GHCR requires a lowercase repository (`docker tag` with `ghcr.io/bateikoEd/...` fails: `repository name (bateikoEd/monobank-mcp) must be lowercase`, verified locally), so the label value is mixed-case and the image path is lowercase. Confidence HIGH [VERIFIED: registry source and live `gh api`].

### Pattern 5: release-please configuration

Files (config-file mode, root package):
```json
// release-please-config.json
{
  "$schema": "https://raw.githubusercontent.com/googleapis/release-please/main/schemas/config.json",
  "release-type": "node",
  "include-component-in-tag": false,
  "bump-minor-pre-major": true,
  "packages": {
    ".": {
      "extra-files": [
        { "type": "generic", "path": "src/server.ts" },
        { "type": "generic", "path": "README.md" },
        { "type": "generic", "path": "README.uk.md" },
        { "type": "json", "path": "server.json", "jsonpath": "$.version" },
        { "type": "json", "path": "server.json", "jsonpath": "$.packages[0].version" }
      ]
    }
  }
}
// .release-please-manifest.json
{ ".": "0.1.0" }
```
- `include-component-in-tag: false` is mandatory: the strategy default is `this.includeComponentInTag = options.includeComponentInTag ?? true` [VERIFIED: release-please `src/strategies/base.ts:152`], which would tag `monobank-mcp-v0.1.0` and make release-please unable to find a `v0.1.0` baseline.
- The Node strategy updates `package.json`, `package-lock.json` / `npm-shrinkwrap.json` and `CHANGELOG.md` [VERIFIED: `src/strategies/node.ts:36,57-71`].
- Generic updater: the marker `x-release-please-version` on a line replaces a semver-looking string on that line; `x-release-please-start-version` / `x-release-please-end` bracket a block [VERIFIED: `src/updaters/generic.ts`]. In `src/server.ts` use `export const SERVER_VERSION = '0.1.0'; // x-release-please-version`. In the READMEs wrap the npx snippet in `<!-- x-release-please-start-version -->` ... `<!-- x-release-please-end -->` (valid markdown; a JSON file cannot hold such comments).
- `server.json` JSON updater can only replace a whole value with the bare version, so it can bump `$.version` and `$.packages[0].version` but not the tag inside the OCI `identifier` (see Open Question 10).
- CHANGELOG seeding: the updater inserts new entries before the first line matching `\n###? v?[0-9[]` (`DEFAULT_VERSION_HEADER_REGEX`) [VERIFIED: `src/updaters/changelog.ts:20`]. Seed `CHANGELOG.md` as `# Changelog` followed by a hand-written `## 0.1.0 (2026-12-xx)` section; the next release lands above it. A file with no version heading gets the new entry prepended under its own header.
- Baseline: release-please finds the previous release by tag. After the manual publish, create tag `v0.1.0` and a GitHub release for the published commit (`gh release create v0.1.0 --target <sha> --notes-file ...`); otherwise it would collect all 196+ historical commits. `bootstrap-sha` is a fallback only [CITED: release-please `docs/manifest-releaser.md`].
- A release PR is created only for releasable conventional commits (`feat`, `fix`, breaking, perf-type) [ASSUMED: from general release-please behaviour; docs/chore commits do not trigger one]. The first automated release therefore needs one genuine `fix:` or `feat:` after `v0.1.0`.
- Pitfall: release-please writes CHANGELOG with `*` bullets; Prettier would rewrite them to `-` and `npm run format:check` fails on the release PR. Add `CHANGELOG.md` to `.prettierignore` [ASSUMED: reasoned from Prettier markdown defaults; verify when seeding].

### Pattern 6: release.yml (shape, not final text)

```yaml
name: release
on:
  push:
    branches: [master]          # no workflow_dispatch / workflow_call: npm validates the calling workflow name
permissions:
  contents: read
concurrency:
  group: release
  cancel-in-progress: false      # never cancel a running publish
jobs:
  release-please:
    runs-on: ubuntu-latest
    permissions: { contents: write, pull-requests: write, issues: write }
    outputs:
      release_created: ${{ steps.rp.outputs.release_created }}
    steps:
      - id: rp
        uses: googleapis/release-please-action@45996ed1f6d02564a971a2fa1b5860e934307cf7 # v5.0.0
        with:
          config-file: release-please-config.json
          manifest-file: .release-please-manifest.json
  verify:
    needs: release-please
    if: needs.release-please.outputs.release_created == 'true'
    permissions: { contents: read }
    # checkout (persist-credentials: false), setup-node 24, npm ci, typecheck, lint, test, build,
    # pack-check, docker build + smoke + container-check, `npm pack`, upload-artifact tarball
  publish-npm:
    needs: verify
    permissions: { contents: read, id-token: write }
    # setup-node node-version 24, check-latest true, package-manager-cache false, NO registry-url
    # download-artifact; run: npm --version >= 11.5.1 assertion; run: npm publish ./<tarball>
  publish-image:
    needs: verify
    permissions: { contents: read, packages: write }
    # checkout, setup-qemu (insurance), setup-buildx, login-action ghcr.io (password: secrets.GITHUB_TOKEN),
    # compute tags from package.json in a `run: |` step -> GITHUB_OUTPUT, build-push-action context: .
```
- Permissions per release-please-action README: `contents: write`, `issues: write`, `pull-requests: write`; the repo setting "Allow GitHub Actions to create and approve pull requests" must be on [CITED: github.com/googleapis/release-please-action].
- Checkout in `verify`/`publish-*` defaults to the pushed SHA, which is the release merge commit that release-please tagged; no `ref:` interpolation is needed.
- Do not add `registry-url` (D-10). The npm docs' own GitHub example does include `registry-url: 'https://registry.npmjs.org'` and `package-manager-cache: false`, with no `NODE_AUTH_TOKEN` on the publish step [VERIFIED: npm/documentation trusted-publishers.mdx lines 118-129]; see Open Question 4 for the fallback if D-10's variant fails.
- `package-manager-cache: false` in publish jobs: the npm docs comment is "never use caching in release builds".
- Image tags: compute `VERSION` from `package.json` in a step (single source of truth, no expression allowlist needed), then `tags:` = `ghcr.io/bateikoed/monobank-mcp:$VERSION`, `:$MAJOR.$MINOR`, `:latest`. `docker/metadata-action` semver tags need a tag ref, which a push-to-master run does not have, so skip it. Set `org.opencontainers.image.version` via `labels:`. Use `provenance: false` and `sbom: false` (attestation signing is deferred; keeps the index to two platforms). The image path must be a hard-coded lowercase literal (`github.repository` is `bateikoEd/monobank-mcp`).
- `build-push-action` defaults to the Git context, where earlier file changes and `.dockerignore` handling differ; set `context: .` after checkout [CITED: github.com/docker/build-push-action].

### Pattern 7: Dockerfile (built and run locally, then reduced to the final form)

```dockerfile
# Build on the host architecture: the output is pure JavaScript.
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY README.md README.uk.md LICENSE SECURITY.md CHANGELOG.md ./
RUN npm run build \
 && mkdir /out \
 && npm pack --pack-destination /out \
 && npm install --prefix /app --omit=dev --ignore-scripts --no-audit --no-fund /out/*.tgz \
 && rm -rf /root/.npm

FROM node:22-alpine
LABEL io.modelcontextprotocol.server.name="io.github.bateikoEd/monobank-mcp" \
      org.opencontainers.image.source="https://github.com/bateikoEd/monobank-mcp" \
      org.opencontainers.image.licenses="MIT"
ENV NODE_ENV=production
COPY --from=build /app /app
USER node
ENTRYPOINT ["node", "/app/node_modules/@bateikoed/monobank-mcp/dist/index.js"]
```
`.dockerignore` in allowlist form, so `.env`, `.git`, `node_modules`, `.planning` can never enter the build context:
```
*
!package.json
!package-lock.json
!tsconfig.json
!tsconfig.build.json
!src
!README.md
!README.uk.md
!LICENSE
!SECURITY.md
!CHANGELOG.md
```
Verified locally this session (Docker Desktop 29.1.3, buildx 0.30.1, context built from `git archive HEAD` so no untracked file such as `.env` was ever in play):
- Build succeeded in about 14 s; `npm pack` inside the build listed 74 files (placeholder docs included).
- `docker run --rm --entrypoint id`: `uid=1000(node) gid=1000(node)`; `Config.User` is `node`.
- Handshake `printf '<initialize>' | docker run -i --rm image`: stdout is a clean JSON-RPC result (`serverInfo.version` `0.0.0`, confirming the hard-coded version); stderr carries only the no-token warning.
- `docker run -i --rm -e CANARY_X image` forwards the variable at run time (`has=yes` inside) and the canary string appears in zero lines of `docker image inspect` plus `docker history --no-trunc`.
- `docker history` shows only: ENTRYPOINT, USER, COPY /app, ENV NODE_ENV, LABEL on top of the base image; no ARG and no token.
- `--read-only --cap-drop=ALL --security-opt no-new-privileges` still handshakes; stdin EOF exits 0 (so `docker run -i --rm` cleans up when the client closes stdin).
- `docker buildx build --platform linux/amd64,linux/arm64` builds a manifest list. Without a `RUN` in the final stage nothing executes under emulation; `setup-qemu-action` is cheap insurance only [ASSUMED: not provable on Docker Desktop, which ships binfmt emulation].
- `docker tag ghcr.io/bateikoEd/...` fails: lowercase rule confirmed.
- Production dependency set is 3 packages with no install scripts and no `os`/`cpu` constraints [VERIFIED: package-lock.json check], so the arm64 image needs no native build.
- Drop the `# syntax=docker/dockerfile:1` line: nothing needs a newer frontend and it adds a floating remote dependency.

### Pattern 8: smoke.mjs command override (smallest change)

Verified: `npx --yes @modelcontextprotocol/inspector@^2 --cli docker run -i --rm <image> --method tools/list --format json --connect-timeout 15000` with an `env -i PATH HOME` environment printed the tool list and exited 0; the Inspector does not swallow docker's `-i`/`--rm` flags.

Changes to `scripts/smoke.mjs` (current relevant lines: arg loop 57-78, `inspect` args 94-105, `exit` handler 129):
1. `let SERVER_COMMAND = [process.execPath, ENTRY];` and in `preflight()` treat `--` as "the rest is the server command": `SERVER_COMMAND = argv.slice(i + 1)`; refuse if empty.
2. Refuse (exit 2) if any element of the override matches `/MONOBANK_TOKEN|MONOBANK_API_BASE_URL/` (keeps D-06's "token unset" invariant even for `-e MONOBANK_TOKEN`).
3. Run the `dist/index.js` existence check only for the default command.
4. In `inspect()` replace `process.execPath, ENTRY` with `...SERVER_COMMAND`.
5. WR-01: `child.on('exit', ...)` becomes `child.on('close', ...)`.
Invocation: `node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci`. The 27 checks are unchanged (initialize, tools/list, per-tool annotations, 3 token-tool config errors); each Inspector call starts one container (5 calls). The child env stays `{PATH, HOME}`, enough for the Docker CLI on a Linux runner and on macOS.

`test/helpers/spawn.ts` needs the same `exit` to `close` switch at its two handlers (`runRawSession` line 97 and `runNodeScript` line 138). Both children are direct `node` processes that stop after stdin ends, so `close` does not hang. Existing consumers of `exitMs` (`test/e2e/stdio.test.ts:181-188`) assert `>= 0` and `< 2000`, which `close` satisfies. `close` waits for the pipes: a grandchild holding stdout open would delay it, which is why smoke keeps its 120 s timer. WR-02 (SIGINT/SIGTERM cleanup) is optional; note for the docker case that killing the `docker run -i` client closes stdin, the server exits on EOF and `--rm` removes the container.

### Pattern 9: container-check.mjs (extra assertions, D-06)

A new dev/CI script (Node built-ins only, child env `{PATH, HOME}`), `node scripts/container-check.mjs <image>`:
1. `docker image inspect --format '{{.Config.User}}'` is `node` (not empty, `0`, `root`); `docker run --rm --entrypoint id <image> -u` prints `1000`.
2. `Config.Env` has no entry containing `MONOBANK`; `docker history --no-trunc --format '{{.CreatedBy}}'` contains neither `MONOBANK` nor an `ARG` instruction.
3. Token-not-in-layers regression: build the CI image with `--build-arg MONOBANK_TOKEN=<canary>`; the build only warns that the arg is unconsumed, and the check asserts the canary string is absent from `docker image inspect` and `docker history --no-trunc` output. If anyone later adds `ARG MONOBANK_TOKEN` plus `ENV`, the canary appears and the check fails. (Do not rely on grepping `docker save`: with the containerd image store layers can be compressed.)
4. `Config.Labels["io.modelcontextprotocol.server.name"]` equals `package.json` `mcpName`; `Config.Entrypoint` is the exec form starting with `node` (no `npm`, no `sh`).
5. `docker run --rm --entrypoint sh <image> -c 'find /app/node_modules/@bateikoed/monobank-mcp -type f'` contains no `src/`, `test/`, `.env*`, `tsconfig*`, `.planning`.

`ci.yml` gets a `container` job (`contents: read`, no new actions): checkout, setup-node (Inspector floor), `docker build -t monobank-mcp:ci .` (amd64 only on PRs), `node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci`, `node scripts/container-check.mjs monobank-mcp:ci`. It needs no `npm ci`, which also keeps the guard's STEP_ORDER "each exactly once" assertion valid. The aggregate `ci` job changes to `needs: [test, container]` and must check both results through `env:`; the guard asserts on `needs: [test]` and `needs.test.result` must be updated in the same plan.

### Pattern 10: Workflow guard rewrite (WR-04 and release.yml)

Current guard facts read this session: `ALLOWED_EXPRESSIONS = ['matrix.node', 'github.workflow', 'github.ref', 'needs.test.result']`; the interpolation test only inspects lines beginning `run:` (`workflow.split('\n').filter((line) => line.trim().startsWith('run:'))`); it asserts `expect(workflow).not.toContain(': write')` and the literal `actions/checkout@v7` / `actions/setup-node@v7`.
Recommended design: a small line-oriented parser (no YAML dependency) that records, for every `${{ expr }}`, the YAML key of its line or `run-block` when inside a `run: |` block (track `runIndent`, as in the `05-REVIEW.md` snippet). Rules:
- No expression inside `run` or a `run:` block scalar, ever; shell code reads values through `env:`.
- Per-expression allowed keys: `github.ref` and `github.workflow` only on a `group:` line; `matrix.node` only on `node-version:`/`name:`; `needs.*.result` and `needs.*.outputs.*` only in `env:` values or `if:`; `secrets.GITHUB_TOKEN` only on a `password:` line (login-action) in release.yml; `github.actor` only on `username:`.
- Per-file expectations: ci.yml keeps top-level `permissions:\n  contents: read`, no `: write`, plain `push`/`pull_request` triggers, and `uses:` pinned to the `@v7` tags. release.yml: top-level `contents: read`; a job to permissions map asserted exactly (release-please: contents/pull-requests/issues write; verify: contents read; publish-npm: contents read + `id-token: write`; publish-image: contents read + `packages: write`); `id-token: write` appears only in `publish-npm`, `packages: write` only in `publish-image`, `contents: write` only in `release-please`; every `uses:` matches `@[0-9a-f]{40} # v\d`; every checkout has `persist-credentials: false`; forbidden literals `pull_request_target`, `workflow_run`, `workflow_dispatch`, `registry-url`, `NPM_TOKEN`, `NODE_AUTH_TOKEN`, `MONOBANK_TOKEN`; `publish-npm` has `package-manager-cache: false` and no `npm ci`/`actions/cache`; `on:` is exactly `push` to `branches: [master]`.
- The forbidden-literal trick (built from parts) is already used by the current test so the test file does not trip itself; keep it.

### Anti-Patterns to Avoid

- **Interpolating anything into `run:`:** pass through `env:`. Even trusted outputs belong in `env:`.
- **`workflow_dispatch`/`workflow_call` on release.yml:** npm validates the calling workflow's name, so these can cause trusted-publisher mismatches [CITED: docs.npmjs.com/trusted-publishers limitations].
- **A `pull_request_target` publish workflow, or self-hosted runners for publishing:** both warned against in the registry's GitHub Actions guide and unsupported by npm trusted publishing.
- **Running Inspector or `npm ci` inside a job that holds `id-token`/`packages: write`.**
- **Putting the token in `docker run` args, `ENV`, `ARG`, or a README `args` array** (D-02).
- **Using `latest` for the registry `version` field:** the schema rejects it; and OCI entries carry no `version` at all.
- **Letting release-please manage `.dockerignore`/Dockerfile versions:** the image takes its version from the tarball and its tag from the workflow.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Release PRs, changelog, tags, GitHub Releases | custom scripts | release-please-action v5 | handles conventional commits, lockfile, manifest |
| npm credentials in CI | `NPM_TOKEN` secret | npm trusted publishing (OIDC) | short-lived credentials; provenance for free |
| Multi-arch image assembly | manual per-arch pushes | `docker/build-push-action` with `platforms:` | builds the manifest list |
| Registry metadata validation | custom schema runner | `mcp-publisher validate` locally plus a small invariants test | the registry runs the real validators on publish |
| Secret scanning | custom grep | gitleaks 8.30.1, plus a user-run pickaxe search for the real token | rules maintained upstream; the pickaxe catches the one secret that matters |
| Version syncing | hand edits across 6 files | release-please extra-files markers | removes drift |

**Key insight:** the risky part of this phase is not code, it is ordering and one-way actions (name claim, licence, public history, registry namespace). Encode every invariant as a text-level test and every irreversible step as a human-gated checkpoint with a verification command.

## Runtime State Inventory

Not a rename/refactor phase: omitted. One related state note: the hard-coded `SERVER_VERSION = '0.0.0'` (`src/server.ts:14`) is a stored-in-source version that must be converted to a release-please marker, and the Phase 5 `pack-check` scratch package uses `version: '0.0.0'` independently (unaffected).

## Common Pitfalls

### Pitfall 1: Trusted publisher expires before it is used
**What goes wrong:** "A newly created trusted publisher configuration must complete its first successful publish within 2 days ... it expires and can no longer be used or edited" [VERIFIED: npm/documentation trusted-publishers.mdx:232-234].
**Why:** attaching the publisher right after the manual 0.1.0 publish, then waiting weeks for the first releasable commit.
**How to avoid:** attach it only when a release PR exists and is ready to merge; merge within the window. If it expires, delete and recreate.
**Warning signs:** `ENEEDAUTH` / 404 on `npm publish` in CI.

### Pitfall 2: The Allowed-actions box
**What goes wrong:** "Configurations created after Sep 03, 2026 are automatically set to allow `npm stage publish`, and you can choose whether to also permit direct publishing with `npm publish`" and the setup field is "Allowed actions (required) ... At least one must be selected" [VERIFIED: trusted-publishers.mdx:92,401]. Leaving `npm publish` unticked makes the workflow's `npm publish` fail.
**How to avoid:** tick `npm publish` in the UI, or use the CLI: `npm trust github @bateikoed/monobank-mcp --file release.yml --repo bateikoEd/monobank-mcp --allow-publish` (npm 11.15+, needs account 2FA; `npm trust github --help` confirmed on local npm 11.20.0). Verify with `npm trust list @bateikoed/monobank-mcp`. `npm stage publish` is an alternative that needs a human 2FA approval per release; not used here.

### Pitfall 3: Registry name case
Use `io.github.bateikoEd/...` (see Pattern 4). A lowercase `mcpName` would fail at the "You do not have permission to publish this server" step.

### Pitfall 4: OCI package shape and visibility
**What goes wrong:** adding `version` to the OCI package entry is rejected; a private GHCR package is rejected ("private or requires authentication"); the label missing from the *image config* is rejected (annotations on the index are not what is read).
**How to avoid:** tag in `identifier`; `LABEL` in the Dockerfile (verified present in `Config.Labels`); after the first push GHCR packages start private ("the default visibility is private" [CITED: docs.github.com container registry]) so set the package public in GitHub (Package settings, Danger Zone) and verify anonymously with an empty Docker config: `DOCKER_CONFIG=$(mktemp -d) docker pull ghcr.io/bateikoed/monobank-mcp:<tag>`. Linking via `org.opencontainers.image.source` is already in the Dockerfile; the page says the package then inherits repository access permissions, not necessarily visibility.

### Pitfall 5: CI does not run on release PRs
**What goes wrong:** "events triggered by the `GITHUB_TOKEN` will not create a new workflow run" [CITED: release-please-action README]. The release PR opened by `release-please` with the default token never triggers `ci.yml`, so a required `ci` check stays "expected" and blocks merging (except for an admin who bypasses).
**How to avoid:** see Open Question 5; the publish flow itself is unaffected because it runs inside the same workflow run on the merge push.

### Pitfall 6: Tag naming and baseline
`include-component-in-tag` must be `false` (Pattern 5) and a `v0.1.0` tag plus GitHub release must exist for the manually published commit, or the first release PR will list every historical commit.

### Pitfall 7: serverInfo reports 0.0.0
`src/server.ts:14` is `export const SERVER_VERSION = '0.0.0';` and it feeds `serverInfo` and the User-Agent (`src/index.ts:50` uses `${SERVER_NAME}/${SERVER_VERSION}`). Add the marker and a unit test `SERVER_VERSION === package.json.version`. This must land before the manual 0.1.0 publish.

### Pitfall 8: Prettier vs generated files
CHANGELOG.md (release-please bullet style) must be in `.prettierignore`; `server.json` and the manifest are updated by release-please with plain JSON that Prettier accepts; check `npm run format:check` on a simulated release-please edit before relying on it.

### Pitfall 9: Provenance claims
Provenance is generated only for OIDC publishes from a public repo of a public package [CITED: trusted-publishers.mdx:276-284]. The manual 0.1.0 publish has none; the repo being public first is still required for the later automated publishes. Do not promise "0.1.0 has provenance" in README or SECURITY.md.

### Pitfall 10: Docker under Claude Desktop (macOS)
Claude Desktop launched from the Dock gets a minimal PATH (launchd `/usr/bin:/bin:/usr/sbin:/sbin`), so bare `docker`/`npx`/`node` are not found [CITED: eseospace.com, medium nvm write-up, modelcontextprotocol discussion 325; MEDIUM, cannot be tested from this agent]. On this machine `docker` exists as `/usr/local/bin/docker` (symlink into Docker.app) and `/opt/homebrew/bin/docker` (Homebrew), and `~/.docker/config.json` uses `credsStore: desktop` [VERIFIED: local `ls -l`]. So: (a) README tells the user to run `which docker` and put that absolute path in `command`; (b) tell them to `docker pull <image>` once in a terminal first, because a pull from inside Claude Desktop may need `docker-credential-desktop` on PATH and prints progress noise during the handshake [ASSUMED: that `docker run` of a locally present image never invokes the credential helper]; (c) `-i` yes, `-t` never (a TTY corrupts the stream); (d) `docker run` does not refresh `:latest`, so updating means `docker pull` again. Config path on macOS: `~/Library/Application Support/Claude/claude_desktop_config.json` (Windows `%APPDATA%\Claude\claude_desktop_config.json`, Linux `~/.config/Claude/claude_desktop_config.json`); logs `~/Library/Logs/Claude/mcp*.log`; restart Claude Desktop fully after edits [CITED: modelcontextprotocol.io/docs/develop/connect-local-servers].

### Pitfall 11: `claude mcp add` leaks
`claude mcp add [options] <name> -- <command> [args...]`; env with `-e KEY=value`; scopes `local` (default, stored in `~/.claude.json`), `project` (`.mcp.json`, committed), `user`. If the server name directly follows `--env`, it is parsed as another pair, so put the name first or place `--transport stdio` between [CITED: code.claude.com/docs/en/mcp; local `claude mcp add --help` confirms `-e, --env <env...>`]. Existing `src/errors.ts:171` already suggests `claude mcp add monobank -e MONOBANK_TOKEN=<your token> -- <command that starts this server>`. README must warn that the literal token lands in shell history and `~/.claude.json`, must never be used with `--scope project` (a committed `.mcp.json`), and may use `.mcp.json` env expansion `${MONOBANK_TOKEN}` instead [CITED: same page: `${VAR}` and `${VAR:-default}` expand in `command`, `args`, `env`, `url`, `headers`]. Docker variant: `claude mcp add monobank -e MONOBANK_TOKEN="$MONOBANK_TOKEN" -- docker run -i --rm -e MONOBANK_TOKEN ghcr.io/bateikoed/monobank-mcp:latest`.

### Pitfall 12: Ukrainian README
`README.uk.md` is auto-packed (Pattern 2), so pack-check must allow it. npm's package page renders only `README.md`: make the language link in README.md an absolute GitHub URL, and in README.uk.md link back absolutely to the English file as source of truth. Keep every code block, env var name, command and JSON identical to English and pure ASCII (copy-paste of typographic quotes or Cyrillic lookalike letters into JSON breaks setups); only prose is translated. A test can assert both files contain the same number of fenced code blocks and the same JSON snippets, and the same count of `##` headings. Prettier will format both files; no emoji (project rule).

### Pitfall 13: Personal data goes public with the history
195 of the commits carry a personal Gmail address as author/committer email (`git log --all --format='%ae'`, address not repeated here because this file will be public), plus one noreply identity. Eleven references across four `.planning/phases/*` files contain the author's local home-directory path. Fixtures and Phase 3 plan text contain `SENTINEL-IBAN-UA213223130000026007233566001`-style values: the prefix says synthetic, but they are IBAN-shaped. These are user decisions (Open Question 6), not blockers for the plans.

## Code Examples

### Branch protection check, human-gated (D-15)
```bash
# Source: GitHub REST "Update branch protection" (contexts is marked closing-down; use checks)
gh api -X PUT repos/bateikoEd/monobank-mcp/branches/master/protection --input - <<'JSON'
{
  "required_status_checks": { "strict": false, "contexts": [], "checks": [ { "context": "ci", "app_id": -1 } ] },
  "enforce_admins": false,
  "required_pull_request_reviews": null,
  "restrictions": null
}
JSON
gh api repos/bateikoEd/monobank-mcp/branches/master/protection/required_status_checks --jq '.checks[].context'   # expect: ci
```
Free-plan private repos cannot use branch protection (Phase 5 saw a 404); it becomes available once the repo is public [CITED: docs.github.com "Protected branches are available in public repositories on GitHub Free"]. `enforce_admins: false` lets the maintainer merge a release PR whose `ci` never reported (Open Question 5). `app_id: -1` allows any app to provide the check [CITED: same page].

### Enable private vulnerability reporting (D-13)
```bash
gh api -X PUT repos/bateikoEd/monobank-mcp/private-vulnerability-reporting   # 204, admin only
gh api repos/bateikoEd/monobank-mcp/private-vulnerability-reporting --jq .enabled   # true
```
[CITED: docs.github.com REST repos]. UI route: Settings, Code security, Private vulnerability reporting.

### Secret and history scan before flipping visibility (D-14)
```bash
brew install gitleaks                       # 8.30.1
gitleaks git --redact -v .                  # history only; does not read the untracked .env
# one real-token check, user-run, token never printed (kept outside the repo like the live-validation script):
node --env-file=.env -e 'const{execFileSync:x}=require("node:child_process");const t=process.env.MONOBANK_TOKEN;if(!t)process.exit(2);const o=x("git",["log","--all","--oneline","-S"+t]).toString();console.log(o===""?"token not found in any commit":"FOUND in commits (shas only):\n"+o.replace(/ .*/g,""))'
git branch -a                                # every remote branch becomes public with the repo
git ls-files .claude .planning               # review; .claude/worktrees and .gsd are ignored
```
Agents must not run the second command (a hook blocks commands that mention `.env`); it is a user-run step. gitleaks has no Monobank rule, which is why the pickaxe search for the actual token matters. Tracked-tree greps run this session found no token-shaped strings, no `Bearer`/`api_key` style assignments, no `.env`/key/credential files ever added in history, and an IBAN-shaped match only in `SENTINEL-` fixtures and the Phase 3 plan.

### Claude Desktop snippets (README), both keep the token out of `args`
```json
{ "mcpServers": { "monobank": {
  "command": "npx",
  "args": ["-y", "@bateikoed/monobank-mcp@0.1.0"],
  "env": { "MONOBANK_TOKEN": "paste-your-token-here" } } } }
```
```json
{ "mcpServers": { "monobank": {
  "command": "/usr/local/bin/docker",
  "args": ["run", "-i", "--rm", "-e", "MONOBANK_TOKEN", "ghcr.io/bateikoed/monobank-mcp:latest"],
  "env": { "MONOBANK_TOKEN": "paste-your-token-here" } } } }
```
The nvm-style PATH workaround: absolute path to `npx` from `which npx` and `"env": {"PATH": "<dir of node>:/usr/bin:/bin"}` so the `#!/usr/bin/env node` shebang resolves. Docker snippet uses `:latest` because the first image is only built by the first automated release (Open Question 12); the npx snippet is pinned and marker-managed, following the MCP docs advice to pin an exact version.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Long-lived `NPM_TOKEN` | npm trusted publishing (OIDC), npm CLI >= 11.5.1, Node >= 22.14 | 2025, GA | no stored token, automatic provenance |
| `contexts` in branch protection | `checks: [{context, app_id}]` | docs show "closing down notice" | use `checks` |
| release-please-action v4 (node20) | v5.0.0 (node24) | 2026-04-22 | breaking only for runtimes; same inputs |
| `docker/*` actions v3/v5 era | login v4, buildx v4, build-push v7, qemu v4 | 2026 | pins above |
| npm `publish` only | `npm stage publish` (human 2FA approval) also available | configs created after 2026-09-03 default to stage-only | tick `npm publish` explicitly |

**Deprecated/outdated:** npm 10.x on Node 22 cannot do OIDC publishing (use Node 24's npm); `registry-url` in setup-node is optional for OIDC (the npm docs example still sets it).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Omitting `registry-url` (D-10) still allows OIDC `npm publish`; the official example includes it | Pattern 6, OQ4 | First automated publish fails; fix is one line plus rerun inside the 2-day window |
| A2 | `npm publish ./file.tgz` (tarball from a prior job) still generates provenance via OIDC | Pattern 6 | No provenance badge; fall back to build-in-job like the npm docs example |
| A3 | release-please opens a release PR only for releasable commits (feat/fix/breaking), not docs/chore | Pattern 5 | First automated release needs a different trigger |
| A4 | CHANGELOG `*` bullets would fail `prettier --check`; `.prettierignore` fixes it | Pitfall 8 | Release PR fails `format:check`; trivial to fix |
| A5 | `docker run` of an already-pulled image never calls `docker-credential-desktop` | Pitfall 10 | README advice slightly off; pre-pull still harmless |
| A6 | No QEMU is needed because the arm64 final stage runs nothing | Pattern 7 | Future `RUN` in final stage needs QEMU; the action is kept as insurance |
| A7 | Claude Desktop from the Dock has minimal PATH so absolute `docker` is required | Pitfall 10 | README gives an unnecessary but harmless workaround |
| A8 | `server.json` description of about 78 characters is under 100 | Pattern 3 | Guard test catches it |
| A9 | Unrelated npm `mcp-publisher` package is not what the registry docs mean | Package audit | None (not used) |
| A10 | `repository.url` casing must match `bateikoEd` exactly for provenance | Pattern 1 | Publish error 422 or 404 on first OIDC publish |

## Open Questions (unresolved items are resolved by plan checkpoints: OQ4 in 06-09 Task 1, OQ5 in 06-06 Task 1, OQ6 in 06-07 Task 1, OQ7 and OQ8 in 06-02 Task 1)

1. **mcpName case sensitivity (D-17)**
   - Answer: **RESOLVED.** Case-sensitive; use `io.github.bateikoEd/monobank-mcp` (Pattern 4, source-verified).

2. **OCI label and ownership validation (D-18)**
   - Answer: **RESOLVED.** `LABEL io.modelcontextprotocol.server.name="io.github.bateikoEd/monobank-mcp"` in the image config; OCI entries have no `version`; public anonymous pull required (Pattern 3, Pitfall 4).

3. **Trusted-publisher bootstrap order for a new scoped package**
   - Answer: **RESOLVED.** The package must exist first (`npm trust` docs: "must already exist on the npm registry"), so manual 0.1.0 first; then attach the publisher (UI or `npm trust github ... --allow-publish`) only when the first release PR is ready, because it expires in 2 days.

4. **Does the OIDC publish work without `registry-url` (D-10)?**
   - What we know: npm docs example sets `registry-url` and no token; npm uses the default registry otherwise.
   - What's unclear: cannot be exercised without a real publish.
   - Recommendation: **UNRESOLVED (needs the first real publish).** Follow D-10; the plan's checkpoint lists the fallback (add `registry-url` to the `publish-npm` setup-node step and drop the guard's `registry-url` ban for that job only).

5. **CI on release-please PRs vs required `ci` check**
   - What we know: `GITHUB_TOKEN`-created PRs do not trigger workflows; `enforce_admins: false` lets the owner merge anyway.
   - Options: (a) default token plus admin merge (zero secrets, recommended default; the release PR only changes version metadata and master was green); (b) fine-grained PAT or GitHub App token for release-please (CI runs, one more credential to rotate); (c) a `workflow_dispatch` run of ci on the release branch (adds a trigger the guard forbids).
   - **UNRESOLVED: user decision.** Plan a `checkpoint:decision`; default (a).

6. **Personal email address and local paths in public history**
   - What we know: see Pitfall 13. Rewriting history (for example `git filter-repo --mailmap`) must happen before the visibility flip and changes every SHA; GitHub's "keep my email private" only affects future commits.
   - **UNRESOLVED: user decision.** Plan a `checkpoint:decision` before D-14's flip: accept, or rewrite and force-push (then re-run the scan).

7. **Does the npm scope `@bateikoed` belong to the user?**
   - What we know: `npm view @bateikoed/monobank-mcp` is 404 (name unclaimed); `npm whoami` fails here (not logged in, expected); the web profile probe was blocked (403), so scope ownership is unknown.
   - **UNRESOLVED: user confirms** that the npm username or org `bateikoed` exists. If not, the first publish fails and D-09 needs a scope change (a one-way identifier, also in README, `server.json`, Docker tarball path).

8. **LICENSE copyright holder name**
   - Needs the legal or display name for `Copyright (c) 2026 <holder>`.
   - **UNRESOLVED: user input** (default suggestion: the GitHub display name already in public commit metadata).

9. **The first automated release needs a releasable commit**
   - **RESOLVED (plan content).** After `v0.1.0`, include one genuine `fix:` (candidate: anything real discovered in the Claude Desktop in-chat check); success criterion 4 is verified only when that release PR is merged and `npm view @bateikoed/monobank-mcp provenance`-style checks pass.

10. **OCI tag inside `server.json` cannot be bumped by release-please**
    - What we know: JSON updater replaces a whole value; the generic updater needs a marker line, impossible in JSON.
    - **RESOLVED (recommendation).** release-please bumps `$.version` and `$.packages[0].version`. Add `scripts/sync-server-json.mjs` (run by the maintainer just before `mcp-publisher publish`, with `--check` mode) that sets the OCI tag from `package.json`; unit test asserts name/mcpName/description/versions and only that the OCI tag is a semver or `latest` tag with the right prefix.

11. **D-14 rationale (provenance for 0.1.0)**
    - **RESOLVED (correction).** A manual local publish has no provenance; keep the decision (public first, manual 0.1.0) but drop the claim from docs.

12. **README docker tag**
    - **RESOLVED (default).** `:latest` in the README snippet, pinned tags documented as the reproducible option, because no 0.1.0 image exists unless a one-off image build is added; default is not to add one (the first image comes from the first automated release, and the registry listing follows it). Planner may add a manual image build for 0.1.0 if the user wants a pinned snippet in the 0.1.0 README.

13. **Does Claude Desktop on macOS need an absolute `docker` path?**
    - **RESOLVED (documented, user-verified):** yes when launched from the Dock (MEDIUM). The real in-chat check in Claude Desktop remains a user step (already an open Phase 1 item).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Docker engine and buildx | Dockerfile verification | yes | 29.1.3, buildx 0.30.1 | CI runner has Docker |
| gh CLI (authenticated) | repo settings checks, tag lookups | yes | login `bateikoEd` | web UI |
| Node / npm (local) | pack-check, `npm trust` | yes | Node 26.13.1, npm 11.20.0 (supports `npm trust github`) | none needed |
| npm login | manual 0.1.0 publish | no (`npm whoami` ENEEDAUTH) | n/a | user logs in; agents never handle credentials (D-09) |
| gitleaks | history scan | no | brew 8.30.1 available | `docker run ghcr.io/gitleaks/gitleaks` against a mounted `.git` only |
| mcp-publisher | registry publish | no | v1.8.21 on GitHub, `brew install mcp-publisher` | binary download from registry releases |
| claude CLI | `claude mcp add` doc verification | yes | 2.1.326 | n/a |
| `timeout` command | n/a | no (macOS) | n/a | do not use in scripts; use Node timers |

**Missing with no fallback:** none for planning. npm login, GitHub UI actions, GHCR visibility and Claude Desktop are human-gated by design.

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | vitest 5.1.2 (`npm test` runs `vitest run`; global setup builds `dist` first) |
| Config file | `vitest.config.ts` (`include: test/**/*.test.ts`, 15 s timeout, network stubbed) |
| Quick run command | `npx vitest run test/unit/<file>.test.ts` (baseline `ci-workflow.test.ts`: 7 tests pass in about 1 s [VERIFIED]) |
| Full suite command | `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build && npm run smoke && npm run pack-check` plus, with Docker: `docker build -t monobank-mcp:ci . && node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci && node scripts/container-check.mjs monobank-mcp:ci` |

### Phase Requirements to Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| PKG-01 | `private` absent, name, bin, version 0.1.0, license, repository, mcpName, publishConfig access public | unit (text/JSON) | `npx vitest run test/unit/package-metadata.test.ts` | Wave 0 |
| PKG-01 | Packed tarball installs and `npx` handshake works | integration | `npm run build && npm run pack-check` | exists (policy edit needed) |
| PKG-01 | `SERVER_VERSION` equals package.json version | unit | `npx vitest run test/unit/package-metadata.test.ts` | Wave 0 |
| PKG-04 | LICENSE, SECURITY.md, CHANGELOG present and listed in `files`; tarball contains them | unit + integration | `npx vitest run test/unit/package-metadata.test.ts`; `npm run pack-check` | Wave 0 |
| PKG-03 | README snippets parse as JSON, docker snippet `args` has `-e MONOBANK_TOKEN` and no `=`value, required sections present, uk heading and code-block parity | unit | `npx vitest run test/unit/readme.test.ts` | Wave 0 |
| PKG-05 | release.yml permissions map, pins, no forbidden literals, no expressions in `run` blocks; ci.yml unchanged strictness | unit | `npx vitest run test/unit/ci-workflow.test.ts` | exists, to be reworked |
| PKG-05 | release-please config (`include-component-in-tag` false, extra-files) and manifest equal package version | unit | `npx vitest run test/unit/release-config.test.ts` | Wave 0 |
| PKG-06 | server.json name equals mcpName, description at most 100, no `version` on OCI entry, env var `isSecret` true in both packages, schema URL | unit | `npx vitest run test/unit/server-json.test.ts` | Wave 0 |
| PKG-07 | Dockerfile invariants (`USER node`, exec-form `node` ENTRYPOINT, no ARG/ENV MONOBANK, LABEL equals mcpName, no syntax line needed), `.dockerignore` allowlist begins with `*`, excludes `.env` | unit | `npx vitest run test/unit/dockerfile.test.ts` | Wave 0 |
| PKG-07 | Container passes the 27-check smoke with token unset | integration (needs Docker) | `docker build -t monobank-mcp:ci . && node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci` | Wave 0 (smoke override) |
| PKG-07 | Non-root, no token in history/inspect, label, no stray files | integration (needs Docker) | `node scripts/container-check.mjs monobank-mcp:ci` | Wave 0 |
| carryover WR-01 | `close` instead of `exit` in smoke and spawn helper | unit (text assertion) + existing e2e | `npx vitest run test/e2e/stdio.test.ts test/unit/spawn-guard.test.ts` | exists |
| carryover WR-03 | pack-check and smoke reject empty expected-tools file | script exit code | `node scripts/pack-check.mjs --expected <empty.json>` exits non-zero | Wave 0 |

Manual-only (justified: external state or one-way actions): npm login and `npm publish`, `v0.1.0` tag and release, trusted-publisher attach (verify with `npm trust list`), first release PR merge and the resulting provenance badge, GHCR package visibility (verify anonymous pull), `mcp-publisher publish` (verify `curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.bateikoEd/monobank-mcp"`), repo visibility flip, branch protection (verify via `gh api`), private vulnerability reporting (verify `gh api ... --jq .enabled`), real Claude Desktop in-chat check.

### Sampling Rate
- **Per task commit:** `npx vitest run <the touched test file>` (each under 5 s).
- **Per wave merge:** `npm run typecheck && npm run lint && npm run format:check && npm test && npm run build && npm run pack-check`; Docker plans also run the container smoke and container-check.
- **Phase gate:** full suite green plus all human-gated verification commands recorded in a verification note before `/gsd-verify-work`.

### Wave 0 Gaps
- [ ] `test/unit/package-metadata.test.ts` (PKG-01, PKG-04, version sync)
- [ ] `test/unit/server-json.test.ts` (PKG-06)
- [ ] `test/unit/readme.test.ts` (PKG-03, D-02 snippet guard)
- [ ] `test/unit/dockerfile.test.ts` (PKG-07)
- [ ] `test/unit/release-config.test.ts` (PKG-05)
- [ ] `scripts/container-check.mjs` and the `smoke.mjs` override (PKG-07)
- [ ] rework `test/unit/ci-workflow.test.ts` into the parser design (WR-04) before `release.yml` exists
- No new framework install; all tests use vitest and Node built-ins (no YAML or schema library).

## Security Domain

`security_enforcement` is not disabled in `.planning/config.json` (key absent), so this section applies.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V1 Architecture / V14 Configuration | yes | least-privilege workflows, pinned actions, guard tests, SHA pins in release.yml |
| V2 Authentication | yes (CI to npm, CI to GHCR, maintainer to registry) | OIDC trusted publishing, `GITHUB_TOKEN`, GitHub device login; no long-lived credentials |
| V4 Access Control | yes | job-scoped permissions; branch protection requiring `ci`; private vulnerability reporting |
| V5 Input Validation | yes (CI) | no expression interpolation into shell; values pass through `env:` |
| V6 Cryptography | no | provenance and OIDC are platform-provided; nothing hand-rolled |
| V10 Malicious Code / supply chain | yes | `npm ci --ignore-scripts` in Docker, no `npm ci`/Inspector in credentialed jobs, exact-version pins in docs |

### Known Threat Patterns

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Token baked into an image layer or `docker history` | Information disclosure | no ARG/ENV/COPY of the token; canary build-arg regression check; run-time `-e MONOBANK_TOKEN` only (D-02) |
| Token in the process list via `docker run -e KEY=value` | Information disclosure | README uses name-only `-e`, value in the client `env` block; unit test parses snippets |
| Script injection through workflow expressions (branch names, outputs) | Tampering / EoP | no `${{ }}` in `run`, allowlist per key, guard test over block scalars (WR-04) |
| OIDC token abused by build-time dependency code | EoP | tarball built and verified in a read-only job; `publish-npm` runs only `npm publish` |
| Over-broad `GITHUB_TOKEN` | EoP | top-level `contents: read`, per-job grants asserted by test |
| Unpinned third-party actions / Inspector fetched unpinned | Tampering | SHA pins in release.yml; Inspector never in a credentialed job; consider exact Inspector pin |
| Registry namespace or name squatting | Spoofing | `mcpName` ownership checks on npm and OCI; GitHub auth case-sensitive namespace; claim the npm name with the manual publish |
| Secrets or personal data in public history | Information disclosure | gitleaks plus real-token pickaxe scan, `.planning`/`.claude` review, email/rewrite decision, allowlist `.dockerignore` |
| Token pasted into chat or committed in `.mcp.json` | Information disclosure | README and server `instructions` already say never paste; warn against `--scope project` with a literal token |
| Malicious fork PR reaching publish credentials | EoP | release.yml triggers only on `push` to master; no `pull_request_target`; no secrets used (OIDC and `GITHUB_TOKEN` only) |

## Sources

### Primary (HIGH confidence)
- github.com/modelcontextprotocol/registry (read via `gh api`): `internal/auth/jwt.go` (`HasPermission`, `isResourceMatch`), `internal/api/handlers/v0/publish.go:53`, `.../auth/github_at.go:286-310`, `.../auth/github_oidc.go:427-431`, `internal/validators/validators.go` (name regex), `registries/oci.go`, `registries/npm.go`, `schemas/2025-12-11.json`, docs `official-registry-requirements.md`, `generic-server-json.md`
- github.com/npm/documentation `trusted-publishers.mdx` (raw, lines 35-60, 84-135, 225-236, 264-284, 399-401)
- github.com/googleapis/release-please source: `src/strategies/base.ts:152`, `node.ts`, `updaters/changelog.ts`, `updaters/generic.ts`; `action.yml@v5.0.0`; release notes v5.0.0
- Local verification: `npm pack --dry-run` file-inclusion experiment, Docker build and run, Inspector CLI over `docker run`, `gh api` for release tags and SHAs, `npm view`, nodejs.org dist index, repo files read (`scripts/smoke.mjs`, `scripts/pack-check.mjs`, `test/unit/ci-workflow.test.ts`, `test/helpers/spawn.ts`, `.github/workflows/ci.yml`, `package.json`, `05-REVIEW.md`)

### Secondary (MEDIUM confidence)
- modelcontextprotocol.io registry quickstart, package-types, authentication, github-actions pages
- docs.npmjs.com/trusted-publishers; unpkg `npm@12.2.2` `npm-trust.md` (`npm trust github`, 11.15.0 minimum, package must exist)
- code.claude.com/docs/en/mcp (`claude mcp add` syntax, scopes, `.mcp.json` expansion) and local `claude mcp add --help`
- modelcontextprotocol.io/docs/develop/connect-local-servers (config paths, logs, pin versions)
- docs.docker.com multi-platform guide; docs.github.com container registry, branch protection and private vulnerability reporting REST pages; github.com/docker/build-push-action README

### Tertiary (LOW confidence)
- Blog and discussion sources for the Claude Desktop minimal-PATH behaviour and `repository.url` provenance matching (eseospace.com, medium nvm write-up, modelcontextprotocol discussion 325, stuffbucket npm trusted publishing guide); marked MEDIUM/ASSUMED where used

## Metadata

**Confidence breakdown:**
- Standard stack and pins: HIGH. Versions and SHAs read from GitHub this session; two-week rule applied.
- Registry, npm and release-please mechanics: HIGH. Read from source, not summaries.
- Docker design: HIGH. Built and executed locally; multi-arch only partially provable.
- Release PR / first OIDC publish behaviour: MEDIUM. Cannot be exercised before the real publish; fallbacks listed.
- Claude Desktop PATH behaviour: MEDIUM. Third-party sources, user must verify.

**Research date:** 2026-12-03
**Valid until:** 2026-12-17 for action pins and registry behaviour (registry is in preview and releases daily; npm trusted-publisher UI and `stage publish` defaults changed recently), 30 days for the rest.
