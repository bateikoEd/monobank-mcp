---
phase: 05-hardening-and-ci-gate
verified: 2026-12-03T15:55:00Z
status: passed
overrides:
  - item: Branch protection requiring the ci check on master (plan 05-05 final truth)
    decision: accepted and deferred to Phase 6 by the user on 2026-12-03 (close request)
    reason: private repo on a free plan, GitHub API returns HTTP 403; enable when the repo is public
score: 4/4 roadmap success criteria verified (plan-level branch-protection truth pending human action)
covered_files:
  - ".github/workflows/ci.yml"
  - ".planning/phases/05-hardening-and-ci-gate/05-01-PLAN.md"
  - ".planning/phases/05-hardening-and-ci-gate/05-01-SUMMARY.md"
  - ".planning/phases/05-hardening-and-ci-gate/05-02-PLAN.md"
  - ".planning/phases/05-hardening-and-ci-gate/05-02-SUMMARY.md"
  - ".planning/phases/05-hardening-and-ci-gate/05-03-PLAN.md"
  - ".planning/phases/05-hardening-and-ci-gate/05-03-SUMMARY.md"
  - ".planning/phases/05-hardening-and-ci-gate/05-04-PLAN.md"
  - ".planning/phases/05-hardening-and-ci-gate/05-04-SUMMARY.md"
  - ".planning/phases/05-hardening-and-ci-gate/05-05-PLAN.md"
  - ".planning/phases/05-hardening-and-ci-gate/05-05-SUMMARY.md"
  - "package.json"
  - "scripts/pack-check.mjs"
  - "scripts/smoke.mjs"
  - "test/e2e/expected-tools.test.ts"
  - "test/e2e/matrix.test.ts"
  - "test/matrix/cells.ts"
  - "test/matrix/get-client-info.cells.ts"
  - "test/matrix/get-currency-rates.cells.ts"
  - "test/matrix/get-net-worth.cells.ts"
  - "test/matrix/get-statement.cells.ts"
  - "test/matrix/manifest.test.ts"
  - "test/matrix/manifest.ts"
  - "test/unit/ci-workflow.test.ts"
  - "test/unit/currency.test.ts"
covered_digest: "v4:sha256:b2cb8dbd4ba804ec2b83d851eece61c028f2089dd2412307b9d9eb2e79707dce"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Enable branch protection on master requiring the status check `ci`, then confirm a PR with a red `ci` cannot be merged"
    expected: "Settings, Branches, rule for master lists `ci` as a required check; merge button is blocked while `ci` is red"
    why_human: "GitHub returns HTTP 403 (private repo, free plan). It is a repository setting, not code. Do it when the repo goes public (Phase 6). Plan 05-05's last truth asks for it; ROADMAP success criterion 3 does not literally require it."
---

# Phase 5: Hardening and CI Gate Verification Report

**Phase Goal:** A maintainer can trust the whole tool surface, because every failure mode is covered by fixtures and every push gets a pass or fail verdict from CI
**Verified:** 2026-12-03
**Status:** human_needed
**Re-verification:** No, initial verification

Note on mode: ROADMAP marks Phase 5 `mode: mvp`, but the goal is not in "As a ..., I want ..., so that ..." form (`user-story.validate` returns `valid: false`). This phase is infrastructure with no user-facing capability, so I applied the standard goal-backward method against the four roadmap success criteria and did not produce a User Flow Coverage table. Phase 4 was verified the same way. Consider dropping `mode: mvp` for this phase in ROADMAP.md.

## Goal Achievement

### Observable Truths (ROADMAP success criteria)

