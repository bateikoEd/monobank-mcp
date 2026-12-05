# Roadmap: monobank-mcp

## Overview

monobank-mcp goes from an empty repo to a published, read-only MCP server that lets Claude securely read a user's Monobank data. The journey is a series of vertical slices. First comes a walking skeleton that completes the real MCP handshake with Claude Desktop and Claude Code, and settles the SDK v2-vs-v1 question and the stdout/token discipline. Then each user-facing capability lands end to end, riskiest-to-simplest data last: public currency rates, then client info (accounts, jars) with net worth, then date-ranged statements with truncation and cursor handling. A hardening phase then locks in the failure-mode fixtures, the Inspector smoke test and CI. The final phase ships it as an open-source npm package with docs, automated releases and an MCP Registry listing.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [x] **Phase 1: Walking Skeleton and Handshake** - A stdio MCP server that handshakes with real Claude clients, keeps stdout clean and never leaks the token (completed 2026-12-02)
- [x] **Phase 2: Currency Rates End to End** - Claude can read current Monobank rates with no token, through the HTTP, cache and error layers every later tool reuses (completed 2026-12-02)
- [x] **Phase 3: Client Info and Net Worth** - Claude can read normalized accounts and jars and report total net worth in UAH, under a fail-fast rate limiter (completed 2026-12-02)
- [x] **Phase 4: Statements** - Claude can read a validated date range of transactions, with pending flags, truncation, a continuation cursor and sanitized text (completed 2026-12-03)
- [x] **Phase 5: Hardening and CI Gate** - The full tool surface is proven against failure fixtures and the Inspector smoke test, and CI gates every push (completed 2026-12-03)
- [x] **Phase 6: Open-Source Release** - The package is published to npm, documented, auto-released and listed in the MCP Registry (completed 2026-12-05)

## Phase Details

### Phase 1: Walking Skeleton and Handshake
**Goal**: A user can add the server to Claude Desktop or Claude Code and see it connect, with stdio discipline and token safety proven before any real tool exists
**Mode:** mvp
**Depends on**: Nothing (first phase)
**Requirements**: FOUND-01, FOUND-02, FOUND-03, FOUND-04, FOUND-05, SEC-01, TEST-02
**Success Criteria** (what must be TRUE):
  1. User can register the server in Claude Desktop and in Claude Code, and both complete the MCP handshake and list the stub tool (the SDK v2-or-v1 decision from the spike is recorded)
  2. User can start the server and everything on stdout is valid JSON-RPC while all diagnostics go to stderr, proven by an automated test that spawns the built server
  3. User can start the server without `MONOBANK_TOKEN` and it still connects, prints a warning to stderr, and a token-requiring tool returns an actionable configuration error that says how to set the token
  4. User can run the server with a canary token and the canary never appears in stdout, stderr, logs or any error or tool output
  5. User can inspect the server's `instructions` and tool listing and see rate-limit and prerequisite guidance, `readOnlyHint` annotations and zod input schemas with described fields
**Plans**: 5/5 plans complete

Plans:
**Wave 1**
- [x] 01-01-PLAN.md — Scaffold (gitignore, ESM package, two tsconfigs, ESLint/Prettier/vitest) behind a blocking-human package-legitimacy gate

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 01-02-PLAN.md — Tracer in two halves (SDK-free foundation, then server path): dist/index.js handshakes and lists get_client_info; e2e in both protocol eras

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 01-03-PLAN.md — Real-client spike: Inspector and Claude Code automated, human Claude Code session and Claude Desktop checks; SPIKE.md result lines and verdict, Key Decisions, SDK 1.x fallback on failure

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 01-04-PLAN.md — Token-safety hardening (TDD): X-Token redaction, token normalization and Config masking, fatal handlers, stdin-end shutdown

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 01-05-PLAN.md — Proof suite: raw stdout JSON-RPC with negative control, stdin close, no-token path, canary across all channels; human Claude Desktop re-check on the final build

