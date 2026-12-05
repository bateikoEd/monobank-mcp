---
phase: 06-open-source-release
plan: 04
subsystem: container
tags: [docker, dockerignore, container-check, smoke, ci, ghcr-prep, non-root]

requires:
  - phase: 06-open-source-release
    provides: 06-01 smoke close handling, ci.yml STEP_ORDER guard and aggregate rule; 06-02 shared tarball policy and mcpName; 06-03 publishable package.json
provides:
  - Two-stage Dockerfile that installs the npm tarball with production dependencies only and runs as the non-root node user
  - Allowlist .dockerignore (ten re-included build inputs)
  - scripts/smoke.mjs server-command override after `--`
  - scripts/container-check.mjs with the build-argument canary check
  - test/unit/dockerfile.test.ts text invariants
  - ci.yml container job and an aggregate ci job that needs it
affects: [06-06 release job builds and pushes this image, 06-05 README docker section, 06-09 published image check with container-check --no-build]

requirements-completed: [PKG-07]

actuals:
  tokens: 6100
  tasks: 3
  commits: 3
plan_head_before: ef54f0bc31da607a7700f23b435f71eb9674088fddea1361244b09b51135cf8b
plan_head_after: 00adc0bca2ebbe8f9af91a07a8d289b37699c820fef281c1e08336893372b645

tech-stack:
  added: []
  patterns:
    - "Image invariants asserted twice: as text in npm test (no Docker) and as live checks in container-check"
    - "Token-not-in-layers proven by a canary build argument that the Dockerfile must never consume"
    - "RUN --mount=type=bind,from=build keeps the tarball out of every final-stage layer"

key-files:
  created:
    - Dockerfile
    - .dockerignore
    - scripts/container-check.mjs
    - test/unit/dockerfile.test.ts
  modified:
    - scripts/smoke.mjs
    - .github/workflows/ci.yml
    - test/unit/ci-workflow.test.ts

key-decisions:
  - "Build stage copies its inputs with one `COPY . .` limited by the allowlist .dockerignore, which tolerates README files arriving later in 06-05."
  - "Base image referenced by tag node:22-alpine, not by digest (digest pins need Dependabot, deferred)."
  - "Inspector stays at @^2 in the container job; the job has contents read only and no secrets."

patterns-established:
  - "smoke refuses any server-command override naming MONOBANK_TOKEN or MONOBANK_API_BASE_URL, so `-e NAME` forwarding is never used in tests"

duration: 15min
completed: 2026-12-03
status: complete
---

# Phase 6 Plan 04: Container image and CI container job Summary

**A two-stage node:22-alpine image that installs the npm tarball with production dependencies only, runs as uid 1000 over stdio with an exec-form node entrypoint, is verified by the unchanged 27-check Inspector smoke plus a build-argument canary check, and is built and checked on every push and pull request.**

## Performance

- **Duration:** 15 min
- **Tasks:** 3 (a tracer, a TDD task, a CI task)
- **Files:** 7 (4 created, 3 modified)

## Accomplishments

- Task 1 (tracer): `docker build -t monobank-mcp:ci .` succeeded in about 7.8 s wall time on a warm base-image cache. Image `monobank-mcp:ci` is 258 MB on disk, 64.6 MB content size. `node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci` printed `smoke: passed (27 checks)` with the token unset. The default path (`node scripts/smoke.mjs`, no override) also printed `smoke: passed (27 checks)`. An override naming the token exits 2 (`the server command names MONOBANK_TOKEN`), and a bare `--` exits 2 (`no server command after --`).
- Task 2: `dockerfile.test.ts` has 8 text tests (two FROM lines, no ARG, no line naming the token, npm pack in build stage, bind-mounted `--omit=dev` install and no COPY of a tarball, USER after install and before ENTRYPOINT, entrypoint JSON equal to `["node", "/app/node_modules/<name>/<bin>"]` and no CMD, label equals mcpName, allowlist `.dockerignore` equal to the ten-entry set). `container-check` passes 10 checks on a fresh canary build (`container-check: passed (10 checks)`), and 9 checks plus 1 skipped with `--no-build` (the canary check needs a build). Exit codes verified: 2 for a missing tag and for a set token.
- Task 3: ci.yml jobs are exactly `test`, `container` and `ci`. The container job is checkout, setup-node 24 with `check-latest`, `node scripts/container-check.mjs monobank-mcp:ci`, then `node scripts/smoke.mjs -- docker run -i --rm monobank-mcp:ci`; no `npm ci`, login, push, buildx or QEMU. The aggregate job has `needs: [test, container]` and checks both results through `env:`. ci-workflow.test.ts gained a jobs-set test and a container-job test; the generic aggregate rule now expects `['container', 'test']`.
- Full local gate green with the token unset: typecheck, lint, format:check, `npm test` (47 files, 1062 tests), build, container-check (10 checks), container smoke (27 checks), `npm run smoke` (27 checks), `npm run pack-check` (72 files).

