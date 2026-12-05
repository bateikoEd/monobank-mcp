---
phase: 06-open-source-release
plan: 03
subsystem: packaging
tags: [npm-publish, package-metadata, mcp-registry, server-json, oci, release-please]

requires:
  - phase: 06-open-source-release
    provides: 06-02 license, mcpName, files list and the shared tarball policy; 06-01 SERVER_VERSION marker and version-sync test
provides:
  - package.json publishable as 0.1.0 (no private flag, repository, homepage, bugs, keywords, publishConfig, prepublishOnly)
  - package-lock.json, package.json and SERVER_VERSION agree on 0.1.0
  - server.json MCP Registry manifest with the npm package and the GHCR image under the mcpName
  - scripts/sync-server-json.mjs, check and sync of server.json against package.json
  - test/unit/server-json.test.ts and an extended test/unit/package-metadata.test.ts
affects: [06-06 release-please extra-files, 06-08 manual npm publish, 06-09 registry listing]

requirements-completed: [PKG-01, PKG-06]

actuals:
  tokens: 14000
  tasks: 2
  commits: 3
plan_head_before: 64343f9a8de44f61de75248ec17bfc0c137397371aec725d7350b8d7e48b388c
plan_head_after: 1fd9d50a2029c36480a5fc0f4f01b9b1c904df25ccfa6b05737949ae245ba3c6

tech-stack:
  added: []
  patterns:
    - "Metadata tests compare package.json, the lockfile and server.json by key and never pin the literal version, so release-please bumps never fail npm test"
    - "A dev-only Node-built-ins script with --check and write modes for a value release-please cannot reach (the OCI tag)"

key-files:
  created:
    - server.json
    - scripts/sync-server-json.mjs
    - test/unit/server-json.test.ts
  modified:
    - package.json
    - package-lock.json
    - src/server.ts
    - test/unit/package-metadata.test.ts

key-decisions:
  - "isRequired true for MONOBANK_TOKEN (discretion): three of four tools need it; the server still starts without it."
  - "The npm entry is packages[0] so release-please can target $.packages[0].version."
  - "sync-server-json writes only the three version-bearing values; name and the npm identifier are checked, never rewritten."

patterns-established:
  - "server.json is never in package.json files and never allowed by the tarball policy"

duration: 7min
completed: 2026-12-03
status: complete
---

# Phase 6 Plan 03: Publish metadata and registry manifest Summary

**package.json is publishable as 0.1.0 with a matching lockfile and serverInfo version, and server.json lists the npm package and the GHCR image under the mcpName with a sync script for the image tag.**

## Performance

- **Duration:** 7 min
- **Tasks:** 2 (a tracer and a TDD task)
- **Files:** 7 (3 created, 4 modified)

## Accomplishments

- Removed `private`, set version 0.1.0 through `npm version --no-git-tag-version` (only the two lockfile version fields changed), added `repository` (exact `git+https://github.com/bateikoEd/monobank-mcp.git`), `homepage`, `bugs`, `keywords`, `publishConfig.access public` and `prepublishOnly: npm run build`. Every other script is byte-identical.
- `SERVER_VERSION` is 0.1.0 on its release-please marker line; the real stdio handshake reports it (e2e passes).
- Tracer evidence: publint printed `All good!`; `pack-check: passed (72 files packed, tools: get_client_info, get_currency_rates, get_net_worth, get_statement)`.
- `server.json` (schema 2025-12-11) names `io.github.bateikoEd/monobank-mcp`, with packages[0] npm `@bateikoed/monobank-mcp` 0.1.0 and packages[1] OCI `ghcr.io/bateikoed/monobank-mcp:0.1.0` (no version, registryBaseUrl or fileSha256 keys). The description is 78 characters.
- `scripts/sync-server-json.mjs [--check] [--file <path>]`: exit 0 in sync, 1 on mismatch in `--check` (names the field), 2 on a bad argument or unreadable file. Verified on a copy with a 9.9.9 tag: check exits 1, a sync run fixes it, check then exits 0.
- Tests: 9 new `server.json` tests and 5 new publish-metadata tests; none pins the literal 0.1.0.

## Task Commits

1. Task 1 (tracer): `4e468e2` feat(06-03): make the package publishable as 0.1.0
2. Task 2 RED: `e264f4a` test(06-03): add failing server.json invariants
3. Task 2 GREEN: `1fd9d50` feat(06-03): add server.json registry manifest and sync script

## Deviations from Plan

### Recorded deviation (D-18)

**D-18 wording versus the registry schema.** D-18 says MONOBANK_TOKEN is "declared once under environment variables". The 2025-12-11 schema has `environmentVariables` only on each package entry and no server-level list (research Pattern 3). So the token is declared once per package entry: one entry for the npm package and one for the OCI image, each with `isSecret: true`. That is the closest the schema allows, and `server-json.test.ts` checks it.

### Auto-fixed issues

None - plan executed exactly as written otherwise.

## Authentication Gates

None.

## Known Stubs

None.

## Threat Flags

None. server.json is a static manifest; no new endpoint, auth path or file access. T-6-09 to T-6-12 mitigations are asserted by package-metadata.test.ts and server-json.test.ts; no `npm publish` was run.

## Verification

- typecheck, lint, format:check: clean. `npm test`: 46 files, 1052 tests passed (token unset).
- build, smoke (27 checks), pack-check (72 files), publint: all passed.
- `node scripts/sync-server-json.mjs --check`: `in sync (0.1.0)`, exit 0.
- Acceptance greps: private 0, `"version": "0.1.0"` 1, SERVER_VERSION 1, repository url 1, prepublishOnly 1; server.json name 1, isSecret 2, oci 1, OCI identifier 1, `server.json` in package.json 0.

## Next Phase Readiness

06-06 must point release-please at `$.version` and `$.packages[0].version` of server.json; the OCI tag needs `node scripts/sync-server-json.mjs` before each manual `mcp-publisher publish`. 06-08 publishes this package.json manually.

## Self-Check: PASSED

Files server.json, scripts/sync-server-json.mjs, test/unit/server-json.test.ts exist; commits 4e468e2, e264f4a, 1fd9d50 are ancestors of HEAD.
