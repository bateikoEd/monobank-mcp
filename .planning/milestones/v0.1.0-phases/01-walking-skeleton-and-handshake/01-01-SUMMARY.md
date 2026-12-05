---
phase: 01-walking-skeleton-and-handshake
plan: 01
subsystem: infra
tags: [typescript, esm, eslint, vitest, prettier, mcp-sdk-v2, zod]

requires: []
provides:
  - ESM package scaffold @bateikoed/monobank-mcp (bin, engines >=22, private, two runtime deps)
  - Node-aware .gitignore
  - tsconfig.json (typecheck/lint) and tsconfig.build.json (emit to flat dist/)
  - Type-aware ESLint flat config with stdout, env-read and Error-constructor guards
  - Prettier config and vitest config with build-first globalSetup
affects: [01-02, 01-03, 01-04, 01-05]

plan_head_before: c3ebc496933ccc8342787ccf39d579ca036e369e
plan_head_after: 9b5b1d61921effea4b2a6e666f12a69bc3d5906502bac173ed78a41b51fd25ef

actuals:
  tokens: 1500
  tasks: 3
  commits: 2

tech-stack:
  added:
    - "@modelcontextprotocol/server 2.4.0"
    - "zod 4.6.7"
    - "typescript 6.0.3"
    - "@types/node 22.20.7"
    - "vitest 5.1.2 and @vitest/coverage-v8 5.1.2"
    - "eslint 10.16.0, @eslint/js 10.0.1, typescript-eslint 8.74.0, globals 17.15.0"
    - "prettier 3.10.1, eslint-config-prettier 10.1.9"
    - "@modelcontextprotocol/client 2.4.0"
  patterns:
    - "Two-tsconfig layout: tsconfig.json for typecheck and projectService lint, tsconfig.build.json for emit"
    - "ESLint defineConfig from eslint/config with disableTypeChecked for plain JS files"
    - "vitest globalSetup builds dist/ once so e2e tests run against the built artifact"

key-files:
  created:
    - package.json
    - package-lock.json
    - tsconfig.json
    - tsconfig.build.json
    - eslint.config.js
    - .prettierrc
    - .prettierignore
    - vitest.config.ts
    - test/global-setup.ts
  modified:
    - .gitignore

key-decisions:
  - "Package is private: true until Phase 6 so an accidental npm publish is blocked"
  - "No dotenv; exactly two runtime dependencies (D-08, D-16)"
  - "process.env reads restricted by lint to src/config.ts and src/index.ts (D-10)"
  - "Built-in Error constructors (with or without new) banned in src/tools/ by lint"

requirements-completed: [FOUND-01, FOUND-02, SEC-01, TEST-02]

status: complete
---

# Phase 1 Plan 01: Project Scaffold Summary

ESM TypeScript 6.0 package scaffold with a type-aware ESLint config that fails on stray stdout writes, scattered `process.env` reads and built-in Error throws in tools, plus Prettier and a vitest runner that builds `dist/` first.

## Accomplishments

- `.gitignore` now ignores `node_modules/`, `coverage/`, `*.tgz` and `*.tsbuildinfo`, so the first install cannot stage dependencies.
- `package.json` declares `@bateikoed/monobank-mcp` as an ESM package with a `monobank-mcp` bin at `dist/index.js`, `engines.node >=22`, `private: true`, and exactly two runtime dependencies (`@modelcontextprotocol/server`, `zod`).
- Approved toolchain installed; `typescript` resolved to 6.0.3 (not 7.x), `@types/node` to 22.20.7. `npm audit` reported 0 vulnerabilities.
- `npm run typecheck`, `npm run lint` and `npm run format:check` all exit 0 on the scaffold.

## Task Commits

| Task | Name | Commit |
|------|------|--------|
| 1 | Package legitimacy gate (checkpoint) | none (no files) |
| 2 | Scaffold ESM package and install dependencies | b539aa8 |
| 3 | Configure lint, format and test runner | 9b5b1d6 |

## Package legitimacy gate (Task 1)

Presented to the human by the orchestrator before any install. The human replied "Approve all" for the full dependency set: the 2 runtime packages, the dev packages including the eight SUS-flagged ones, the Inspector via npx, and the SDK 1.x fallback. Nothing outside the approved set was installed. The Inspector and `@modelcontextprotocol/sdk` were not installed in this plan.

## Install-script audit

`npm query ':attr(scripts, [postinstall])'`, `[install]` and `[preinstall]` each returned no packages. No installed package declares an install script (not even `fsevents`).

## Deviations from Plan

### Auto-fixed Issues

None in the code. Two notes:

1. **Plan verify command quirk.** The automated check `git check-ignore -q coverage` fails while no `coverage/` directory exists, because the pattern `coverage/` only matches directories. The rule itself is correct: `git check-ignore -q coverage/index.html` exits 0. No change was made.
2. **Branch handling.** HEAD was on the protected `master`, so the commit guard halted execution. The user chose a phase branch; commits were made on `gsd/phase-1-walking-skeleton-and-handshake`. This is process, not a code deviation.

The plan's deferred `eslint --print-config` per-file rule checks belong to plan 01-02 Task 2, once `src/` exists.

## Known Stubs

None.

## Threat Flags

None.

## Self-Check: PASSED

- Files found: package.json, package-lock.json, tsconfig.json, tsconfig.build.json, eslint.config.js, .prettierrc, .prettierignore, vitest.config.ts, test/global-setup.ts.
- Commits b539aa8 and 9b5b1d6 are on the branch.