### Phase 2: Currency Rates End to End
**Goal**: A user can ask Claude for current Monobank currency rates, without a token, and get readable and cached results with safe error handling
**Mode:** mvp
**Depends on**: Phase 1
**Requirements**: TOOL-01, NORM-02, RELI-02, RELI-03, RELI-04, TEST-01
**Success Criteria** (what must be TRUE):
  1. User can ask for current rates with no token set and see each pair with alpha codes, currency names and buy, sell or cross values
  2. User can filter rates by currency pair and get only that pair, and an unknown ISO 4217 code shows a fallback label instead of an error
  3. User can ask for rates repeatedly within the cache window and no new upstream request is made, and concurrent asks share one in-flight request
  4. User sees a clear static, actionable message for 429, 5xx, non-JSON and malformed upstream responses, with no raw upstream body or stack trace shown
  5. User who hits a 403 IP block gets a local cooldown with no automatic retry, and later calls fail fast with how long to wait
  6. Developer can run unit tests for the HTTP, cache and currency layers using an injected `fetch` and clock, with no network access
**Plans**: 5/5 plans complete

Plans:
**Wave 1**
- [x] 02-01-PLAN.md — ISO 4217 and MCC lookup tables: committed generators from SIX and python-iso18245, non-throwing describeCurrency and describeMcc, licence note for review

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 02-02-PLAN.md — Tracer: get_currency_rates default pairs end to end with no token (endpoints, schema, text-first HTTP, client built in index.ts, formatter, e2e on a fake upstream); API coverage decided

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 02-03-PLAN.md — Pair filtering: USD/UAH, bare EUR, numeric, ALL, not-found guidance with available pairs, UNKNOWN(n) labels
- [x] 02-04-PLAN.md — Upstream failure signals: 429 with bounded Retry-After, 403 IP block, body cap, status and hostile-body matrix, no-network test guard

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 02-05-PLAN.md — TTL cache with in-flight de-dup, local 403 and 429 cooldowns, labelled stale fallback (1 h cap), sourced rates wording in instructions

### Phase 3: Client Info and Net Worth
**Goal**: A user can ask Claude about their accounts and jars and their total net worth in UAH, with exact money values and a limiter that protects the 1-per-60-seconds quota
**Mode:** mvp
**Depends on**: Phase 2
**Requirements**: TOOL-02, TOOL-05, NORM-01, NORM-04, RELI-01, SEC-02
**Success Criteria** (what must be TRUE):
  1. User can fetch client info and see accounts and jars with balances as decimal strings plus minor units, currency codes, and no floating-point rounding artifacts
  2. User never sees IBAN, masked PAN, `sendId`, `clientId`, TIN or `webHookUrl` in the output by default
  3. User who calls client info again within 60 seconds gets the cached result, and a call that cannot be served from cache fails fast with `retryAfterSeconds` instead of waiting
  4. User can ask for total net worth in UAH and see per-currency subtotals plus the converted total, with credit limits not counted as own funds and no statement request made
  5. User sees balances grouped per currency and never summed across different currencies without an explicit conversion
**Plans**: 5/5 plans complete

Plans:
**Wave 1**
- [x] 03-01-PLAN.md — Tracer: get_client_info real end to end (X-Token only on /personal/client-info, PII dropped at the schema, 60 s cache, exact per-currency text), F-9 e2e token guard, base-URL warning
- [x] 03-02-PLAN.md — Base-URL allow-list and token sanity (startup exit 1), the fail-fast local limiter primitive, currency generator validation (Phase 2 F2)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 03-03-PLAN.md — Client-info output matrix: hostile text, exact minor units, schema boundary and PII sentinels, every formatter rule
- [x] 03-04-PLAN.md — get_net_worth end to end: exact UAH conversion (buy, labelled cross, not converted), rates-unavailable subtotals, rate bounds and exact formatRate (Phase 2 F1)
- [x] 03-05-PLAN.md — Limiter wired into client info, rejected-token vs IP-block 403, 429 cooldown, labelled 15-minute stale fallback, failure-path canary e2e, optional live-verification checklist

