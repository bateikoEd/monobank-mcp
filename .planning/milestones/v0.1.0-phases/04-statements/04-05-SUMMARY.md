---
phase: 04-statements
plan: 05
subsystem: domain
tags: [statement, renderer, money, paging, sanitizer, security]
requires:
  - phase: 04-statements
    provides: "04-01 formatKyivIso/formatUtcIso/LocalRule, 04-02 StatementItem/StatementResult/parseStatement and fixtures, 04-03 DOCUMENTED_LIMITS.statement and filler-aware sanitizeText"
provides:
  - "src/domain/statement.ts: formatStatementText, resolveAccountCurrency, ROWS_CHAR_BUDGET and the field caps"
  - "stalePhrase exported from src/domain/client-info.ts (wording unchanged)"
affects: [04-07, 04-08]
tech-stack:
  added: []
  patterns:
    - "Pure renderer: one line per record, JSON-quoted sanitized free text, bigint sums through formatMinor"
    - "Slice-aware cursor: nextOffset for local paging, nextTo only once the last fetched row is shown"
key-files:
  created:
    - src/domain/statement.ts
    - test/unit/statement.test.ts
  modified:
    - src/domain/client-info.ts
key-decisions:
  - "The row amount is labelled with the account currency (client-info memo, else inferred, else minor units only); the item currencyCode is used only for the original-amount part and for inference"
  - "A local CACHE_TTL_SECONDS = 300 constant keeps statement.ts free of runtime imports from src/monobank/; a test guards it against ENDPOINTS.statement.ttlSeconds"
  - "The offset-equals-total case (a slice of zero rows at the end of a truncated page) follows the contract literally: offset + shown === items.length prints nextTo"
requirements-completed: [TOOL-04, SEC-03, NORM-03, RELI-05]
status: complete
commits: 3
plan_head_before: 3daaf75f30e00c79c1e98b1b97cd54787b1bfaa5dc708983dd27e6a83529428b
plan_head_after: 7110ac7ee850095a0ea42f05454f95945504644e75e5e5c61d0e655367601d87
actuals:
  tokens: 9800
  tasks: 3
  commits: 3
completed: 2026-12-03
---

# Phase 4 Plan 05: Statement Renderer Summary

Pure statement-page renderer: one line per transaction with `[PENDING]` first for held items, exact money in the account currency (F1), honest `nextOffset` versus `nextTo` paging (F2), a 30,000-character rows budget (F7), a single-currency footer that excludes pending rows, and hostile text kept on one line inside JSON quotes.

## Tasks

| Task | Name | Commit | Files |
| ---- | ---- | ------ | ----- |
| 1 | Tracer: the normal fixture renders as the exact statement text | f6119b9 | src/domain/statement.ts, src/domain/client-info.ts, test/unit/statement.test.ts |
| 2 | Account currency, amounts, extras, pending rows, footer | f0bc625 | test/unit/statement.test.ts |
| 3 | Paging, budget, notes, stale header, hostile text, source guard | 7110ac7 | test/unit/statement.test.ts |

Tracer gate: the tracer `<verify>` (vitest on statement, get-client-info and net-worth, typecheck, lint, format) re-ran green before the expansion tasks; with the default human-verify mode and an automated-only verify there is no human checkpoint.

## What was built

- `src/domain/statement.ts` (about 250 lines): `resolveAccountCurrency(memo, items)`, `formatStatementText(result, options)` implementing output contract lines 1 to 11, private `money`, `quoted`, `mccText`, `rowText`, `footerLines`, `ruleNote`. No runtime import from `src/monobank/`, no clock, no env, no float arithmetic.
- `src/domain/client-info.ts`: `export` added to `stalePhrase`, nothing else (`git diff --numstat` is `1 1`).
- `test/unit/statement.test.ts`: 59 tests in the ten describe blocks of the plan (`output contract`, `account currency` with a nested `resolveAccountCurrency` block, `amounts and extras`, `pending and footer`, `paging`, `size budget`, `notes`, `stale`, `hostile text`, `source guard`).

## Verification

