---
phase: 05-hardening-and-ci-gate
plan: 05
subsystem: ci
tags: [github-actions, ci, publint, node-matrix, least-privilege, icu]
requires:
  - phase: 05-hardening-and-ci-gate
    provides: scripts/smoke.mjs (plan 05-03) and scripts/pack-check.mjs (plan 05-04)
provides:
  - .github/workflows/ci.yml with job test (Node 22 and 24) and the aggregate job ci
  - package.json scripts smoke and pack-check
  - ICU-version-robust allowlisted-code assertion in test/unit/currency.test.ts
  - test/unit/ci-workflow.test.ts, a static guard over the workflow
affects: [06-distribution]
tech-stack:
  added: []
  patterns: [workflow guarded by a text-based unit test, expression allowlist against script injection, aggregate job as the single required check]
key-files:
  created:
    - .github/workflows/ci.yml
    - test/unit/ci-workflow.test.ts
  modified:
    - package.json
    - test/unit/currency.test.ts
key-decisions:
  - "The aggregate job is named ci and fails unless needs.test.result is success; the result reaches the shell only through env"
  - "publint runs as npx --yes publint@^0.3.25 (the CLAUDE.md range), not an exact pin"
  - "The unit test builds the forbidden literals from string parts so the test file never spells them as one token"
requirements-completed: []
status: pending-human-verification
duration: 20min
completed: 2026-12-03
actuals:
  tokens: 9000
  tasks: 2
  commits: 2
plan_head_before: bbbfcd039ac5891483e030ec83e4a0c020a4a5b7b04cf41e8c98e7b2f4b7c42e
plan_head_after: a6d6679b8820802ceec641c762c7e674481aac1ede995613c256096096dcc8a7
---

# Phase 5 Plan 5: CI workflow and ICU-robust currency test Summary

Tasks 1 and 2 are complete and committed. Task 3 (the blocking-human end-of-phase checkpoint: first remote run, `ci` check names, failing leg turning `ci` red, branch protection) is NOT done and is pending human verification. Nothing was pushed, and requirements PKG-02 and TEST-04 are not marked complete until that checkpoint is approved.

## What was built

- Task 1 (tracer, `d24b6cb`): `smoke` now runs `node scripts/smoke.mjs` and `pack-check` runs `node scripts/pack-check.mjs` (every other script unchanged, `private`, `files`, `bin` and `engines` untouched). `.github/workflows/ci.yml` runs on `push` and `pull_request`, with top-level `permissions: contents: read`, a cancelling concurrency group, job `test` (`test (node 22)`, `test (node 24)`, ubuntu-latest, 15 minute timeout, fail-fast false) and job `ci` (`if: always()`, `needs: [test]`, 5 minute timeout). Test steps in order: checkout with `persist-credentials: false`, setup-node with `check-latest: true` and `cache: npm`, `npm ci`, typecheck, lint, format:check, test, build, `npx --yes publint@^0.3.25`, `npm run smoke`, `npm run pack-check`.
- Task 2 (`a6d6679`): the allowlisted-code test is now 'names allowlisted codes from ICU when it can and falls back to the alpha code when it cannot' (expected is `display.of(alpha) ?? alpha`), plus a new check proving the fallback with the unassigned code `XQZ`. `test/unit/ci-workflow.test.ts` (7 tests) guards step order, least privilege, the expression allowlist (`matrix.node`, `github.workflow`, `github.ref`, `needs.test.result`), the env-only passing of the aggregate result, the hardening settings and the forbidden literals.

## Local chain result (Task 1 verify)

The exact CI step list, run in order with `MONOBANK_TOKEN` unset on Node v26.13.1 (the developer machine; CI will use 22 and 24): `npm ci`, typecheck, lint, format:check, `npm test` (41 files, 989 tests at that point), build, publint 0.3.25 ("All good!"), `npm run smoke` ("smoke: passed (27 checks)"), `npm run pack-check` ("pack-check: passed (69 files packed, tools: get_client_info, get_currency_rates, get_net_worth, get_statement)"). Exit 0, 30 s wall clock with warm npm and npx caches. After Task 2 the full gate passes with 42 files and 997 tests.