### Phase 4: Statements
**Goal**: A user can ask Claude for transactions on an account or jar over a date range and get trustworthy, complete-or-clearly-truncated results that are safe to read
**Mode:** mvp
**Depends on**: Phase 3
**Requirements**: TOOL-03, TOOL-04, NORM-03, RELI-05, SEC-03
**Success Criteria** (what must be TRUE):
  1. User can request a statement for an account or jar with Kyiv-time ISO dates, and a range over 31 days + 1 hour is rejected with a clear message before any rate-limit slot is spent
  2. User sees each transaction with a decimal amount, an ISO time, a currency code and an MCC description, and pending `hold` transactions are marked as pending
  3. User who receives exactly 500 items sees `truncated`/`hasMore` set and a `nextTo` cursor, and following it returns older transactions with no duplicate ids
  4. User who repeats the same statement request within the cache window gets the cached answer, and a different request inside the 60-second window fails fast with `retryAfterSeconds`
  5. User sees counterparty names, descriptions and comments with control and bidi characters stripped and length capped, so hostile text cannot smuggle instructions to the model
**Plans**: 8/8 plans complete

Plans:
**Wave 1**
- [x] 04-01-PLAN.md — Europe/Kyiv time module (tracer through the real module): DST gap and overlap rules, day boundaries, ISO UTC and Kyiv output, lazy formatter, host-TZ source guard
- [x] 04-02-PLAN.md — Upstream contract: ENDPOINTS.statement and statementPath, PII-free item schema, shared page/result/source types, bounded TtlCache, D-23 fixtures and page factory
- [x] 04-03-PLAN.md — Statement limits as data (honest sources, header fix), actionable input-error and HTTP 400 texts, local-limit text names statements, invisible-filler sanitizer

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 04-04-PLAN.md — Pure range planner: 31 days + 1 hour boundary, future/floor/order checks, clamping, Unix-seconds input and ISO-Z cursor round trip
- [x] 04-05-PLAN.md — Statement renderer: account currency (F1), pending rows, single-group footer, nextOffset vs nextTo (F2), 30,000-character budget (F7), hostile text one line per record
- [x] 04-06-PLAN.md — Client loader: now-sentinel cache key, fail-fast statement limiter and serialization, cooldown on both buckets, 500-item cursor and boundary de-duplication, 400 remap, stale rules, currency and account-id memos

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 04-07-PLAN.md — get_statement tool wired end to end: ordered checks with nothing spent on invalid input, ToolDeps.statements and now, description and instructions (D-21)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 04-08-PLAN.md — Stdio e2e on the loopback fake (cache, limiter, cursor flow across processes, canary and hostile text on every path) and the optional 04-LIVE-VERIFICATION.md checklist

### Phase 5: Hardening and CI Gate
**Goal**: A maintainer can trust the whole tool surface, because every failure mode is covered by fixtures and every push gets a pass or fail verdict from CI
**Mode:** mvp
**Depends on**: Phase 4
**Requirements**: TEST-03, TEST-04, PKG-02
**Success Criteria** (what must be TRUE):
  1. Maintainer can run the fixture suite, which covers normal, 500-item, foreign-currency, hold, jar, credit-card, hostile-text, 429, 403 and malformed responses, and see all tools behave correctly, with the canary token absent from every output
  2. Maintainer can see the MCP Inspector CLI smoke test pass in CI with no token, listing every tool and returning an actionable configuration error for token-requiring ones
  3. Maintainer sees GitHub Actions run lint, typecheck, test and build on every push and pull request, and a failing check blocks the green status
  4. Maintainer sees CI pack the tarball, install it in a clean directory and start the `monobank-mcp` bin via `npx`, completing the handshake
**Plans**: 5/5 plans complete

Plans:
**Wave 1**
- [x] 05-01-PLAN.md — Matrix tracer: manifest types, generic dist-over-stdio driver with uniform canary checks and rates column; D-17 gap audit and live tool list vs expected-tools.json; statement column with fixture-derived fragments and the completeness gate

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 05-02-PLAN.md — Client-info and net-worth columns (every upstream failure on both sources) and the strict gate: 4 tools, 31 covered, 9 N/A
- [x] 05-03-PLAN.md — scripts/smoke.mjs: Inspector CLI smoke (`^2` per D-05) with no token behind a blocking-human legitimacy gate, handshake, exact tool list, config error for every token tool
- [x] 05-04-PLAN.md — scripts/pack-check.mjs: npm pack, clean install, `npx --no monobank-mcp` handshake, tarball content policy, group-kill timeouts and cleanup

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 05-05-PLAN.md — package.json smoke and pack-check scripts, ci.yml (Node 22/24 matrix, publint, aggregate `ci` job, least privilege), ICU-robust currency test, workflow guard test, blocking end-of-phase checkpoint for the first run and branch protection

