# Phase 3: Client Info and Net Worth - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-02
**Phase:** 3-Client Info and Net Worth
**Areas discussed:** Token path and base URL, Tool shape, Money and exponents, Credit accounts, Net worth conversion, PII omission, Limiter and cache, Personal-endpoint errors, Folded follow-ups, Tests, Live verification

Run with `--auto`: all gray areas were selected and the recommended option was chosen for each question without prompting the user. The `--auto.` argument had a trailing period, which was treated as `--auto`.

---

## Token path and base URL

| Option | Description | Selected |
|--------|-------------|----------|
| Header only when `auth: true`; https only, http for loopback; warn when override set | Closes Phase 2 follow-ups F3 and F4 | ✓ |
| Keep `z.url()` and send the token to any base URL | Token could go to an arbitrary scheme or host | |

**User's choice:** [auto] recommended default

## Tool shape

| Option | Description | Selected |
|--------|-------------|----------|
| Real `get_client_info` plus separate `get_net_worth` | Same stub name, net worth is its own derived tool | ✓ |
| One combined tool | Hides the cheap net-worth path and bloats output | |

**User's choice:** [auto] recommended default

## Money and exponents

| Option | Description | Selected |
|--------|-------------|----------|
| Integer minor units, decimal string plus `minor`, exponent from the vendored ISO table | Matches the PROJECT.md decision | ✓ |
| `amount / 100` and `Intl.NumberFormat` | Wrong for non-2-decimal currencies, float artifacts | |

**User's choice:** [auto] recommended default

## Credit accounts

| Option | Description | Selected |
|--------|-------------|----------|
| `ownFunds = balance - creditLimit`, all three shown, flagged as unverified | Avoids telling the user credit is their money | ✓ |
| Show `balance` only | Misleading for credit cards | |

**User's choice:** [auto] recommended default

## Net worth conversion

| Option | Description | Selected |
|--------|-------------|----------|
| `rateBuy`, else `rateCross`, else "not converted"; integer math, one rounding rule | Explicit and labelled | ✓ |
| Invert or chain rates silently | Hides errors in the total | |

**User's choice:** [auto] recommended default

## PII omission

| Option | Description | Selected |
|--------|-------------|----------|
| Drop at the zod boundary, no reveal option, keep opaque `id` | Nothing for the model to ask for | ✓ |
| Add an `includeSensitive` flag | Prompt-injection lever, not needed yet | |

**User's choice:** [auto] recommended default

## Limiter and cache

| Option | Description | Selected |
|--------|-------------|----------|
| Per-endpoint min-interval gate, fail fast, bucket-keyed, 60 s cache with in-flight de-dup, 15 min stale cap | No sleeping, one-line change if the limit turns out shared | ✓ |
| Sleep or queue until the window opens | Risks client timeouts | |

**User's choice:** [auto] recommended default

## Personal-endpoint errors

| Option | Description | Selected |
|--------|-------------|----------|
| 403 JSON is an auth error, 403 non-JSON is an IP block, status plus "is JSON" only | Never forwards body text | ✓ |
| Treat every 403 the same | Gives a wrong fix for a bad token | |

**User's choice:** [auto] recommended default

## Folded follow-ups

| Option | Description | Selected |
|--------|-------------|----------|
| Fold F1 (rate bounds and formatting) and F2 (generator escaping) | Net worth does arithmetic on rates | ✓ |
| Leave them for later | F1 would feed bad numbers into net worth | |

**User's choice:** [auto] recommended default

## Tests

| Option | Description | Selected |
|--------|-------------|----------|
| Injected fetch and clock, fixtures per case, e2e against the fake server, canary across both tools | No network | ✓ |
| Hit the live API | Needs the user's real token, flaky and rate-limited | |

**User's choice:** [auto] recommended default

## Live verification

| Option | Description | Selected |
|--------|-------------|----------|
| Ship as documented-but-unverified, plus one optional manual spike with the user's own token | Plans do not block on it | ✓ |
| Block the phase until verified live | Needs the real token in the workflow | |

**User's choice:** [auto] recommended default

---

## Claude's Discretion

- File layout, output wording, log lines, the rate upper bound and stale-window details.

## Deferred Ideas

- Statements (Phase 4), `convert_currency` and spending summaries, a PII reveal opt-in, webhook management, CI smoke and the full fixture set (Phase 5), live confirmation of limits and bodies.
