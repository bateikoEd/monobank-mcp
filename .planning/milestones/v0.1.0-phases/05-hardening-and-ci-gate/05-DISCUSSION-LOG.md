# Phase 5: Hardening and CI Gate - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-03
**Phase:** 5-Hardening and CI Gate
**Areas discussed:** Fixture matrix, Inspector smoke, CI workflow, Packed-tarball check, Hardening gap audit (all auto-selected, `--auto`)

---

## Fixture matrix

| Option | Description | Selected |
|--------|-------------|----------|
| Manifest plus shipped-path matrix | One scenario manifest, run through built `dist/` against the loopback fake, canary asserted everywhere | ✓ |
| Extend unit tests only | Add cases to existing unit files | |
| Per-tool ad hoc e2e files | No shared manifest | |

**User's choice:** [auto] recommended default
**Notes:** A missing tool-and-scenario cell fails a test.

## Inspector smoke

| Option | Description | Selected |
|--------|-------------|----------|
| Node script, pinned Inspector ^2 | Portable, asserts initialize, four tools, readOnlyHint, config error | ✓ |
| Keep the `jq` one-liner | Needs jq, checks one name only | |

**User's choice:** [auto] recommended default
**Notes:** Environment cleaned of the token; `get_currency_rates` is not called (public network).

## CI workflow

| Option | Description | Selected |
|--------|-------------|----------|
| Node 22 and 24 matrix, least privilege, aggregate `ci` job | Single required check; branch protection documented as a manual step | ✓ |
| Single Node version | Misses the 22 floor | |
| Add coverage gate | Arbitrary threshold | |

**User's choice:** [auto] recommended default

## Packed-tarball check

| Option | Description | Selected |
|--------|-------------|----------|
| `npm pack`, clean install, `npx` bin handshake, contents allowlist | Mirrors a real user run | ✓ |
| Handshake only | Would not catch leaked files | |

**User's choice:** [auto] recommended default
**Notes:** `private: true` stays until Phase 6.

## Claude's Discretion

File layout and names, matrix split, Inspector timeouts, optional `publint`, CI display names.

## Deferred Ideas

Publish and release tooling, Dependabot, SHA pinning, extra OS runners, coverage gates, live token validation.
