# Milestones

## v0.1.0 Initial Release (Shipped: 2026-12-05)

**Phases completed:** 6 phases, 37 plans, 22 tasks

**Key accomplishments:**
- 429 and 403 become typed errors with fixed model-facing sentences and a bounded Retry-After, bodies are capped at 1 MiB, and every unit test runs with the global fetch rejecting.
- An in-memory TtlCache with in-flight de-duplication sits under MonobankClient, a 403 starts a 24 h local cooldown and a 429 a Retry-After cooldown with no retry, and a last good value under 1 h is served labelled STALE; the instructions now state the rates facts in sourced wording.
- Statement endpoint with its own limiter bucket, a per-item zod schema that drops IBAN, EDRPOU, receipt, invoice and balance at the boundary, shared page/result/source types, a bounded TtlCache and 13 made-up fixtures.
- `MonobankClient.getStatement` with a now-sentinel cache key, a fail-fast statement limiter that serializes different requests, cooldown on both personal buckets after a real 429, a 500-item cursor with boundary de-duplication, the 400 remap, labelled stale pages and the currency and account-id memos.
- `get_statement` is registered and served by the built server: it validates in a fixed order that is proven to spend nothing on invalid input, calls the single `MonobankClient` once, renders with the account currency from cached client info, and teaches the model the limits through its description and the server instructions.
- All five Phase 4 success criteria are now proven against the built `dist/` over stdio with a loopback fake Monobank and a made-up canary token: invalid input costs nothing, repeats are cached, a different request fails fast, pending rows are marked, the 500-item cursor flow is safe across pages and processes, and no token or hostile byte reaches stdout or stderr on any path.
- Phase 5 review carryover (WR-01 to WR-04, IN-02) closed with a regression check for each, the SERVER_VERSION release-please marker added, and a block-scalar-aware workflow scanner behind a rebuilt ci.yml guard.
- MIT LICENSE, the exact mcpName, SECURITY.md and a release-please-seeded CHANGELOG now ship in the tarball, and the tarball content policy lives in one shared module.
- package.json is publishable as 0.1.0 with a matching lockfile and serverInfo version, and server.json lists the npm package and the GHCR image under the mcpName with a sync script for the image tag.
- A two-stage node:22-alpine image that installs the npm tarball with production dependencies only, runs as uid 1000 over stdio with an exec-form node entrypoint, is verified by the unchanged 27-check Inspector smoke plus a build-argument canary check, and is built and checked on every push and pull request.
- An English README that lets a user install from npx or `docker run -i --rm` in Claude Desktop and Claude Code with the token kept out of every argv, plus a Ukrainian translation with byte-identical code blocks, both machine-checked by `readme.test.ts`.
- release-please in manifest mode bumps the source version, both READMEs and server.json, and a release.yml with a read-only verify gate, an OIDC-only npm publish of the verified tarball with provenance and a multi-arch GHCR push is locked by a SHA-pin and permission guard test.
- The gated release candidate (commit 35fca83, tree a16a0f9...) carries the v0.1.0 baseline release and is merged into master with a merge commit (PR #1); master CI and the release workflow are green, nothing was published, and the repository is still private.
- The repository is public, 0.1.0 was published by hand and proven from the registry, and after two failed attempts that burned 0.1.1 and 0.1.2 and two fix PRs, release run 47501674886 published @bateikoed/monobank-mcp@0.1.3 through npm trusted publishing with SLSA provenance and pushed the first GHCR image, with no npm token stored anywhere.
- The OIDC publish needed no registry-url fallback, the GHCR image is public and multi-arch and passes container-check and the 27-check smoke, `io.github.bateikoEd/monobank-mcp@0.1.3` is listed in the official MCP Registry with npm and OCI packages, and master now requires `ci`, closing the Phase 5 branch-protection override.

**Closeout:** override_closeout. Phase verification reports read as stale (source files such as `src/errors.ts` changed after the verifiers ran); the milestone audit (status `tech_debt`, 33/33 requirements, 17/17 integration) was run on the shipped code. Deferred: real-token spikes L1-L7 and S1-S8 (user, Docker Desktop test). Existing git tag `v0.1.0` (release-please baseline, commit 35fca83) was kept; no new tag was created.

---
