---
phase: 06-open-source-release
plan: 05
subsystem: docs
tags: [readme, documentation, claude-desktop, claude-code, docker, release-please, i18n]

requires:
  - phase: 06-open-source-release
    provides: 06-02 shared tarball policy (scripts/package-policy.mjs) and ALLOW entries for README.md and README.uk.md
provides:
  - README.md with every D-20 section, npx and docker run -i --rm snippets for Claude Desktop, argv-free Claude Code commands
  - README.uk.md, a Ukrainian translation with byte-identical code blocks and a link back to the English source of truth
  - test/unit/readme.test.ts, which parses every snippet and enforces token safety, marker coverage, tool-table and Ukrainian parity
  - README.md added to REQUIRED in the tarball policy, so pack-check fails if it is missing
affects: [06-03 release-please extra-files (README.md, README.uk.md markers), 06-08 first release and human check]

requirements-completed: [PKG-03, PKG-07]

actuals:
  tokens: 9300
  tasks: 2
  commits: 2
plan_head_before: 82f21a29e0ec57debeccfd891c480cc4542ea303352dd61acf80b543199424e1
plan_head_after: b7042497570b2be51ce17f4b86ef7b04945674f39c215332debedb268085bd5a

tech-stack:
  added: []
  patterns:
    - "Fenced-block extractor plus per-snippet safety checks as a unit test over user-facing docs"
    - "Single-quoted ${VAR} reference in claude mcp add so the token never reaches argv, history or ~/.claude.json"

key-files:
  created:
    - README.md
    - README.uk.md
    - test/unit/readme.test.ts
  modified:
    - scripts/package-policy.mjs

key-decisions:
  - "Claude Code commands use -e 'MONOBANK_TOKEN=${MONOBANK_TOKEN}' in single quotes (not the double-quoted form from research Pitfall 11), so no documented command carries the token value."
  - "The PATH-workaround JSON snippet also pins the package version, so it sits in a release-please marker block like the other three pins."
  - "The Docker snippets use :latest and the npx snippets pin 0.1.0 inside markers (research Open Question 12)."

duration: 12min
completed: 2026-12-03
status: complete
---

# Phase 6 Plan 05: README and Ukrainian README Summary

**An English README that lets a user install from npx or `docker run -i --rm` in Claude Desktop and Claude Code with the token kept out of every argv, plus a Ukrainian translation with byte-identical code blocks, both machine-checked by `readme.test.ts`.**

## Accomplishments

- `README.md`: the twelve required level-2 headings in order, with the required level-3 sub-headings under Claude Desktop and Troubleshooting. Contents: what it does and that it is read-only, a four-row tool table, requirements, token issuing, Claude Desktop Option A (npx) and Option B (Docker, absolute docker path, `docker pull`, never `-t`), the three config file locations with restart and macOS log path, Claude Code commands, the PATH workaround, security notes (including the Inspector secrets-storage warning), five troubleshooting entries, updating, development and license.
- Claude Code section: the prose first says to set `MONOBANK_TOKEN` in the environment that starts `claude`, then gives `claude mcp add monobank -e 'MONOBANK_TOKEN=${MONOBANK_TOKEN}' -- npx -y @bateikoed/monobank-mcp@0.1.0` and the Docker variant, explains the single quotes, shows `claude mcp get monobank`, and gives a project-scope `.mcp.json` with the same `${MONOBANK_TOKEN}` reference.
- `README.uk.md`: same heading levels, tables, links, marker comments and code blocks as English; prose and heading texts translated; links back to the English file with the absolute URL in the second paragraph.
- `test/unit/readme.test.ts` (24 tests): JSON blocks parse; no args element contains `MONOBANK_TOKEN=`; `-e` is followed by exactly `MONOBANK_TOKEN`; no TTY flag; docker entries carry `run -i --rm` and the image; env token is the placeholder or the reference; shell lines carry no assignment or expansion of the token outside single quotes; every `claude mcp add` matches the single-quoted form; every pin lies inside a balanced marker block and only pin lines carry a semver; tool table equals `expected-tools.json`; absolute links; no provenance-with-0.1.0 line, home-directory path or emoji; code blocks pure ASCII; required headings in order; Ukrainian parity of heading levels, code blocks, marker blocks and the back-link.
- `scripts/package-policy.mjs`: `README.md` added to `REQUIRED`. pack-check now lists both READMEs in the tarball (74 files).

