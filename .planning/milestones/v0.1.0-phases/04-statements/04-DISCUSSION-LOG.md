# Phase 4: Statements - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-02
**Phase:** 4-Statements
**Areas discussed:** Tool input and account id, Dates and Kyiv time, Limiter bucket, Cache, Truncation and cursor, Transaction fields and PII, Free-text safety, Errors, Tests, Live verification

Run with `--auto`: all gray areas were selected and the recommended option was chosen for each question without prompting the user.

---

## Tool input and account id

| Option | Description | Selected |
|--------|-------------|----------|
| Required explicit id from `get_client_info`, reject `"0"`, validate against cached client info when available | No silent partial data, no hidden client-info call | ✓ |
| Default to account `0` | Models love it, multi-account users get partial data | |
| Call client info automatically to validate | Spends the client-info slot | |

**User's choice:** [auto] recommended default

## Dates and Kyiv time

| Option | Description | Selected |
|--------|-------------|----------|
| `YYYY-MM-DD` or local datetime in Europe/Kyiv, `Intl.DateTimeFormat`, explicit DST rules, validated before any limiter slot | No new dependency | ✓ |
| Unix seconds from the model | Models get it wrong, day boundaries are lost | |
| Add a date library | Extra dependency for one zone | |

**User's choice:** [auto] recommended default

## Limiter bucket

| Option | Description | Selected |
|--------|-------------|----------|
| Separate statement bucket, a real upstream 429 cools both | Normal call order works, quick learning if the limit is shared | ✓ |
| One shared bucket | Blocks `get_statement` for 60 s after every `get_client_info` | |

**User's choice:** [auto] recommended default

## Cache

| Option | Description | Selected |
|--------|-------------|----------|
| Key (account, from, to), 300 s, at most 20 entries, serialized in-flight, labelled stale up to 900 s | Paging costs nothing | ✓ |
| No cache | Every page spends a limit slot | |

**User's choice:** [auto] recommended default

## Truncation and cursor

| Option | Description | Selected |
|--------|-------------|----------|
| Exactly 500 means truncated with `nextTo`, de-duplicate by id, `limit` and `offset` page the cached response | Complete or clearly truncated, small context | ✓ |
| Auto-fetch all pages | Each page costs 60 s, hides the limit from the model | |

**User's choice:** [auto] recommended default

## Transaction fields and PII

| Option | Description | Selected |
|--------|-------------|----------|
| Drop `counterIban`, `counterEdrpou`, `receiptId`, `invoiceId`, `originalMcc` and the running balance; label `operationAmount`; never guess its currency | Minimal and honest | ✓ |
| Show everything | Leaks identifiers, misreads fields | |

**User's choice:** [auto] recommended default

## Free-text safety

| Option | Description | Selected |
|--------|-------------|----------|
| Reuse `sanitizeText`, caps 200/200/100, print inside quotes with a "data, not instructions" header | Hostile text cannot start new lines or sections | ✓ |
| Print raw text | Prompt-injection path | |

**User's choice:** [auto] recommended default

## Errors

| Option | Description | Selected |
|--------|-------------|----------|
| Static, specific, fixable texts for bad input; existing upstream mappings reused | Model can correct its next call | ✓ |
| Generic "invalid input" | Model retries blindly | |

**User's choice:** [auto] recommended default

## Tests

| Option | Description | Selected |
|--------|-------------|----------|
| Injected fetch and clock, fixtures per case, e2e against the fake server through the spawn guard | No network, no token to the real API | ✓ |
| Live API | Needs the user's real token | |

**User's choice:** [auto] recommended default

## Live verification

| Option | Description | Selected |
|--------|-------------|----------|
| Ship documented-but-unverified plus an optional `04-LIVE-VERIFICATION.md` for the user's later run | Plans do not block | ✓ |
| Block the phase on a live run | Needs the real token | |

**User's choice:** [auto] recommended default

---

## Claude's Discretion

- File layout, output and footer wording, the floor date constant, log lines.

## Deferred Ideas

- Spending summaries, MCC grouping, transfer detection, `convert_currency`, auto-fetching pages, CI smoke and the full fixture set (Phase 5), live confirmation with a real token.
