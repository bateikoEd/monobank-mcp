---
phase: 02-currency-rates-end-to-end
plan: 01
subsystem: domain-lookups
tags: [iso-4217, iso-18245, mcc, currency, generated-data, intl-displaynames]

requires:
  - phase: 01-walking-skeleton-and-handshake
    provides: ESLint/Prettier/vitest toolchain, src layout, lockfile
provides:
  - Vendored ISO 4217 table (numeric, alpha, ISO exponent, withdrawn) with a never-throwing describeCurrency
  - Vendored ISO 18245 MCC table and ranges with a never-throwing describeMcc ('MCC 1234' fallback)
  - Real-shaped /bank/currency fixture test/fixtures/currency/rates-ok.json
  - Dev-only generator scripts that reproduce both data files byte-for-byte
affects: [02-02, 02-03, phase-3, phase-4]

tech-stack:
  added: []
  patterns:
    - "Generated data modules with source and licence header, produced by committed scripts/*.mjs and formatted by Prettier"
    - "Pure domain lookups use Map.get only and return fallback labels instead of throwing"

key-files:
  created:
    - scripts/generate-currencies.mjs
    - src/data/currencies.ts
    - src/domain/currency.ts
    - test/fixtures/currency/rates-ok.json
    - test/unit/currency.test.ts
    - scripts/generate-mcc.mjs
    - src/data/mcc.ts
    - src/domain/mcc.ts
    - test/unit/mcc.test.ts
  modified:
    - .planning/PROJECT.md

key-decisions:
  - "Currency exponents come from the vendored ISO 4217 table, not Intl.NumberFormat (research Pitfall 4); recorded as a PROJECT.md Key Decisions row that supersedes the CLAUDE.md Intl row. CLAUDE.md was not edited."
  - "D-05 narrowed: the Intl.DisplayNames test checks every alpha code except the KNOWN_UNRESOLVED allowlist {XAD}; currencyName falls back to the alpha code for those (research Pitfall 5, assumption A5)."
  - "MCC descriptions are English only; MCC_RANGES is generated and exported but unused in Phase 2."

requirements-completed: [NORM-02, TEST-01]

plan_head_before: af2eb7f8a51aa6641a362d5b6050f304f07546de68126c0a86c20b31bff235fc
plan_head_after: 2bffa0d
commits: 2

actuals:
  tokens: 12100 # chars/4 over the 9 created source, data, script, test and fixture files (48344 chars)
  tasks: 2
  commits: 2 # MEASURED: git rev-list --count af2eb7f..HEAD before this docs commit

status: complete
---

# Phase 2 Plan 01: ISO currency and MCC lookup tables Summary

Generated ISO 4217 (SIX lists one and three, 193 rows) and ISO 18245 MCC (280 codes, 18 ranges) tables with non-throwing `describeCurrency` and `describeMcc` lookups, so `describeCurrency(840)` is USD / "US Dollar" / exponent 2 and `describeMcc(5815)` is `MCC 5815`.

## Accomplishments

- **Task 1 (9a8d9d6, tracer):** `scripts/generate-currencies.mjs` turns SIX list one and list three into `src/data/currencies.ts`. `describeCurrency`, `findCurrencyByAlpha` and `currencyName` in `src/domain/currency.ts` use `Map.get` only and never throw. The real-shaped `rates-ok.json` fixture (6 entries, including withdrawn 975 BGN) is committed, and every code in it resolves. The PROJECT.md Key Decisions row records the exponent override.
- **Task 2 (2bffa0d):** `scripts/generate-mcc.mjs` turns the python-iso18245 CSVs into `src/data/mcc.ts`. `describeMcc` normalizes to a zero-padded 4-digit key, returns the description, `MCC 1234` for unlisted codes and `MCC unknown` for junk, and never echoes raw input.

## Data provenance

| Item | Value |
|------|-------|
| ISO 4217 list one | `Pblshd="2026-09-17"` (SIX Group) |
| ISO 4217 list three | `Pblshd="2026-01-01"` (SIX Group) |
| Currency rows | 193 (research counted 192; SIX amended the list since). Withdrawn rows kept: 191 HRK, 694 SLL, 975 BGN among others, with `exponent: null` |
| MCC source | `jleclanche/python-iso18245`, branch `master`, files read on 2026-12-02 (the repo commit hash was not available; the CSVs were downloaded by the orchestrator, so only "master" is recorded) |
| MCC rows | 280 codes, 18 ranges |
| Intl allowlist on the executing Node (26.13.1) | `XAD` only; nothing beyond the planned allowlist was needed |

Both generated files reproduce byte-for-byte: re-running each generator on the same inputs and piping through `prettier --stdin-filepath` gives output identical to the committed file. No `.xml` or `.csv` is in the repository. MCC descriptions are untrusted text from a third-party file; they are embedded as JSON string literals and never interpreted.

## D-05 narrowing (XAD)

D-05 says a unit test checks that `Intl.DisplayNames` resolves every alpha code. The test checks every alpha code except the explicit `KNOWN_UNRESOLVED = new Set(['XAD'])` allowlist. `XAD` has no ICU/CLDR name on Node 22.23.5, 24.23.0 or 26.13.1 (research Pitfall 5), and `currencyName` falls back to the alpha code for it. Research verified only those three Node patch versions (assumption A5): an older Node 22.x with an older ICU may leave more codes unresolved. Phase 5 must re-check this test on the Node 22 CI matrix and widen the allowlist if a pinned 22.x needs it.

## Licence note (assumptions A1 and A2, for user review)

- **A1, ISO 4217 data:** only the factual columns (numeric code, alpha code, minor-unit exponent) are vendored from SIX Group, the ISO 4217 Maintenance Agency, whose page says the lists are "made available online and free of charge" and states no licence terms. No ISO names or text are stored; names come from `Intl.DisplayNames` (ICU/CLDR). Residual legal risk is low but non-zero.
- **A2, MCC data:** the MIT licence of `jleclanche/python-iso18245` covers the repository, but the description text originates in ISO 18245 (ISO copyright). English only; no permissively licensed Ukrainian list was found (A7). A lower-risk fallback is to write short own-wording descriptions for the roughly 30 codes seen in Monobank data plus the 18 range names.
- Both files carry attribution headers. If the user rejects either assumption, re-run the committed generator against a different source; no other code changes.

## Deviations from Plan

None in the code or tests; the plan was executed as written. One process deviation: Task 2 first stopped at a checkpoint because the executor's shell tool refused every command containing `raw.githubusercontent.com` (a false positive in the worktree git-safety check), so the orchestrator downloaded the two CSVs and supplied them. The generator was run against those files unchanged.

The ISO 4217 exponent source is a deliberate override of `.claude/CLAUDE.md` (exponents from Intl.NumberFormat) as instructed by the plan and the orchestrator; CLAUDE.md is untouched.

## Known Stubs

None. `describeMcc` and `MCC_RANGES` are intentionally unused in Phase 2 (D-06); Phase 4 consumes them.

## Threat Flags

None. The plan adds no network endpoint, auth path or trust-boundary file access at runtime; the generators are dev-only.

## Verification

`npm run typecheck && npm run lint && npm run format:check && npm test && npm run build` all pass: 8 test files, 72 tests (50 Phase 1 tests plus 16 currency and 6 MCC tests). The `jq` dependency gate passes: runtime dependencies are exactly `@modelcontextprotocol/server` and `zod`, and `files` is `["dist"]`.

## Self-Check: PASSED

All nine created files exist and both task commits (9a8d9d6, 2bffa0d) are ancestors of HEAD.