## Argv-rule negative control (Task 1)

With the npx `claude mcp add` line changed to double quotes (`-e "MONOBANK_TOKEN=${MONOBANK_TOKEN}"`), `npx vitest run test/unit/readme.test.ts` failed 2 of 11 tests:

- `keeps the token out of the argv of every documented shell command`: `AssertionError: expected 'claude mcp add monobank -e "MONOBANK_...' not to contain 'MONOBANK_TOKEN='`
- `documents claude mcp add for npx and Docker with the single-quoted reference`: `AssertionError: expected 'claude mcp add monobank -e "MONOBANK_...' to match /^claude mcp add monobank -e 'MONOBANK.../`

After restoring the single quotes the same run passed (11 of 11). The README was restored byte for byte from a saved copy.

## Verification evidence

- Tracer gate (auto mode active): readme test (11 passed), build, pack-check (73 files) and format:check re-run end to end before expansion. Tracer verified end-to-end, expanded to Task 2.
- Final gate, token unset: typecheck, lint, format:check clean; `npm test` 48 files and 1086 tests passed; build, `smoke: passed (27 checks)` and `pack-check: passed (74 files packed, tools: get_client_info, get_currency_rates, get_net_worth, get_statement)`; `npm pack --dry-run` lists README.md and README.uk.md.
- Acceptance greps: `docker run -i --rm` 2, `x-release-please-start-version` 4 in each README, `^## Troubleshooting$` 1, `'README.md'` in package-policy 1, `README.uk.md` in README.md 1, the single-quoted `claude mcp add` form 2, `blob/master/README.md` in README.uk.md 1, `README.uk.md` in the test 4.

## Task Commits

1. **Task 1 (tracer):** `f6d39f7` README.md, readme.test.ts, REQUIRED in package-policy.
2. **Task 2:** `b704249` README.uk.md and the parity tests.

## Deviations from Plan

None - plan executed exactly as written. Small notes:

- During Task 1, `describe.each` ran over README.md only (README.uk.md did not exist yet); Task 2 extended it to both files, as planned.
- Prettier reformatted the embedded JSON in the Docker snippet to a multi-line args array. The test is format-independent and the Ukrainian block was copied from the formatted English one, so parity holds.
- The plan's PATH-workaround snippet contains a pin, so it was wrapped in a marker block (the plan's "every pin inside a marker block" rule requires it); the README therefore has four marker blocks, not three.

## Follow-ups

- `CONFIG_ERROR_TEXT` in `src/errors.ts` (line 171) still suggests `claude mcp add monobank -e MONOBANK_TOKEN=<your token> -- ...`, a form that carries a literal token after `-e`. Changing tool output text is outside this phase (CONTEXT: no tool behaviour changes), so it is not edited. Next-milestone candidate: switch it to the single-quoted reference form the README documents.
- Human check (plan Task 1, `why_human`): after the first automated release (06-08) has pushed the image, add the Option B Docker snippet and the Option A npx snippet in Claude Desktop with your absolute docker path, fully restart, and ask for currency rates; without a token, asking for accounts must return the `MONOBANK_TOKEN` configuration message. Not driveable from the agent.
- The Docker snippets point at `ghcr.io/bateikoed/monobank-mcp:latest`, which does not exist until the first automated release (06-08) publishes it and the package is made public.

## Issues Encountered

None.

## Known Stubs

None.

## Threat Flags

None. T-6-20 and T-6-21 are mitigated by the single-quoted reference form and the shell-line rules (negative control above). T-6-22 is mitigated by the byte-identical code-block parity and the ASCII check. T-6-23 by the provenance-with-0.1.0 line check (the README never mentions provenance). T-6-24 by the Inspector warning in Security. T-6-25 by the TTY-flag check on JSON and shell snippets.

## Next Phase Readiness

- 06-03's release-please `extra-files` can list `README.md` and `README.uk.md`: every pin is in a start/end marker block, and only pin lines carry a semver there.
- 06-08 must publish the image before the Docker snippets work, and is the first real check of the human check above.

## Self-Check: PASSED

- Files found: README.md, README.uk.md, test/unit/readme.test.ts, scripts/package-policy.mjs.
- Commits found in history: f6d39f7, b704249.
