# Phase 2: Currency Rates End to End - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-02
**Phase:** 2-Currency Rates End to End
**Areas discussed:** Tool shape and filter, Currency and MCC tables, HTTP and error mapping, Cache and stale policy, Wiring, Tests

Run with `--auto`: all gray areas were selected and the recommended option was chosen for each question without prompting the user.

---

## Tool shape and filter

| Option | Description | Selected |
|--------|-------------|----------|
| `pairs` array, default USD/UAH, EUR/UAH, EUR/USD | Small default answer, bare code means vs UAH | ✓ |
| Return every upstream pair | 100+ rows, wastes model context | |
| Separate tool per currency | Tool sprawl | |

**User's choice:** [auto] recommended default
**Notes:** Unknown pair is a normal result listing what was not found, not an error.

## Currency and MCC tables

| Option | Description | Selected |
|--------|-------------|----------|
| Vendored tables + `Intl.DisplayNames` names, fallback label | Matches CLAUDE.md "What NOT to Use" | ✓ |
| `currency-codes` / `merchant-category-codes` packages | Stale, extra runtime dependency | |

**User's choice:** [auto] recommended default
**Notes:** MCC table is built now because NORM-02 names it; Phase 4 consumes it.

## HTTP and error mapping

| Option | Description | Selected |
|--------|-------------|----------|
| Text-first parse, map by status code, static messages, no retries | Never forward upstream bodies | ✓ |
| Forward upstream error text | Token and PII leak path | |

**User's choice:** [auto] recommended default

## Cache and stale policy

| Option | Description | Selected |
|--------|-------------|----------|
| 300 s TTL, in-flight de-dup, stale up to 1 h when upstream fails, labelled | Rates degrade gracefully | ✓ |
| No stale serving | Hard failures on a flaky upstream | |

**User's choice:** [auto] recommended default

## Wiring

| Option | Description | Selected |
|--------|-------------|----------|
| One client per server instance, injected `fetch`/clock/base URL | Testable without network | ✓ |
| Module-level singleton client | Hidden state, harder tests | |

**User's choice:** [auto] recommended default

## Tests

| Option | Description | Selected |
|--------|-------------|----------|
| Unit tests with fake timers + stub `fetch`, e2e against a local fake server | No network in CI | ✓ |
| Hit the live API in tests | Flaky, rate-limited | |

**User's choice:** [auto] recommended default

---

## Claude's Discretion

- File layout inside `src/monobank/` and `src/domain/`, output wording, extra default pairs, log lines.

## Deferred Ideas

- Client info and net worth (Phase 3), statements (Phase 4), `convert_currency`, CI smoke and the full fixture set (Phase 5), live 429/403 verification.
