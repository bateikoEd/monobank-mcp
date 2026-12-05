---
phase: 06-open-source-release
plan: 02
subsystem: packaging
tags: [license, security-policy, changelog, release-please, npm-tarball, mcp-registry]

requires:
  - phase: 06-open-source-release
    provides: 06-01 hardened pack-check (expected-tools validation, signal cleanup) that this plan refactors
provides:
  - MIT LICENSE with a 2026 copyright line, in the repository and the tarball
  - package.json license MIT, mcpName io.github.bateikoEd/monobank-mcp and the files list
  - scripts/package-policy.mjs, the shared tarball policy (REQUIRED, ALLOW, DENY, policyProblems)
  - SECURITY.md pointing to GitHub private vulnerability reporting, with the security model
  - CHANGELOG.md seeded at 0.1.0, ignored by Prettier
  - test/unit/package-metadata.test.ts locking the metadata and legal files
affects: [06-03 publish metadata and version, 06-04 container-check shares package-policy, 06-05 README, 06-08 manual publish]

requirements-completed: [PKG-04]

actuals:
  tokens: 9000
  tasks: 3
  commits: 2
plan_head_before: 366cf93bebdac209fe80db8dc584fe20d2a8b6060848e6300beddbaec2649aef
plan_head_after: c240822b8cc1c89e82aacee1c8eb36f448bc59b94892ee838303cc38522ce991

tech-stack:
  added: []
  patterns:
    - "One tarball policy module (data plus a pure function) imported by every shipping check"
    - "Root-anchored ALLOW patterns; server.json is deliberately not allowed"

key-files:
  created:
    - LICENSE
    - SECURITY.md
    - CHANGELOG.md
    - scripts/package-policy.mjs
    - test/unit/package-metadata.test.ts
  modified:
    - package.json
    - scripts/pack-check.mjs
    - .prettierignore

key-decisions:
  - "Task 1 resolved by the user: scope-confirmed, copyright holder Eduard Bateiko."
  - "The metadata test does not assert private: true, because plan 06-03 removes it and the plan's grep acceptance guard already covers it."

patterns-established:
  - "pack-check delegates its content rules to policyProblems; container-check (06-04) reuses the same module"

duration: 8min
completed: 2026-12-03
status: complete
---

# Phase 6 Plan 02: Package identity and legal files Summary

**MIT LICENSE, the exact mcpName, SECURITY.md and a release-please-seeded CHANGELOG now ship in the tarball, and the tarball content policy lives in one shared module.**

## Task 1 resolution (checkpoint:decision, blocking-human)

Answered by the user in the orchestrating session before this executor ran; recorded verbatim:

- Option chosen: **scope-confirmed** (the npm scope `@bateikoed` is the user's; keep `@bateikoed/monobank-mcp`).
- Copyright holder name, verbatim: **Eduard Bateiko**
- The user wrote "scope-confirmed: Eduard Bateiko" in reply to the checkpoint. The reply authorised committing MIT (D-12) and mcpName `io.github.bateikoEd/monobank-mcp` (D-17).
- Caveat: `npm whoami` could not be run successfully on the agent's machine (not logged in, ENEEDAUTH), so scope ownership rests on the user's confirmation. The first real check is the manual publish in plan 06-08.

## Accomplishments

- `LICENSE`: standard MIT text, `Copyright (c) 2026 Eduard Bateiko`, no email address.
- `package.json`: `license` MIT, `mcpName` `io.github.bateikoEd/monobank-mcp` (capital E), `files` now `dist, LICENSE, README.md, SECURITY.md, CHANGELOG.md`. `private: true` and `version: 0.0.0` untouched (06-03 owns them).
- `scripts/package-policy.mjs`: `REQUIRED` (package.json, dist/index.js, LICENSE, SECURITY.md, CHANGELOG.md), root-anchored `ALLOW` (adds LICENSE, README.md, README.uk.md, SECURITY.md, CHANGELOG.md), `DENY` unchanged, and `policyProblems(paths)` returning the same problem strings as before. No side effects on import.
- `scripts/pack-check.mjs`: inline policy block removed; `checkPolicy` now calls `policyProblems`. The rest (06-01 validation, signal cleanup) is unchanged.
- `SECURITY.md`: reporting through `https://github.com/bateikoEd/monobank-mcp/security/advisories/new`, no email, supported versions, security model (read-only, token only from `MONOBANK_TOKEN`, never logged, stdio, nothing on disk, image token only at run time), scope. No provenance claim.
- `CHANGELOG.md`: `# Changelog` then a single `## 0.1.0` with `### Features` bullets in release-please's `*` style; the container image is not listed (first image comes from the first automated release). `.prettierignore` lists `CHANGELOG.md`.
- `test/unit/package-metadata.test.ts` (describe `package metadata`, 14 tests): license, mcpName, files, bin, engines, LICENSE heading, single copyright line with a non-email holder, MIT sentence and AS IS disclaimer, SECURITY.md URL, no email shape, `MONOBANK_TOKEN`, no provenance-with-0.1.0 line, CHANGELOG title and exactly one `## 0.1.0` heading, `.prettierignore` entry.

## Verification evidence

- Packed file count: 69 before the plan, 70 after Task 2 (LICENSE), 72 after Task 3 (SECURITY.md and CHANGELOG.md). Each pack-check run installed the tarball and completed the handshake with 4 tools.
- Negative control: with LICENSE moved aside, pack-check exited 1 with `missing required path LICENSE; path not allowed LICENSE.off`; LICENSE was restored.
- Final gate, token unset: typecheck, lint, format:check clean; `npm test` 45 files and 1038 tests passed; build, smoke (`smoke: passed (27 checks)`) and pack-check (72 files) passed.
- All Task 2 and Task 3 grep acceptance counts matched (each prints 1).

## Task Commits

1. **Task 1 (checkpoint:decision):** answered by the user; no commit.
2. **Task 2 (tracer):** `1e05fcd` LICENSE, package.json metadata, shared policy module, pack-check refactor, metadata test. The tracer gate re-ran the metadata test, build and pack-check end to end (pass) before Task 3.
3. **Task 3:** `c240822` SECURITY.md, CHANGELOG.md, `.prettierignore`, REQUIRED extended, test extended.

## Deviations from Plan

### Auto-fixed Issues

None for correctness. Two small notes:

- `test/unit/package-metadata.test.ts` omits the `private: true` assertion listed in the Task 2 behaviour. Plan 06-03 deletes `private`, so asserting it would force 06-03 to fight this test; the guard is the plan's grep acceptance criterion (`"private": true` count 1), which passed.
- `npx prettier --write .prettierignore` prints "No parser could be inferred" (that file has no parser). Harmless; it was edited by hand.

## Issues Encountered

- `requirements.mark-complete` was run for PKG-04 only (LICENSE, SECURITY.md and CHANGELOG are present). PKG-01 (published package) and PKG-06 (registry listing) are listed in the plan frontmatter but need the publish and `server.json` plans (06-03, 06-08), so they stay open.

## Known Stubs

None.

## Threat Flags

None. T-6-05 is mitigated (holder supplied by the user, test rejects an email-shaped string in LICENSE and SECURITY.md). T-6-06 is mitigated (shared policy with REQUIRED/ALLOW/DENY, pack-check installs the real tarball). T-6-07 is mitigated by the user's scope confirmation, with the real check at the 06-08 publish. T-6-08 is mitigated (private reporting URL is test-enforced, no email; the repository setting is enabled in 06-08).

## Next Phase Readiness

- 06-03 removes `private`, sets 0.1.0 and extends `package-metadata.test.ts`; `files` already lists README.md, which 06-05 creates. Until then it is simply absent from the tarball.
- 06-04's container-check should import `policyProblems` from `scripts/package-policy.mjs`.
- 06-08 must enable GitHub private vulnerability reporting (SECURITY.md already points there) and is the first real test of ownership of the `@bateikoed` scope.

## Self-Check: PASSED

- Files found: LICENSE, SECURITY.md, CHANGELOG.md, scripts/package-policy.mjs, scripts/pack-check.mjs, test/unit/package-metadata.test.ts, package.json, .prettierignore.
- Commits found in history: 1e05fcd, c240822.
