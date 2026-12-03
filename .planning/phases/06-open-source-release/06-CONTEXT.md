# Phase 6: Open-Source Release - Context

**Gathered:** 2026-12-03
**Status:** Ready for planning

<domain>
## Phase Boundary

Anyone can install monobank-mcp from npm or run it from a container image with one config snippet, and the maintainer can ship new versions without manual publishing. This phase turns the proven-but-private package into a public release: package metadata and the first npm publish, README (English and Ukrainian), LICENSE, SECURITY.md, CHANGELOG, release-please plus npm trusted publishing (OIDC), the MCP Registry listing, and Docker support. It adds no tools and changes no tool behaviour.

Requirements: PKG-01, PKG-03, PKG-04, PKG-05, PKG-06, plus a new Docker requirement locked by the user in this discussion (suggested id PKG-07: "A minimal multi-stage Dockerfile, .dockerignore, container verification and README `docker run -i --rm` setup are delivered"). `.planning/REQUIREMENTS.md` and the ROADMAP success criteria do not mention Docker yet. The planner adds PKG-07 and a Docker success criterion as part of planning; Docker is a required deliverable, not an optional note.

</domain>

<decisions>
## Implementation Decisions

### Docker support (required deliverable, user-locked)
- **D-01:** Deliver a minimal multi-stage `Dockerfile` that runs as a non-root user over stdio, plus a `.dockerignore`. The final image has no shell-wrapper or `npm start` in the entrypoint: the entrypoint is `node` on the installed bin (or the bin itself), so nothing but JSON-RPC ever reaches stdout. The user needs `docker run -i --rm` (stdin open, no `-t`).
- **D-02:** Token injection is strictly at run time with `-e MONOBANK_TOKEN` (name only, no value, so Docker forwards the value from the caller's environment). The token is never a `build-arg`, `ENV`, `ARG` or `COPY` in any layer, never appears in `docker history`, and the README example never puts the token value inside the `args` array (it would show in the process list and `docker inspect`); in Claude Desktop the value goes in the config's `env` block and `args` carries only `-e MONOBANK_TOKEN`. — **Reversibility:** costly — once users copy the config snippet from the README, changing the injection contract breaks their setups.
- **D-03:** Base image `node:22-alpine` (built-in non-root `node` user, matches `engines >=22`). The server is pure JavaScript with two runtime dependencies, so there are no native-module constraints.
- **D-04:** The Dockerfile installs the `npm pack` tarball (build stage runs `npm pack`, final stage installs that tarball with production dependencies only). The image therefore contains exactly what npm users get, the `files` allowlist applies, and pack-check's content policy is the single source of truth for what ships.
- **D-05:** Registry is GHCR only: `ghcr.io/bateikoed/monobank-mcp`, pushed from GitHub Actions with the built-in `GITHUB_TOKEN` (no stored Docker Hub secret). The package must be set to public. The image is built on every PR (no push) and pushed only by the release job. Tag scheme (version tags plus `latest`) and multi-arch (at least `linux/amd64` and `linux/arm64`, because Docker Desktop on Apple Silicon is a primary user) are Claude's discretion. — **Reversibility:** costly — the image name appears in README and `server.json`.
- **D-06:** Container verification reuses the existing scripts. `scripts/smoke.mjs` gains a command override so it can spawn `docker run -i --rm <image>` instead of `node dist/index.js` and run the same 27 checks with the token unset. CI builds the image on every PR and runs that smoke against it. Extra container assertions beyond smoke (non-root uid, no token in `docker history`, no stray files) are Claude's discretion, but the token-not-in-layers property must be asserted by some check, since it is the main reason for the Docker rules.
- **D-07:** README documents Claude Desktop setup with `docker run -i --rm` side by side with `npx`. Claude Desktop often cannot find `docker` on its PATH, so the snippet notes the absolute-path workaround (as it already does for node and npx).

### First publish and releases (PKG-01, PKG-05)
- **D-08:** First published version is `0.1.0`. `package.json` keeps `version` consistent with the release-please manifest (release-please owns the version after the bootstrap). Move to 1.0.0 only after real-client validation of the open spikes (L1-L7, S1-S8) and Claude Desktop. — **Reversibility:** one-way — a published npm version number can never be reused or unpublished cleanly.
- **D-09:** The very first npm publish is manual: the user runs `npm publish --access public` once, locally with 2FA, after the packed-tarball check passes. Claude prepares everything (remove `private: true`, set `repository`, `license`, `publishConfig`, `mcpName`, `files`) but never handles npm credentials. Then the user attaches the OIDC trusted publisher on npmjs.com, bound to `release.yml`. All later releases come from release-please. `private: true` is removed in the plan that prepares the first publish, not earlier. — **Reversibility:** one-way — the package name `@bateikoed/monobank-mcp` is claimed on the public registry.
- **D-10:** Release automation lives in a new `.github/workflows/release.yml` containing release-please, `npm publish` (OIDC, `id-token: write`, publish from the Node 24 job, no `NPM_TOKEN`, no `registry-url` that would set `NODE_AUTH_TOKEN`), and the GHCR image push. `ci.yml` stays `contents: read` only and its guard test stays strict. The guard test is extended to cover `release.yml` with the same no-interpolation and pinned-expression rules, and a justified allowance for the write and `id-token` permissions scoped to the release jobs only.
- **D-11:** Carryover from Phase 5 is fixed in the first Phase 6 plan, before any publish job exists: WR-01 (`scripts/smoke.mjs` and `test/helpers/spawn.ts` collect child output on `exit`; switch to `close` so trailing stdout and stderr are not lost and the canary check cannot miss a late stderr write) and WR-04 (`test/unit/ci-workflow.test.ts` ignores `run: |` block bodies and allowlists `github.ref`; make the no-interpolation check cover block scalars and stop allowlisting attacker-controlled expressions). WR-02 (cleanup on SIGINT/SIGTERM) and WR-03 (pack-check passing on an empty expected-tools file) are small; fix them in the same plan if cheap, otherwise leave them noted. See `05-REVIEW.md`.

### Going public (PKG-04)
- **D-12:** Licence is MIT. LICENSE is in the repository root and is included in the published package. — **Reversibility:** one-way — licence grants already given to downstream users cannot be revoked once published.
- **D-13:** SECURITY.md directs reporters to GitHub private vulnerability reporting (enabled in repo settings); no email address is published. The user enables the setting (a repo setting, not committable). SECURITY.md also states the project's security model in short: read-only, token only from the environment, never logged.
- **D-14:** The repository becomes public before the first npm publish, so the 0.1.0 package has provenance and OIDC trusted publishing can work. Before flipping visibility: LICENSE, SECURITY.md, README and CHANGELOG are merged, and a secret scan of the whole git history is clean (token, `.env`, any real account data in fixtures or planning files). Planning artifacts under `.planning/` and `.claude/` are reviewed for anything not meant to be public. Flipping visibility is a user-run human-gated step. — **Reversibility:** one-way — once public, history can be cloned and cached even if the repo is made private again.
- **D-15:** Branch protection requiring the `ci` check on `master` (deferred from Phase 5, override recorded in `05-VERIFICATION.md`) is a blocking human-gated checkpoint in the last plan: the plan shows the exact settings and a `gh api` command, the user confirms, and the plan verifies with `gh api` that `ci` is required. It is never committed, because it is a repository setting.
- **D-16:** CHANGELOG is created and owned by release-please (conventional commits), seeded so the first release entry is correct. `files` in `package.json` is extended so LICENSE, README, SECURITY.md and CHANGELOG are in the published tarball, and `scripts/pack-check.mjs` REQUIRED/ALLOW/DENY policy is extended in its one data block to match (it already anticipates this).

### README and MCP Registry (PKG-03, PKG-06)
- **D-17:** `mcpName` is `io.github.bateikoEd/monobank-mcp`, using the exact GitHub username casing, but the researcher must verify the registry's validation and auth rules for case before it is committed. `mcpName` must equal `name` in `server.json`. — **Reversibility:** one-way — the registry namespace and the mcpName are published identifiers.
- **D-18:** `server.json` lists two packages: the npm package `@bateikoed/monobank-mcp` and the OCI image `ghcr.io/bateikoed/monobank-mcp`. The image carries the registry's name label matching `mcpName` (the researcher confirms the exact label and any ownership-validation requirement). `MONOBANK_TOKEN` is declared once under environment variables with `isSecret: true`. `description` stays within 100 characters.
- **D-19:** The first MCP Registry listing is made manually with `mcp-publisher` once npm and GHCR exist. Automation inside `release.yml` (GitHub OIDC auth) is added only after the preview registry proves stable; it is noted, not built, in this phase unless research shows it is trivial and safe.
- **D-20:** Documentation is English plus a Ukrainian `README.uk.md`. The English README contains: what it is and that it is read-only; the tool table; Claude Desktop setup (npx and `docker run -i --rm`), Claude Code setup (`claude mcp add`), the PATH workaround; security notes (token only from the environment, never paste it into chat, the Inspector secrets-storage warning, use a read-only token); and a troubleshooting section (missing token, rate limit 429, EBADENGINE on old Node, PATH problems, Docker not found). The Ukrainian file covers the same sections and links to the English one as the source of truth. A user must be able to set up everything with no other documentation (success criterion 2).

### Claude's Discretion
- Docker tag scheme, multi-arch build mechanics, and the extra container assertions beyond smoke (D-05, D-06).
- release-please manifest/config layout, and how the Docker image is built in the release job.
- Exact README wording and section order, as long as D-20's contents are present.
- Whether to add Dependabot and action SHA pinning (see Deferred).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Roadmap and requirements
- `.planning/ROADMAP.md` § Phase 6 — goal and five success criteria (Docker is not yet listed; add it).
- `.planning/REQUIREMENTS.md` — PKG-01, PKG-03, PKG-04, PKG-05, PKG-06 (and the new Docker requirement to add).
- `.planning/phases/05-hardening-and-ci-gate/05-CONTEXT.md` — D-09 to D-14 (CI design, pack-check policy that Phase 6 extends) and the explicit Phase 6 deferrals.
- `.planning/phases/05-hardening-and-ci-gate/05-VERIFICATION.md` — branch-protection override that Phase 6 must close.
- `.planning/phases/05-hardening-and-ci-gate/05-REVIEW.md` — WR-01 to WR-04 and IN-01 to IN-04 findings.

### Stack decisions
- `.claude/CLAUDE.md` § CI and Release and § Distribution — release-please, OIDC trusted publishing (npm CLI >=11.5.1, publish from the Node 24 job, remove NODE_AUTH_TOKEN, the first publish is manual), MCP Registry (`mcpName`, `server.json`, 100-char description, `isSecret`), README config snippets, Inspector secrets warning.
- `.claude/CLAUDE.md` § Open Items for Phase-Level Research — trusted-publisher bootstrap order and mcpName casing are still open.

### Existing code to extend
- `scripts/smoke.mjs` — add the command override for container verification; fix WR-01.
- `scripts/pack-check.mjs` — REQUIRED/ALLOW/DENY content policy data block to extend; fix WR-03.
- `.github/workflows/ci.yml` and `test/unit/ci-workflow.test.ts` — keep ci.yml read-only; extend the guard to release.yml; fix WR-04.
- `test/helpers/spawn.ts` — fix the `exit` vs `close` race.
- `package.json` — `private`, `license`, `repository`, `publishConfig`, `mcpName`, `files`, `version` are all unset or private today.

No external ADR files exist; external docs (npm trusted publishing, MCP Registry quickstart, release-please, Docker) are for the researcher to fetch.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `scripts/smoke.mjs`: 27-check Inspector smoke that spawns the server; with a command override it verifies the container with no new test logic.
- `scripts/pack-check.mjs`: `npm pack`, clean install, `npx --no monobank-mcp` handshake, content policy, process-group kill. The Dockerfile's tarball install reuses the same tarball and policy.
- `test/matrix` and `test/e2e`: fixture matrix through the built `dist/index.js` (unchanged by this phase).
- Live validation script pattern: a user-run `node --env-file=.env` script printing shapes only (kept outside the repo); a Bash hook blocks any agent command that mentions `.env`.

### Established Patterns
- Token never in argv, logs or output; the canary-token test is the standing proof. Docker rules (D-02) extend this to image layers and the process list.
- Node >=22 floor; CI matrix Node 22 and 24; vitest 5, ESLint 10, Prettier, TypeScript ~6.0.3.
- Conventional commit prefixes are already used, which release-please needs.
- Workflows use least privilege (`contents: read`, `persist-credentials: false`, expressions routed through `env`), guarded by a test.

### Integration Points
- `package.json` `files`/`bin`/`mcpName` feed npm, `server.json` and the Docker tarball install.
- `release.yml` is bound to the npm trusted publisher by filename, so the filename must be settled before the user configures npm.
- `server.json` `name` must equal `mcpName`, and the image label must match it.

</code_context>

<specifics>
## Specific Ideas

- Docker is a first-class install route, not a footnote: the user wants Claude Desktop users to be able to choose `docker run -i --rm` instead of npx, mainly to avoid Claude Desktop not finding Node or npx on its PATH.
- Open questions for the researcher: mcpName case sensitivity in the registry; the OCI label/ownership validation for `server.json`; whether Claude Desktop can resolve `docker` without an absolute path on macOS; npm trusted publisher bootstrap order for a scoped package; whether npm automatically includes CHANGELOG and SECURITY.md or `files` must list them (success criterion 3 needs them in the published package).
- Real-token validation is still partly open (spikes L1-L7, S1-S8, Claude Desktop in-chat check). The first release is 0.1.0 partly because of this.

</specifics>

<deferred>
## Deferred Ideas

- Dependabot (npm and github-actions ecosystems) and SHA pinning of actions: valuable once the repo is public, but not asked for; Claude may include them if cheap, otherwise next milestone. Review note IN-01 applies (the workflow guard asserts the literal `@v7` tags, so moving to SHAs means updating the guard).
- Image signing and SLSA provenance for the container (cosign, build attestations).
- Automating the MCP Registry publish inside `release.yml` (D-19).
- Docker Hub mirror.
- Coverage gate, extra OS runners.

</deferred>

---

*Phase: 6-Open-Source Release*
*Context gathered: 2026-12-03*