## Negative control (Task 2, reverted)

At the end of the Dockerfile's final stage `ARG <token variable>` and `ENV <token variable>=$<token variable>` were appended temporarily. `container-check monobank-mcp:neg` then reported:

```
not ok - no MONOBANK entry in the image environment
not ok - image inspect and history never name MONOBANK
not ok - build-argument canary absent from inspect and history
container-check: FAILED (3 of 10 checks)
```

`dockerfile.test.ts` failed too: `declares no build argument, no syntax directive and never names the token` (`expected [ 'ARG MONOBANK_TOKEN' ] to deeply equal []`). The edit was reverted with `git checkout -- Dockerfile`, and `git diff --exit-code Dockerfile` then exited 0. The `monobank-mcp:neg` image was removed. The canary value was not printed.

## Task Commits

1. Task 1 (tracer): `fd82d30` feat(06-04): add tarball-installed Dockerfile and smoke server-command override
2. Task 2: `58435d7` feat(06-04): add container-check and Dockerfile text invariants
3. Task 3: `00adc0b` ci(06-04): build, check and smoke the container image on every push

## Deviations from Plan

### Known deviation (D-04)

D-04's "exactly what npm users get" holds by content, not by artifact identity. The image installs a tarball that its own build stage packs with the same `npm pack` from the same commit, and `container-check` applies the same `policyProblems` that pack-check applies to the npm tarball. It is not the byte-identical tarball that release.yml's verify job uploads and publish-npm publishes. Feeding that artifact into the image build would need a named BuildKit context, a fallback for local and CI builds, and matching changes in container-check and the ci.yml container job; that was judged not simple, so it is not built in this phase.

### Auto-fixed issues

None - plan executed as written.

Minor notes:

- The Dockerfile label `org.opencontainers.image.description` is a short sentence ("Read-only MCP server for the Monobank Personal API (stdio)"); the plan left the wording open.
- Because the final-stage install runs a `RUN` (D-04 literal), the QEMU setup in the 06-06 release job is required for the arm64 leg, not optional insurance (as already noted in the plan).

## Authentication Gates

None. No registry login, push or GitHub setting was touched. The container checks used only a fake canary build argument, never a real token.

## Known Stubs

None.

## Threat Flags

None beyond the plan's threat register. T-6-13 to T-6-18 mitigations are asserted by `dockerfile.test.ts`, `container-check` and the smoke override refusal; T-6-17 and T-6-19 are accepted as planned.

## Verification

- With Docker and the token unset: `container-check monobank-mcp:ci` passed (10 checks), `--no-build` passed (9 checks, 1 skipped), container smoke passed (27 checks), default smoke passed (27 checks), pack-check passed.
- Acceptance greps: `^USER node$` 1, `^FROM ` 2, label 1, `^!` entries 10, SERVER_COMMAND occurrences at least 2, randomBytes, package-policy and `--no-build` present in container-check, the four ci.yml greps each print 1.
- Cleanup: `monobank-mcp:ci` and `monobank-mcp:neg` images removed; no containers left.
- The first remote run of the container job happens on the release PR in 06-07.

## Self-Check: PASSED

Files Dockerfile, .dockerignore, scripts/container-check.mjs, test/unit/dockerfile.test.ts exist; commits fd82d30, 58435d7, 00adc0b are ancestors of HEAD.
