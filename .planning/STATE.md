---
gsd_state_version: "1.0"
milestone: v0.1.0
status: Awaiting next milestone
stopped_at: Phase 6 complete — all phases complete
last_updated: "2026-12-05T19:16:37.734Z"
last_activity: 2026-12-05
last_activity_desc: Milestone v0.1.0 completed and archived
progress:
  total_phases: 6
  completed_phases: 6
  total_plans: 37
  completed_plans: 37
current_phase: 6
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-02)

**Core value:** Claude can securely and reliably read a user's Monobank data through well-designed MCP tools, with the personal token never leaving the user's machine.
**Current focus:** Phase 6 — Open-Source Release

## Current Position

Phase: Milestone v0.1.0 complete
Plan: —
Status: Awaiting next milestone
Last activity: 2026-12-05 — Milestone v0.1.0 completed and archived

## Performance Metrics

**Velocity:**
- Total plans completed: 37
- Average duration: - min
- Total execution time: 0.0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 1 | 5 | - | - |
| 2 | 5 | - | - |
| 3 | 5 | - | - |
| 4 | 8 | - | - |
| 5 | 5 | - | - |
| 6 | 9 | - | - |

**Recent Trend:**
- Last 5 plans: -
- Trend: -

*Updated after each plan completion*
**Per-Plan Metrics:**

| Plan | Duration | Tasks | Files |
|------|----------|-------|-------|
| Phase 1 P01 | 15min | 3 tasks | 10 files |
| Phase 01 P02 | 12min | 3 tasks | 10 files |
| Phase 1 P03 | ~1h incl. human checkpoint | 3 tasks | 3 files |
| Phase 1 P04 | ~10min | 3 tasks | 8 files |
| Phase 01 P05 | n/a | 3 tasks | 7 files |
| Phase 02 P01 | 8min | 2 tasks | 10 files |
| Phase 02 P02 | ~15min | 3 tasks | 13 files |
| Phase 02 P05 | 25min | 3 tasks | 8 files |
| Phase 06 P01 | 10min | 3 tasks | 9 files |
| Phase 06 P02 | 8min | 3 tasks | 8 files |
| Phase 06 P03 | 7 min | 2 tasks | 7 files |
| Phase 06 P04 | 15min | 3 tasks | 7 files |
| Phase 06 P05 | 12 min | 2 tasks | 4 files |
| Phase 06 P06 | 12 min | 3 tasks | 5 files |
| Phase 06 P07 | 2 sittings | 3 tasks | 3 files |
| Phase 06 P08 | 1 sitting | 3 tasks | 3 files |
| Phase 06 P09 | 1 sitting | 3 tasks | 1 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- [Roadmap]: Net worth (TOOL-05) folded into Phase 3 with client-info, since it derives from client-info plus rates and needs no statement call
- [Roadmap]: Tests attach where they first matter: TEST-02 in Phase 1 (stdout cleanliness), TEST-01 in Phase 2; the fixture matrix and CI gate land in Phase 5
- [Roadmap]: SDK choice (v2 `@modelcontextprotocol/server` first, v1 fallback) is decided by the Phase 1 handshake spike; confine SDK imports to `index.ts`, `server.ts` and `tools/register.ts`
- [Roadmap]: Missing-token policy is start-anyway (warn on stderr, token-gated tools return a config error); npm name is scoped `@bateikoed/monobank-mcp`
- [Phase 1]: Package is private:true until Phase 6 to block accidental publish
- [Phase 1]: process.env reads restricted by lint to src/config.ts and src/index.ts; built-in Error throws banned in src/tools
- [Phase 1]: Phase 1 commits go on branch gsd/phase-1-walking-skeleton-and-handshake because master is protected
- [Phase 01]: get_client_info stub carries one described optional field (refresh) so the described-schema check is never vacuous
- [Phase 1]: SDK 2.x confirmed (@modelcontextprotocol/server ^2.4.0, serveStdio) by real-client spike; see SPIKE.md
- [Phase 1]: X-Token redaction is applied before exact-match token replacement; Config masks the token via non-enumerable toJSON and inspect hooks; EnvValidationError names variables only
- [Phase 02]: Currency exponents come from the vendored ISO 4217 table, not Intl.NumberFormat (supersedes the CLAUDE.md Intl row)
- [Phase 02]: D-05 narrowed: Intl.DisplayNames test allows KNOWN_UNRESOLVED {XAD}; currencyName falls back to the alpha code; Phase 5 re-checks on the Node 22 CI matrix
- [Phase 02]: 02-02: tracer serves the omitted-pairs default set only; pairs filter in 02-03, 403/429 in 02-04, cache and stale in 02-05
- [Phase 02]: 02-05: Cooldown state lives in the single MonobankClient; MalformedResponseError never serves stale data; rates cadence worded as a refresh cadence, not a request limit
- [Phase 06]: 06-01: workflow scanner treats run block scalars and run continuation lines as run code; expressions allowed only under the YAML key where they are safe (EXPRESSION_RULES)
- [Phase 06]: 06-01: PKG-01 and PKG-05 left open after plan 01; it delivers Phase 5 carryover fixes and the SERVER_VERSION marker, not publish or release automation
- [Phase 06]: 06-02: scope @bateikoed confirmed by user, LICENSE holder Eduard Bateiko; MIT and mcpName io.github.bateikoEd/monobank-mcp committed; tarball policy shared in scripts/package-policy.mjs
- [Phase 06]: 06-03: MONOBANK_TOKEN declared once per package entry in server.json (schema has environmentVariables only per package); isRequired true; npm entry kept first for release-please
- [Phase 06]: 06-04: image installs its own npm pack tarball (equivalent content, not the release artifact); container-check canary build-arg proves the token never reaches a layer
- [Phase 06]: 06-05: Claude Code commands use the single-quoted -e 'MONOBANK_TOKEN=${MONOBANK_TOKEN}' reference so the token never reaches argv, shell history or ~/.claude.json; readme.test.ts enforces it
- [Phase 06]: 06-05: Every pinned @bateikoed/monobank-mcp@x.y.z in README.md and README.uk.md sits inside a release-please marker block (four blocks each); README.md is REQUIRED in the tarball policy
- [Phase 06]: 06-06: release PRs use the default GITHUB_TOKEN and are merged by the repository admin (release-PR CI option admin-merge); verify job still gates publishing
- [Phase 06]: 06-06: tarball built and verified in read-only verify job, published from artifact by publish-npm (no checkout, OIDC only); publish-image waits for publish-npm
- [Phase 06]: 06-07: history published as is (accept); 4 gitleaks findings reviewed as false positives; v0.1.0 baseline release merged to master via PR #1, nothing published, repo still private
- [Phase 06]: 06-08: 0.1.1 and 0.1.2 burned by failed first-release attempts; first automated publish is 0.1.3 with provenance
- [Phase 06]: 06-09: release.yml kept as D-10 wrote it (no registry-url fallback); branch protection requires ci with enforce_admins false (admin-merge)

