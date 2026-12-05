---
status: complete
phase: 05-hardening-and-ci-gate
source: 05-01-SUMMARY.md, 05-02-SUMMARY.md, 05-03-SUMMARY.md, 05-04-SUMMARY.md, 05-05-SUMMARY.md
started: 2026-12-03T11:57:08Z
updated: 2026-12-05T00:00:00Z
---

## Current Test
<!-- OVERWRITE each test - shows where we are -->

number: 1
name: Cold Start Smoke Test
expected: |
  Delete dist/, then run: npm run build && env -u MONOBANK_TOKEN npm run smoke
  The build succeeds and the smoke script ends with "smoke: passed (27 checks)": handshake ok, exactly four tools (get_client_info, get_currency_rates, get_net_worth, get_statement), each with readOnlyHint, and a MONOBANK_TOKEN configuration error for the three token tools.
awaiting: none (all tests resolved)

## Tests

### 1. Cold Start Smoke Test
expected: Delete dist/, then run "npm run build && env -u MONOBANK_TOKEN npm run smoke". Build succeeds; the last stdout line is "smoke: passed (27 checks)" with four tools listed and the config error for the three token tools.
result: pass (run by Claude 2026-12-03: smoke passed, 27 checks)

### 2. Fixture matrix runs through the built server
expected: Run "env -u MONOBANK_TOKEN npm test". 42 test files and 997 tests pass, including test/e2e/matrix.test.ts (31 covered cells across 4 tools) and test/matrix/manifest.test.ts (completeness gate).
result: pass (run by Claude: 42 files, 997 tests)

### 3. Packed tarball installs and starts via npx
expected: Run "env -u MONOBANK_TOKEN npm run pack-check". It prints "pack-check: passed (69 files packed, tools: get_client_info, get_currency_rates, get_net_worth, get_statement)" and leaves no monobank-pack-check-* directory in your temp folder.
result: pass (run by Claude: 69 files packed, no leftover temp dir)

### 4. CI runs green on GitHub (Node 22 and 24)
expected: After pushing the branch and opening a PR into master, workflow "ci" runs; jobs "test (node 22)", "test (node 24)" and "ci" are green, and each test leg shows npm ci, typecheck, lint, format:check, test, build, publint, smoke, pack-check in that order.
result: pass (run 47117263771: test (node 22), test (node 24), ci all success)

### 5. A failing leg turns the aggregate ci check red
expected: On a scratch branch, one commit that breaks a single test makes that leg and the aggregate "ci" job red. Delete the scratch branch afterwards.
result: pass (scratch branch with failing test: both legs and ci failure; branch deleted)

### 6. Branch protection requires ci on master
expected: In GitHub Settings, Branches, a rule for master requires the status check "ci", and a PR with a red "ci" cannot be merged.
result: skipped: private repo on free plan, GitHub refuses branch protection (HTTP 403); enable when the repo is public (Phase 6)
resolution: closed in Phase 6 (2026-12-05): repo public, branch protection on master requires ci; see 06-VERIFICATION.md

## Summary

total: 6
passed: 5
issues: 0
pending: 0
skipped: 1
blocked: 0

## Gaps

[none yet]