### Phase 6: Open-Source Release
**Goal**: Anyone can install monobank-mcp from npm with one config snippet, and the maintainer can ship new versions without manual publishing
**Mode:** mvp
**Depends on**: Phase 5
**Requirements**: PKG-01, PKG-03, PKG-04, PKG-05, PKG-06, PKG-07
**Success Criteria** (what must be TRUE):
  1. User can run `npx @bateikoed/monobank-mcp` from the public npm registry and a Claude client completes the handshake with the `monobank-mcp` bin
  2. User can follow the README to set up Claude Desktop and Claude Code, including the PATH workaround, the security notes and a troubleshooting section, with no other documentation
  3. User can find LICENSE, SECURITY.md and CHANGELOG in the repository and in the published package
  4. Maintainer can merge conventional commits and get a release-please release PR, and merging it publishes to npm through OIDC trusted publishing with no long-lived npm token
  5. User can find the server in the official MCP Registry through its `server.json` and `mcpName`
  6. User can run the server from the container image `ghcr.io/bateikoed/monobank-mcp` with `docker run -i --rm`; it runs the stdio server as a non-root user, and the token reaches it only at run time through `-e MONOBANK_TOKEN`, never in an image layer
**Plans**: 9/9 plans complete

Plans:
**Wave 1**
- [x] 06-01-PLAN.md — Carryover before any publish job: output collected on close (WR-01), non-empty expected list (WR-03), signal cleanup (WR-02), date-stable smoke window (IN-02), workflow scanner and per-key expression guard (WR-04), SERVER_VERSION release-please marker

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 06-02-PLAN.md — Blocking checkpoint for npm scope ownership and the LICENSE holder; MIT LICENSE, mcpName and files shipped through a shared tarball policy; SECURITY.md (private vulnerability reporting) and the release-please-owned CHANGELOG seeded at 0.1.0

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 06-03-PLAN.md — Publishable 0.1.0 metadata (private removed, repository, publishConfig, prepublishOnly, lockfile, serverInfo) and server.json with npm and OCI packages plus the image-tag sync script
- [x] 06-04-PLAN.md — Docker: multi-stage non-root Dockerfile installing the npm tarball, allowlist .dockerignore, smoke override over docker run -i --rm, container-check with a build-argument token canary, CI container job
- [x] 06-05-PLAN.md — README.md (npx and Docker for Claude Desktop, Claude Code, PATH workaround, security, troubleshooting) and README.uk.md, with snippet-safety and parity tests

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 06-06-PLAN.md — Release-PR CI decision; release-please config and manifest with a bump simulation; SHA-pinned release.yml with read-only verify, OIDC-only publish-npm and multi-arch GHCR publish-image, locked by a guard test

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 06-07-PLAN.md — Runbook 1: history decision plus dispositions for the D-14 review and uncommitted paths, clean-tree pre-flight gate and gitleaks scan, user-run token search, v0.1.0 baseline release on the gated tree and merge-commit merge to master (still private)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 06-08-PLAN.md — Runbook 2: repository public with private vulnerability reporting, manual 0.1.0 npm publish proven by a registry smoke and a Claude Code handshake, first automated release 0.1.1 (release PR file set checked before merge) through the trusted publisher with provenance and the first GHCR image

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 06-09-PLAN.md — Runbook 3: OIDC outcome decision, GHCR public and published-image checks, server.json sync and MCP Registry listing, branch protection requiring ci (closes the Phase 5 override)

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Walking Skeleton and Handshake | 5/5 | Complete    | 2026-12-02 |
| 2. Currency Rates End to End | 5/5 | Complete    | 2026-12-02 |
| 3. Client Info and Net Worth | 5/5 | Complete    | 2026-12-02 |
| 4. Statements | 8/8 | Complete    | 2026-12-03 |
| 5. Hardening and CI Gate | 5/5 | Complete    | 2026-12-03 |
| 6. Open-Source Release | 9/9 | Complete    | 2026-12-05 |