| #   | Truth | Status | Evidence |
| --- | ----- | ------ | -------- |
| 1 | Fixture suite covers normal, 500-item, foreign-currency, hold, jar, credit-card, hostile-text, 429, 403, malformed; all tools behave correctly; canary absent from every output | VERIFIED | `test/matrix/cells.ts` defines the 10 scenarios and 4 tools. `manifest.test.ts` pins 31 covered and 9 N/A cells, with the N/A set and reasons (each N/A is semantically justified, e.g. rates has no jars or holds). `test/e2e/matrix.test.ts` runs every covered cell through built `dist/index.js` over stdio against the loopback fake with a fresh canary per run. It asserts all-stdout-JSON-RPC, canary, MARKER and leak pattern absent from stdout, stderr and result text, no control, format or separator characters, and no requests to undeclared paths. Success fragments are derived from raw fixture values (for example `Showing 100 of 500 fetched`, `nextOffset: 100`, `-450.00 UAH (minor -45000)`). I ran `env -u MONOBANK_TOKEN npm test`: 42 files, 997 tests pass. |
| 2 | Inspector CLI smoke passes in CI with no token, lists every tool, and returns an actionable config error for token tools | VERIFIED | `scripts/smoke.mjs` drives `@modelcontextprotocol/inspector@^2` (D-05) against `dist/index.js`. It checks the exact tool list against `expected-tools.json`, `readOnlyHint`, and for each token tool Inspector exit 5, `isError`, and text naming `MONOBANK_TOKEN` and `claude mcp add`. It refuses to run if a token env var is set. I ran it locally: `smoke: passed (27 checks)`. CI run 47118691446: step "Inspector smoke" success on both Node legs. |
| 3 | GitHub Actions runs lint, typecheck, test and build on every push and PR; a failing check blocks green | VERIFIED (see human item for merge enforcement) | `.github/workflows/ci.yml` has `on: push, pull_request`, a Node 22/24 matrix, steps npm ci, typecheck, lint, format:check, test, build, publint, smoke, pack-check, and an aggregate `ci` job (`if: always()`, `needs: [test]`, `test "$RESULT" = success`). `test/unit/ci-workflow.test.ts` guards step order, least privilege and allowed expressions. `gh run view` shows all steps and `ci` green on 47118691446. Red control: run 47117712757 (scratch branch with a failing test) shows both legs and `ci` failure. I confirmed both with `gh`. The red-turns-ci-red behaviour is proven; actual merge blocking needs branch protection (human item). |
| 4 | CI packs the tarball, installs it in a clean directory and starts the `monobank-mcp` bin via `npx`, completing the handshake | VERIFIED | `scripts/pack-check.mjs` runs `npm pack` into a temp dir, installs into a second empty dir, runs `npx --no monobank-mcp` and handshakes through `@modelcontextprotocol/client`. It also enforces a tarball content policy and cleans up temp dirs in `finally`. I ran it locally: `pack-check: passed (69 files packed, tools: get_client_info, get_currency_rates, get_net_worth, get_statement)`; 0 leftover `monobank-pack-check-*` dirs. CI step "Packed tarball check" success on both legs. |

**Score:** 4/4 roadmap success criteria verified. 0 behavior-unverified.

### Plan-level truths not covered by a roadmap criterion

| Truth (plan) | Status | Evidence |
| ------------ | ------ | -------- |
| Human confirms branch protection requires `ci` on master (05-05 final truth) | NOT DONE, external limitation | `gh api .../branches/master/protection` returns HTTP 403 "Upgrade to GitHub Pro or make this repository public". Routed to human verification. Not a code gap. |
| ICU-robust currency test (05-05) | VERIFIED | `test/unit/currency.test.ts` passes locally and on the Node 24 leg in CI. |
| Smoke and pack-check refuse token, run with minimal env | VERIFIED | Code review (05-REVIEW.md) found no token leak path; scripts use PATH/HOME-only child env. |

### Required Artifacts

| Artifact | Status | Details |
| -------- | ------ | ------- |
| `test/matrix/{cells,manifest,expected-tools}.ts`, 4 `*.cells.ts`, `expected-tools.json` | VERIFIED | Present, substantive (19 to 216 lines), wired through `manifest.ts` into `matrix.test.ts` and `manifest.test.ts`. |
| `test/e2e/matrix.test.ts`, `expected-tools.test.ts` | VERIFIED | Run in the 997-test suite. |
| `scripts/smoke.mjs` (225 lines), `scripts/pack-check.mjs` (311 lines) | VERIFIED | Run locally and in CI. |
| `package.json` scripts `smoke`, `pack-check` | VERIFIED | `node scripts/smoke.mjs`, `node scripts/pack-check.mjs`; asserted by a unit test. |
| `.github/workflows/ci.yml` | VERIFIED | Runs on GitHub, see above. |
| `test/unit/ci-workflow.test.ts` | VERIFIED | Present and passing. Weaker than intended (WR-04). |

### Key Link Verification

| From | To | Status | Details |
| ---- | -- | ------ | ------- |
| `ci.yml` | `package.json` scripts smoke, pack-check | WIRED | CI steps call `npm run smoke` and `npm run pack-check`; both succeeded on GitHub. |
| manifest columns | `matrix.test.ts` driver | WIRED | `coveredRuns()` feeds the `it` loop; 31 cells run. |
| `expected-tools.json` | manifest, live tools/list test, smoke, pack-check | WIRED | One source, used by all four. |
| `ci` aggregate job | matrix `test` job | WIRED | Proven red by the scratch-branch run. |

### Data-Flow Trace (Level 4)

