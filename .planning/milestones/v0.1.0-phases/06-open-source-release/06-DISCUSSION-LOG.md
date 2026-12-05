# Phase 6: Open-Source Release - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-03
**Phase:** 6-Open-Source Release
**Areas discussed:** Docker image design, First publish and releases, Going public, README and MCP Registry
**Command argument (user-locked scope):** Docker support is a required deliverable: minimal multi-stage Dockerfile as non-root over stdio, `.dockerignore`, token only via `-e MONOBANK_TOKEN`, container verification reusing smoke/pack-check, README `docker run -i --rm` setup alongside `npx`.

---

## Docker image design

| Question | Options | Selected |
|----------|---------|----------|
| Base image | node:22-alpine / node:22-slim / distroless nodejs22 nonroot | node:22-alpine |
| Registry | GHCR only / Docker Hub only / both | GHCR only |
| How the app gets in the image | Install the npm pack tarball / copy dist + prod node_modules | npm pack tarball |
| Container verification | smoke.mjs command override on every PR / smoke plus pack-check docker mode / only on release | smoke.mjs command override on every PR |

**User's choice:** all recommended defaults.

## First publish and releases

| Question | Options | Selected |
|----------|---------|----------|
| First version | 0.1.0 / 1.0.0 | 0.1.0 |
| Bootstrap publish | User publishes 0.1.0 manually / 0.0.1 placeholder then OIDC | Manual 0.1.0 by the user |
| Workflow location | New release.yml / extend ci.yml | New release.yml |
| Phase 5 carryover WR-01, WR-04 | Fix in first Phase 6 plan / leave | Fix in first plan |

**User's choice:** all recommended defaults.

## Going public

| Question | Options | Selected |
|----------|---------|----------|
| Licence | MIT / Apache-2.0 | MIT |
| Security reporting | GitHub private vulnerability reporting / public email | GitHub private vulnerability reporting |
| Visibility timing | Public before first publish / publish first, public later | Public before first publish |
| Branch protection | Human-gated final task with gh api / document only | Human-gated final task |

**User's choice:** all recommended defaults.

## README and MCP Registry

| Question | Options | Selected |
|----------|---------|----------|
| mcpName casing | Exact casing verified in research / lowercase | Exact casing, verified in research |
| server.json packages | npm + GHCR OCI image / npm only | npm + OCI image |
| Registry publishing | Manual first, automate later / automate from start | Manual first, automate later |
| README language | English only / English plus Ukrainian README.uk.md | English plus Ukrainian README.uk.md |

**User's choice:** recommended defaults except README language, where the user chose English plus a Ukrainian README.uk.md.
**Notes:** The user chose "I'm ready for context" at the closing check, so no further gray areas were explored.

## Claude's Discretion

Docker tag scheme and multi-arch mechanics, extra container assertions, release-please config layout, exact README wording, whether to add Dependabot and SHA pinning if cheap.

## Deferred Ideas

Dependabot and action SHA pinning, container image signing and SLSA provenance, automated MCP Registry publishing, Docker Hub mirror, coverage gate, extra OS runners.