The remote run, the check names (research A2: `ci` is the required-check context for the aggregate job) and the aggregate semantics (research A6: a red leg turns `ci` red) are confirmed only at the Task 3 checkpoint.

## Mutation check: currency fallback

Changed `DISPLAY_NAMES.of(alpha) ?? alpha` to `?? ''` in `src/domain/currency.ts`. `npx vitest run test/unit/currency.test.ts` failed 2 tests (the allowlisted-code test and the `XQZ` fallback test), 15 passed. Line restored with `git checkout -- src/domain/currency.ts`; `git diff --exit-code src/domain/currency.ts` exits 0. Both new assertions bite.

## Negative control: workflow expression allowlist

Inserted `- run: echo ${{ github.event.pull_request.title }}` as a step in the test job. `npx vitest run test/unit/ci-workflow.test.ts` failed 1 test ('only interpolates allowlisted expressions': `github.event.pull_request.title` is not in the allowlist), 6 passed. Workflow restored; `git diff --exit-code .github/workflows/ci.yml` exits 0.

## Manual step: branch protection

In the GitHub repository go to Settings, Branches, add a protection rule for `master`, enable "Require status checks to pass before merging" and select the check named `ci`. Until this is set, a red `ci` does not block a merge: the workflow produces the verdict, only the repository setting enforces it (D-11).

## Task 3: pending human verification (blocking-human)

Not executed and not auto-approved. The human must do, verbatim from the plan:

1. Make sure the GitHub repository bateikoEd/monobank-mcp exists, push this phase's branch and open a pull request into master.
2. In the pull request's Checks tab and the Actions run, confirm: workflow ci ran for the push and for the pull request; jobs "test (node 22)", "test (node 24)" and "ci" are green; each test leg shows npm ci, typecheck, lint, format:check, test, build, publint, smoke and pack-check in that order; no secret or token is configured; the check to require is named exactly "ci" (research A2).
3. On a scratch branch, push one commit that makes a single test fail (for example change one expected string in test/matrix/get-statement.cells.ts), wait for CI, confirm the failing leg and the aggregate "ci" job are both red (research A6), then delete the scratch branch.
4. In Settings, Branches, add a protection rule for master with "Require status checks to pass before merging" and select "ci"; confirm a pull request with a red "ci" cannot be merged.
5. Reply "approved" with the check names seen, or describe what failed. If a leg failed, paste only the failing step name and its error line (never a token or account data); a failure is planned as a gap-closure fix rather than approved.

Human reply: pending.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] ESLint dot-notation error in the new test**
- **Found during:** Task 2 full-gate run
- **Issue:** `pkg.scripts['smoke']` failed `@typescript-eslint/dot-notation`
- **Fix:** use `pkg.scripts.smoke`; `pack-check` keeps bracket access because of the hyphen
- **Files modified:** test/unit/ci-workflow.test.ts
- **Commit:** a6d6679 (fixed before the commit)

Otherwise the plan was executed as written. Note for the plan's "Interfaces" text: the mutation `?? ''` is meaningful because `currencyName` uses a `fallback: 'none'` DisplayNames instance, so the `?? alpha` branch is the live fallback.

## Known Stubs

None.

## Threat Flags

None. The workflow introduces no new surface beyond the plan's threat model (T-05-21 to T-05-29); T-05-26 (mutable `@v7` tags) remains accepted until Phase 6.

## Self-Check: PASSED

- FOUND: .github/workflows/ci.yml, test/unit/ci-workflow.test.ts, test/unit/currency.test.ts, package.json
- FOUND commits: d24b6cb, a6d6679 (`git ls-files .github/workflows/ci.yml` prints the path)
