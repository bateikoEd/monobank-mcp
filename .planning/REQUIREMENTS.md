# Requirements: monobank-mcp

**Defined:** 2026-12-02
**Core Value:** Claude can securely and reliably read a user's Monobank data through well-designed MCP tools, with the personal token never leaving the user's machine.

## v1 Requirements

### Foundation

- [x] **FOUND-01**: Server runs over stdio and completes the MCP handshake with Claude Desktop and Claude Code (SDK v2 first, v1 as fallback after a spike)
- [x] **FOUND-02**: Nothing but JSON-RPC is ever written to stdout; all logs go to stderr
- [x] **FOUND-03**: Server starts without `MONOBANK_TOKEN`, warns on stderr, and token-requiring tools return an actionable configuration error
- [x] **FOUND-04**: Server exposes `instructions` and per-tool descriptions that state the rate limits and prerequisites to the model
- [x] **FOUND-05**: Every tool carries `readOnlyHint` annotations and zod input schemas with described fields

### Tools

- [x] **TOOL-01**: User can fetch current currency rates, filtered by currency pair, without a token
- [x] **TOOL-02**: User can fetch client info with normalized accounts and jars (balances in major units, currency codes, masked sensitive fields)
- [x] **TOOL-03**: User can fetch a statement for an account or jar over a validated date range (Kyiv-time ISO dates, max 31 days + 1 hour)
- [x] **TOOL-04**: Statement results mark pending (`hold`) transactions and include a `truncated`/`hasMore` flag
- [x] **TOOL-05**: User can get total net worth in UAH computed from client info and currency rates without any statement call

### Normalization

- [x] **NORM-01**: Amounts use integer minor-unit math and are returned as decimal strings plus minor units, never floats
- [x] **NORM-02**: Currency codes map from ISO 4217 numeric to alpha codes and names, and MCC codes map to descriptions, with non-throwing fallbacks
- [x] **NORM-03**: Timestamps are converted from Unix seconds to ISO times and day boundaries use Europe/Kyiv
- [x] **NORM-04**: Aggregates are computed per currency only, never mixed across currencies

### Reliability

- [x] **RELI-01**: A local rate limiter fails fast with `retryAfterSeconds` instead of sleeping, for client-info and statement
- [x] **RELI-02**: Responses are cached in memory with a TTL and in-flight de-duplication
- [x] **RELI-03**: A 403 (IP block) triggers a local cooldown and is never retried automatically
- [x] **RELI-04**: Upstream error bodies are parsed text-first and mapped to static error messages by status code
- [x] **RELI-05**: A statement response of exactly 500 items returns a continuation cursor (`nextTo`) with de-duplication by transaction id

### Security

- [x] **SEC-01**: The token is read from the environment only, redacted from all logs and errors, and verified by a canary-token test
- [x] **SEC-02**: IBAN, masked PAN, `sendId`, `clientId`, TIN and `webHookUrl` are omitted from output by default
- [x] **SEC-03**: Free-text fields (description, comment, counterparty name) are sanitized and length-capped, with control and bidi characters stripped

### Testing

- [x] **TEST-01**: Unit tests cover the domain and client layers using injected `fetch` and clock
- [x] **TEST-02**: An end-to-end test spawns the built server over stdio and checks stdout is clean JSON-RPC
- [x] **TEST-03**: Fixtures cover normal, 500-item, foreign-currency, hold, jar, credit-card, hostile-text, 429, 403 and malformed responses
- [x] **TEST-04**: A MCP Inspector CLI smoke test runs in CI without a token

### Packaging

- [x] **PKG-01**: Package is published as `@bateikoed/monobank-mcp` with a `monobank-mcp` bin and runs via `npx`
- [x] **PKG-02**: GitHub Actions runs lint, typecheck, test and build, plus a packed-tarball `npx` check
- [x] **PKG-03**: README documents Claude Desktop and Claude Code setup, the PATH workaround, security notes and troubleshooting
- [x] **PKG-04**: LICENSE, SECURITY.md and CHANGELOG are present
- [x] **PKG-05**: Releases are automated with release-please and npm trusted publishing (OIDC) after a manual first publish
- [x] **PKG-06**: The server is listed in the official MCP Registry via `server.json` and `mcpName`
- [x] **PKG-07**: A minimal multi-stage non-root Dockerfile and `.dockerignore` ship a stdio container image (token only via `-e MONOBANK_TOKEN`, never in image layers), the container is verified by reusing the smoke and pack-check scripts, and the README documents `docker run -i --rm` setup next to `npx`

## v2 Requirements

### Analytics

- **ANLY-01**: `spending_summary` with per-currency, per-category totals that exclude pending items
- **ANLY-02**: `convert_currency` using cached rates
- **ANLY-03**: Statement filters (MCC group, amount, text)

### Extras

- **EXTR-01**: MCP prompts (monthly review, budget check)
- **EXTR-02**: Static MCP resources
- **EXTR-03**: `.mcpb` bundle and `--mock` mode
- **EXTR-04**: Internal-transfer and subscription detection

## Out of Scope

| Feature | Reason |
|---------|--------|
| Payments, transfers, Acquiring/Corporate API | Server stays read-only so it cannot move money |
| Webhook tools and receiver | Needs a public endpoint; setting a webhook overwrites existing config |
| Remote HTTP transport and OAuth | Local stdio keeps the token on the user's machine |
| Persisting data to disk or a database | Avoids storing financial data |
| Auto-retry or auto-wait loops on 429/403 | Risks IP blocks and client timeouts |
| Token as a tool argument | Would expose the token to the model and logs |
| LLM-based categorization | Non-deterministic; use MCC-based grouping instead |
| Multi-token support | Adds scope without a clear v1 need |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| FOUND-01 | Phase 1 | Complete |
| FOUND-02 | Phase 1 | Complete |
| FOUND-03 | Phase 1 | Complete |
| FOUND-04 | Phase 1 | Complete |
| FOUND-05 | Phase 1 | Complete |
| SEC-01 | Phase 1 | Complete |
| TEST-02 | Phase 1 | Complete |
| TOOL-01 | Phase 2 | Complete |
| NORM-02 | Phase 2 | Complete |
| RELI-02 | Phase 2 | Complete |
| RELI-03 | Phase 2 | Complete |
| RELI-04 | Phase 2 | Complete |
| TEST-01 | Phase 2 | Complete |
| TOOL-02 | Phase 3 | Complete |
| TOOL-05 | Phase 3 | Complete |
| NORM-01 | Phase 3 | Complete |
| NORM-04 | Phase 3 | Complete |
| RELI-01 | Phase 3 | Complete |
| SEC-02 | Phase 3 | Complete |
| TOOL-03 | Phase 4 | Complete |
| TOOL-04 | Phase 4 | Complete |
| NORM-03 | Phase 4 | Complete |
| RELI-05 | Phase 4 | Complete |
| SEC-03 | Phase 4 | Complete |
| TEST-03 | Phase 5 | Complete |
| TEST-04 | Phase 5 | Complete |
| PKG-02 | Phase 5 | Complete |
| PKG-01 | Phase 6 | Complete |
| PKG-03 | Phase 6 | Complete |
| PKG-04 | Phase 6 | Complete |
| PKG-05 | Phase 6 | Complete |
| PKG-06 | Phase 6 | Complete |
| PKG-07 | Phase 6 | Complete |

**Coverage:**
- v1 requirements: 33 total
- Mapped to phases: 33
- Unmapped: 0 ✓

---
*Requirements defined: 2026-12-02*
*Last updated: 2026-12-03: added PKG-07 (Docker) to Phase 6 at the user's request*
