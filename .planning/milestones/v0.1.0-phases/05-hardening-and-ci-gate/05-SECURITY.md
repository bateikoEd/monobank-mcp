---
phase: "05"
slug: hardening-and-ci-gate
status: verified
threats_open: 0
asvs_level: 1
created: "2026-12-05"
---

# Phase 5 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.
> Audited retroactively on 2026-12-05 against the code as shipped on master (after Phase 6 changed `ci.yml`, `smoke.mjs` and `pack-check.mjs`). The register was written at plan time (`<threat_model>` blocks in 05-01 to 05-05).

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Test harness to spawned server | The env passed to the child decides whether a token exists and where it may go | Environment, canary token |
| Server to fake upstream | Loopback only; bodies may echo the canary or carry hostile text on purpose | HTTP bodies |
| Server to stdout, stderr and tool result | JSON-RPC channel, log channel and model-visible text of a real process | Tool output, logs |
| Developer or CI environment to smoke script | The parent environment may hold a real MONOBANK_TOKEN | Environment |
| Smoke script to Inspector (npx-fetched code) | Third-party code fetched from npm and executed | Code, environment |
| Repository to packed tarball | What the `files` allowlist lets out of the repo | Published files |
| Script to npm registry / installed bin | `npm install` and `npx` resolve and run code | Code |
| Pull request author to CI runner | Code and event data from any contributor, including forks | Code, event data |
| CI runner to GitHub token | The automatic `GITHUB_TOKEN` scope | Credential |
| Workflow verdict to merge decision | Whether a red check blocks a merge | Control |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation (evidence) | Status |
|-----------|----------|-----------|----------|-------------|------------------------|--------|
| T-05-01 | Information disclosure | rates and statement over stdio | high | mitigate | `test/e2e/matrix.test.ts:102-111` asserts canary, MARKER and leak patterns absent from stdout, stderr and result text on every run | closed |
| T-05-02 | Information disclosure | matrix and tool-list spawn paths | high | mitigate | `test/helpers/spawn.ts` `assertSafeChildEnv`; `spawn-guard.test.ts` scans e2e files for raw spawns | closed |
| T-05-03 | Information disclosure | fixtures and built bodies | medium | mitigate | No fixture added since Phase 5 (`git diff --diff-filter=A`); PII-shaped values carry the `SENTINEL-` prefix that `LEAK_PATTERN` blocks | closed |
| T-05-04 | Tampering | hostile upstream text reaching the model | high | mitigate | Per-line control/format/private-use/separator character check in the driver; hostile rates cell asserts the instruction is absent | closed |
| T-05-05 | Repudiation | silent matrix gap | medium | mitigate | `Record<Scenario, Cell>` typing and pinned counts in `manifest.test.ts` | closed |
| T-05-06 | Information disclosure | client-info and net worth over stdio | high | mitigate | Same driver checks; canary-echo 403 cells | closed |
| T-05-07 | Tampering | hostile client-info text via net worth | high | mitigate | Labels stay JSON-quoted (`get-net-worth.cells.ts`); per-line character check | closed |
| T-05-08 | Repudiation | cell downgraded to N/A | medium | mitigate | `Record<Tool, ToolColumn>`, pinned 31 covered / 9 N/A, per-tool `EXPECTED_NA` | closed |
| T-05-09 | Information disclosure | matrix spawn path | high | mitigate | Spawn path unchanged; spawn-guard tests pass | closed |
| T-05-10 | Information disclosure | Inspector child environment | high | mitigate | `smoke.mjs` child env is `PATH` and `HOME` only; no `-e` flag anywhere | closed |
| T-05-11 | Information disclosure | parent environment holding a token | high | mitigate | `smoke.mjs` exits 2 before any spawn when `MONOBANK_TOKEN` or `MONOBANK_API_BASE_URL` is set, naming the variable only (re-run with a made-up value: exit 2, value not echoed) | closed |
| T-05-12 | Information disclosure | smoke network calls | medium | mitigate | `get_currency_rates` never called; token tools fail before any upstream request | closed |
| T-05-13 | Denial of service | hung Inspector or server | medium | mitigate | Detached spawn with group SIGKILL, `--connect-timeout`, signal cleanup, CI job timeout | closed |
| T-05-14 | Spoofing | check passes on the wrong error | medium | mitigate | JSON parsed; must name `MONOBANK_TOKEN` and `claude mcp add`; input-validation errors rejected | closed |
| T-05-15 | Tampering / EoP | `npx` name resolution | high | mitigate | `npx --no monobank-mcp` in the install dir; `serverInfo.name` and tool list asserted | closed |
| T-05-16 | Information disclosure | packed tarball | high | mitigate | `scripts/package-policy.mjs` REQUIRED/ALLOW/DENY, `sourcesContent` and repo-path checks; each DENY rule confirmed to bite | closed |
| T-05-17 | Information disclosure | child environments in pack-check | high | mitigate | `childEnv` is `PATH`, `HOME`, `npm_config_cache` only | closed |
| T-05-18 | Denial of service | hung npm, npx or server | medium | mitigate | Detached children with group kill on timeout; signal cleanup | closed |
| T-05-19 | Tampering | stale `dist/` packed | medium | mitigate | Exit 2 "run npm run build first"; CI builds first; no `prepack`. Phase 6: `--tarball` mode skips the dist check on purpose and checks the named artifact | closed |
| T-05-20 | Information disclosure | temporary files | low | mitigate | `mkdtempSync` under the OS temp dir, removed in `finally` and on signals | closed |
| T-05-21 | Elevation of privilege | workflow `GITHUB_TOKEN` | high | mitigate | `permissions: contents: read`, no `write`; asserted by `ci-workflow.test.ts`; repo default workflow permissions `read` | closed |
| T-05-22 | Tampering | script injection via `${{ }}` in `run:` | high | mitigate | No expression in any `run:`; allowlist enforced by test; a mutated `github.event.pull_request.title` in `run:` is flagged | closed |
| T-05-23 | EoP / Information disclosure | fork pull requests | high | mitigate | Triggers are exactly `push` and `pull_request`; `pull_request_target` and `workflow_run` forbidden by test | closed |
| T-05-24 | Information disclosure | git credentials on the runner | medium | mitigate | `persist-credentials: false` on both checkouts (see observation 1) | closed |
| T-05-25 | Information disclosure | token or `.npmrc` in CI | high | mitigate | No token variable, no `registry-url`, no `secrets.`, no `.npmrc`; test forbids the literals | closed |
| T-05-26 | Tampering | mutable action tags | medium | accept | **Closed by Phase 6**: every `uses:` in `ci.yml` and `release.yml` is a 40-hex SHA; test requires the same SHA in both; Dependabot covers github-actions; npx tools are exact pins | closed |
| T-05-27 | Repudiation | a red check that does not block a merge | high | mitigate | Aggregate `ci` job fails unless every leg succeeds (red-control run 47117712757). **Closed by Phase 6**: branch protection requires `ci` on `master`, no force push or deletion. Residual: `enforce_admins` is false by design (see Accepted Risks) | closed |
| T-05-28 | Denial of service | hung job | low | mitigate | `timeout-minutes` on every job, `cancel-in-progress`, script-level group kills | closed |
| T-05-29 | Repudiation | ICU-dependent red leg (XAD on Node 24) | medium | mitigate | `currency.test.ts` compares against ICU's own answer; fallback proven with `XQZ` | closed |
| T-05-SC (05-01, 05-02) | Tampering | npm installs | high | mitigate | No dependency or lockfile change; CI uses `npm ci` | closed |
| T-05-SC (05-03) | Tampering | `npx` of the Inspector | high | mitigate | Blocking-human legitimacy gate approved; Phase 6 tightened `^2` to exact `2.17.0`, never added to `package.json` | closed |
| T-05-SC (05-04) | Tampering | `npm install` of the tarball's dependencies | high | mitigate | Only the two runtime dependencies, in a mkdtemp dir with a private cache | closed |
| T-05-SC (05-05) | Tampering | `npx` of publint and the Inspector in CI | high | mitigate | Exact pins (`publint@0.3.25`, Inspector `2.17.0`), test asserts they match `release.yml` | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above `workflow.security_block_on` (high) count toward `threats_open`.*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-05-01 | T-05-27 | Branch protection has `enforce_admins: false` so the maintainer can admin-merge release-please PRs, whose `ci` never runs (opened with `GITHUB_TOKEN`). The `verify` job still gates every publish. Protection also has `strict: false`, no required reviews and no app-bound check; single-maintainer repository. | repository owner (06-06 "admin-merge" option) | 2026-12-03 |

---

## Observations (non-blocking, from the audit)

1. The T-05-24 guard in `ci-workflow.test.ts` checks `persist-credentials: false` as a whole-file `toContain`; only the container job has a per-job check. Removing it from the `test` job's checkout would still pass the test. The mitigation is present in `ci.yml`. A per-job assertion is a cheap hardening.
2. The `smoke.mjs` refusal paths and the `package-policy.mjs` per-rule negative controls have no standing unit tests; they were one-off verify steps. `pack-check.test.ts` covers only `.env` and a missing required path.
3. Repository fork-PR approval policy is `first_time_contributors`; `can_approve_pull_request_reviews` is true at repo level, moot for `ci.yml`, which holds a read-only token.
4. Phase 6 additions to `ci.yml` (container job, sync check) are outside this register; their threats belong to Phase 6 (see `06-REVIEW.md`).

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-05 | 34 | 34 | 0 | gsd-security-auditor (retroactive, ASVS 1, block_on high) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-05