### Pending Todos

None yet.

### Blockers/Concerns

- [Phase 2]: Verify live 429 and 403 bodies, `Retry-After`, and the `/bank/currency` interval; branch on status code, keep limits as data in `endpoints.ts`
- [Phase 2]: Pick a permissive source and licence for ISO 4217 and MCC tables
- [Phase 3]: Unknown whether the 60 s limit is per endpoint or shared across the token; make the budget configurable and verify credit-card `balance` and `creditLimit` semantics with real data
- [Phase 4]: Verify `operationAmount` currency semantics, the 500-item cap behavior, and client output-size and timeout limits
- [Phase 6]: Trusted-publisher bootstrap order (manual first publish, then OIDC) and `mcpName` casing need confirmation

### Quick Tasks Completed

| # | Description | Date | Commit | Directory |
|---|-------------|------|--------|-----------|
| 261203-ahv | Fix Phase 4 security audit findings F1-F4 and F6 | 2026-12-03 | 9a8f43d | [261203-ahv-fix-phase-4-security-audit-findings-f1-f](./quick/261203-ahv-fix-phase-4-security-audit-findings-f1-f/) |

## Deferred Items

Items acknowledged and deferred at milestone close, most recent first:

| Category | Item | Status | Deferred At | Milestone |
|----------|------|--------|-------------|-----------|
| *(none)* | | | | |

## Session Continuity

Last session: 2026-12-05T16:26:25.416Z
Stopped at: Phase 6 complete — all phases complete
Resume file: None

## Operator Next Steps

- Start the next milestone with /gsd-new-milestone
