# Retrospective

## Milestone: v0.1.0 — Initial Release

**Shipped:** 2026-12-05
**Phases:** 6 | **Plans:** 37

### What Was Built
A read-only MCP server (four tools: client info, currency rates, net worth, statements) published as `@bateikoed/monobank-mcp` on npm with provenance, as a multi-arch GHCR image, and in the MCP Registry, with CI gating master.

### What Worked
- Vertical slices with the real MCP handshake proven first (Phase 1 spike).
- A canary token asserted on every path kept token safety measurable.
- Hardening the release workflow after code review (tarball-first verify, digest-pinned image check) made 0.1.5 release end to end without manual steps.

### What Was Inefficient
- Two release attempts (0.1.1, 0.1.2) were burned by workflow bugs, because release-please tags before `verify` runs.
- `server.json` OCI tag and the registry entry are synced by hand after each release.
- Release PRs from `GITHUB_TOKEN` do not run `ci`, so each needs an admin merge.
- Real-token spikes (L1-L7, S1-S8) were deferred and are still open.

### Patterns Established
- Exact-pin tooling in release paths (publint, Inspector); single-quoted `-e 'MONOBANK_TOKEN=${MONOBANK_TOKEN}'` form in docs and errors so the token never appears in argv.

### Key Lessons
- Test the release workflow with a dry run of every job before the first real tag.
- Run `npx` checks from a neutral directory, not from the package's own repo.

### Cost Observations
- Not tracked for this milestone.

## Cross-Milestone Trends

| Milestone | Phases | Plans | Burned versions |
|-----------|--------|-------|-----------------|
| v0.1.0 | 6 | 37 | 2 (0.1.1, 0.1.2) |