- `npx vitest run test/unit/statement.test.ts`: 59 passed; `test/unit/get-client-info.test.ts` and `test/unit/net-worth.test.ts` still pass.
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` (32 files, 753 tests), `npm run build`: all green, all with `MONOBANK_TOKEN` unset.
- Acceptance greps: `export function formatStatementText` 1, `export function stalePhrase` 1, `export function resolveAccountCurrency` 1, `ROWS_CHAR_BUDGET` 3, `describe('account currency'` 1, `describe('hostile text'` 1; the client-info diff is one line.
- Measured: a 500-row generated page at `limit 500` yields about 175 rows (at most 30,000 characters in the rows block) and a text under 35,000 characters; following `nextOffset` shows every id exactly once and only the last slice carries `nextTo`; a 500-row page of maximum-length rows stays bounded.

## Mutation checks (recorded, then reverted with `git checkout`)

1. Labelling the row amount with `item.currencyCode ?? accountCode`: 4 tests failed (the memo-840 foreign-currency row, the inferred case, the unknown-currency case and "never takes the amount label from the item currencyCode").
2. Printing `nextTo` whenever the page is truncated (ignoring the slice): 4 tests failed, including "limit 100 offset 0 ... no nextTo", the offset-past-the-end case and the follow-the-cursor loop.
3. Replacing `JSON.stringify` around the description with manual quotes: the first run passed all 58 tests, because the hostile fixture's description is cut at 200 code points before any quote or backslash. Added "escapes quotes and backslashes in the description, so it cannot close its own string"; the repeat of the mutation then failed exactly that test.

## Deviations from Plan

**1. [Rule 1 - Test gap] Hostile fixture could not prove description quoting**
- **Found during:** Task 3 mutation check
- **Issue:** the mutation "drop JSON.stringify around the description" passed the plan's hostile cases, so the acceptance mutation check did not fail as required.
- **Fix:** added one test with a description containing a quote, a pipe-delimited fake amount and a backslash, asserting the JSON-escaped form. No source change.
- **Commit:** 7110ac7

**2. [Rule 1 - Plan figure] The null-exponent example amount**
- The plan's behaviour list says memo 975 prints `BGN minor -100`; `exponent-0.json` carries -1200 and 5000, so the test pins `BGN minor -1200 (unknown minor-unit exponent)` and the footer sums of 5000, -1200 and 3800. The behaviour is the one the plan describes.

**3. [Rule 1 - Plan wording] Hostile fixture and the fake row**
- The plan says the fake statement row appears only inside the quotes. The fixture's description is cut by the 200 code point cap before the fake row, so the row never appears at all. The test asserts that `id ZZZ` is absent, that the only line containing the surviving fake amount text (`1000000.00`, from the quote-breakout counterparty, escaped) is the one real row, and that the fake heading never starts a line.

**4. [Process] Tests written after the implementation for Tasks 2 and 3**
- The implementation of the whole output contract was written in Task 1 (the contract is one function), so the Task 2 and 3 tests did not start red; they were written against the finished module and validated by the three mutation checks above. The TDD red step for those two tasks was therefore not observed.

**5. [Process] No plan-ledger file**
- The persisted ledger file under the shared git directory was not written; `plan_head_before` is the worktree's starting commit after the fast-forward (`3daaf75`), and `commits: 3` was measured with `git rev-list --count 3daaf75..HEAD`.

## Auth gates

None.

## Known Stubs

None. Every code path renders real data; the only absent value is the account currency, which is stated in the output when unknown.

## Threat Flags

None. No new network, auth, file or schema surface; the module is pure. T-04-12 (quoted, capped, single-line free text), T-04-13 (F1 labelling, mutation-checked), T-04-14 (30,000-character rows budget) and T-04-15 (slice-aware cursor, ids once across slices) are mitigated and tested. T-04-SC: no package installed or changed.

Residual (documented, not fixed): instruction-like wording inside the quotes still reaches the model's context, and confusable letters can impersonate a merchant (research mitigation 6).

## Notes for plan 04-07

- `formatStatementText` takes the already resolved range in `page.fromSeconds`/`page.toSeconds`; the tool passes `rules` from `parseKyivInput` and `toClamped` from its own clamp.
- `StatementTextOptions.limit` and `offset` are trusted (validated by the tool); an `offset` past the end renders the "past the last row" line and no footer.
- The renderer does not print `retryAfterSeconds` for a fresh result; it appears only in the STALE header and in the `nextTo` wait.

## Self-Check: PASSED

- FOUND: src/domain/statement.ts
- FOUND: test/unit/statement.test.ts
- FOUND commits: f6119b9, f0bc625, 7110ac7 (all ancestors of HEAD)
- `.planning/STATE.md`, `ROADMAP.md`, `REQUIREMENTS.md`, `.claude/CLAUDE.md`, `.planning/config.json` and `.planning/state.json` not edited, per the parallel-run instruction (the orchestrator updates them after merging).