Not applicable: no rendered dynamic UI. The matrix bodies come from real fixture files or builders and are served by a loopback fake to the built server (FLOWING).

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| -------- | ------- | ------ | ------ |
| Full suite | `env -u MONOBANK_TOKEN npm test` | 42 files, 997 tests pass | PASS |
| typecheck, lint, format:check | `npm run typecheck / lint / format:check` | clean | PASS |
| Inspector smoke | `env -u MONOBANK_TOKEN npm run smoke` | `smoke: passed (27 checks)` | PASS |
| Packed tarball | `env -u MONOBANK_TOKEN npm run pack-check` | passed, 69 files, no leftover temp dirs | PASS |
| CI green | `gh run view 47118691446` | both legs and `ci` success, all steps success | PASS |
| CI red control | `gh run view 47117712757` | both legs and `ci` failure | PASS |

### Probe Execution

No `probe-*.sh` declared or present. Step skipped.

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
| ----------- | ----------- | ----------- | ------ | -------- |
| TEST-03 | 05-01, 05-02 | Fixtures cover normal, 500-item, foreign-currency, hold, jar, credit-card, hostile-text, 429, 403, malformed | SATISFIED | 31 covered cells plus 9 justified N/A over 4 tools, all executed through the built server; completeness gate in `manifest.test.ts`. |
| TEST-04 | 05-03 | Inspector CLI smoke test runs in CI without a token | SATISFIED | `scripts/smoke.mjs`; green in CI with no token. |
| PKG-02 | 05-04, 05-05 | GitHub Actions runs lint, typecheck, test and build, plus a packed-tarball `npx` check | SATISFIED | `ci.yml` run green on Node 22 and 24; pack-check step green. Merge enforcement via branch protection is outstanding (human item). |

No orphaned requirements: REQUIREMENTS.md maps exactly TEST-03, TEST-04, PKG-02 to Phase 5, and all three appear in plan frontmatter.

Bookkeeping, not gaps: REQUIREMENTS.md still shows these three as `Pending` and unchecked, and the ROADMAP progress row for Phase 5 reads `0/5 Not started`. Update them when closing the phase.

### Anti-Patterns Found

None blocking. No TBD/FIXME/XXX/TODO in phase files, no stubs, no `console.log` in smoke.

Unresolved 05-REVIEW.md warnings (advisory; none defeats a must-have, but worth fixing):

| File | Warning | Severity | Impact |
| ---- | ------- | -------- | ------ |
| `scripts/smoke.mjs:129`, `test/helpers/spawn.ts:97,138` | WR-01: collects output on `exit`, not `close` (confirmed by grep; `pack-check.mjs:112` uses `close`) | Warning | Possible flaky smoke gate; late stderr write could escape the canary assertion. Risk of a vacuous leak check, though stdout and result text are still checked and 997 tests pass reliably. |
| `scripts/pack-check.mjs`, `scripts/smoke.mjs` | WR-02: detached groups reaped only on timeout; SIGINT or SIGTERM skips `finally` | Warning | Local Ctrl-C or CI cancel can leave processes and temp dirs. |
| `scripts/pack-check.mjs:278-282` | WR-03: empty expected-tools file could pass vacuously | Warning | Needs a bad edit to trigger; the committed list has 4 names. |
| `test/unit/ci-workflow.test.ts:54-65` | WR-04: guard ignores block-scalar `run: \|` bodies and allowlists `github.ref` | Warning | Guard test can be bypassed by a future edit; current workflow is safe. |

Also noted from the review: IN-01 (unpinned `publint` and Inspector fetched at run time, mutable action tags), IN-02 (smoke `get_statement` range valid only by check ordering), IN-03, IN-04.

### Human Verification Required

#### 1. Branch protection requiring `ci` on master

**Test:** In GitHub Settings, Branches, add a rule for `master` requiring the status check `ci`. Open a PR with a red `ci` and try to merge.
**Expected:** The merge is blocked while `ci` is red.
**Why human:** A repository setting that GitHub refuses on a private free-plan repo (HTTP 403, reproduced by me). Enable when the repo goes public (Phase 6). Track it in the Phase 6 plan so it is not forgotten. The "blocks the green status" wording of criterion 3 is met by the aggregate `ci` check going red, which is proven.

### Gaps Summary

No code gaps. All four roadmap success criteria are verified by my own runs (suite, smoke, pack-check, typecheck, lint, format) and by GitHub run evidence (green run plus red control). The status is `human_needed` solely for the branch-protection setting, which is an external limitation and a manual follow-up for when the repository is public. Four unresolved review warnings are advisory and should be scheduled, ideally WR-01 and WR-04 before Phase 6 adds the publish job to the same workflow.

---

_Verified: 2026-12-03_
_Verifier: Claude (gsd-verifier)_
