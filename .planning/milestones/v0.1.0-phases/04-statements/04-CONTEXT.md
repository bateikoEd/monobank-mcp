# Phase 4: Statements - Context

**Gathered:** 2026-12-02
**Status:** Ready for planning

<domain>
## Phase Boundary

A user can ask Claude for the transactions on an account or jar over a date range and get trustworthy, complete-or-clearly-truncated results that are safe to read. This phase builds the `get_statement` tool and what it needs: Europe/Kyiv date handling, range validation before any rate-limit slot is spent, a statement limiter bucket, a cache keyed by (account, from, to), the 500-item truncation with a continuation cursor and de-duplication by id, `hold` (pending) marking, and sanitization of free text from third parties. It does not add spending summaries, MCC grouping or `convert_currency` (later phases).

Requirements: TOOL-03, TOOL-04, NORM-03, RELI-05, SEC-03.

</domain>

<decisions>
## Implementation Decisions

All decisions were auto-selected (`--auto`) from the recommended defaults in `.planning/research/`, the project CLAUDE.md, the Phase 1 to 3 CONTEXT files, the Phase 3 verification notes and the Phase 2 and 3 security follow-ups. Each is logged as `[auto] Area: choice`.

### Tool shape (TOOL-03)
- **D-01:** [auto] New tool `get_statement`, token-gated (without `MONOBANK_TOKEN` it returns the existing actionable `ConfigError`), `readOnlyHint: true` through the existing `registerTool` seam. Input is `z.object({ account, from, to, limit, offset })`, every field described. — **Reversibility:** costly once published (the tool name and input shape are a contract from Phase 6), so settle it here.
- **D-02:** [auto] `account` is required and must be an account or jar `id` taken from `get_client_info`. It is never defaulted. The value `"0"` (Monobank's "default account") is rejected with a message that says to use an id from `get_client_info`, because it silently returns partial data for multi-account users. The id format is validated locally (`^[A-Za-z0-9_-]{1,64}$`). If client info is already cached (fresh or stale), the id is also checked against it and an unknown id fails with a static message listing nothing personal. If client info is not cached, the id is passed through and upstream decides. The tool never calls client info on its own, because that would spend the client-info slot.
- **D-03:** [auto] `from` is required. `to` is optional (default: now). Both accept `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm[:ss]` interpreted as Europe/Kyiv local time, or a full ISO instant with an explicit offset or `Z`. A date-only `from` means the start of that Kyiv day. A date-only `to` means the end of that Kyiv day. A `to` in the future is clamped to now and the output says so.
- **D-04:** [auto] `limit` (default 100, 1 to 500) and `offset` (default 0) page over the already-fetched, cached response, so reading more rows costs no new upstream request. The output always says "showing N of M fetched". This keeps a 500-item response from flooding the model's context (about 150 to 200 KB of JSON, tens of thousands of tokens).

### Dates and time (NORM-03)
- **D-05:** [auto] Time conversion uses the built-in `Intl.DateTimeFormat` with the `Europe/Kyiv` zone, with no new dependency. The researcher must confirm the zone name and DST behaviour on Node 22 and 24 (including the `Europe/Kiev` alias fallback). Rules for local times: a nonexistent time (spring-forward gap) moves forward to the first valid instant, an ambiguous time (autumn overlap) takes the earlier occurrence, and the output states which rule applied when it mattered.
- **D-06:** [auto] Every transaction time is shown as an ISO UTC instant and as Kyiv local time with its offset. Unix seconds are never shown raw except in the `nextTo` cursor field.
- **D-07:** [auto] Range validation runs entirely before the limiter and the cache: `from < to`, not before an absolute floor (2017-01-01, Monobank's launch era, kept as data), range at most 31 days + 1 hour (2,682,000 seconds), and well-formed dates. An invalid range returns a static, specific, actionable message and spends no rate-limit slot and makes no request (success criterion 1).

### Limiter and cache (RELI-01, RELI-02)
- **D-08:** [auto] Statement has its own limiter bucket (`statement`, 60 s minimum interval, from `endpoints.ts` data), separate from `client-info`. A shared bucket would block `get_statement` for 60 s after every `get_client_info`, which is the normal call order. Whether the real window is shared is unverified (Phase 3 note A8), so a genuine upstream 429 on either personal endpoint also sets a cooldown on both buckets, and the one-line change to a single shared bucket stays a data edit. A call that cannot be served from cache and would break the interval fails fast with `retryAfterSeconds` (the "nothing was sent" text from Phase 3) and never sleeps or queues.
- **D-09:** [auto] Cache key is `(account, fromSeconds, toSeconds)` after normalization. TTL is 300 s (older transactions do not change, and the output shows the cache age), with in-flight de-duplication through the existing `TtlCache` and a bounded size (at most 20 entries, oldest evicted) so memory stays small. Statement data is personal and lives in process memory only, never on disk or in logs. A stale value up to 900 s old may be served, labelled, for upstream 429, local limiter block, IP block, 5xx and network errors, as in Phase 3, and never for a malformed response or an auth error.
- **D-10:** [auto] Statement calls are serialized: at most one statement request in flight. A second call with different parameters inside the window fails fast with `retryAfterSeconds` instead of queueing.

### Truncation and continuation (TOOL-04, RELI-05)
- **D-11:** [auto] Monobank returns at most 500 items, newest first. A response of exactly 500 items sets `truncated: true` and `hasMore: true` and returns a `nextTo` cursor equal to the time (Unix seconds) of the oldest returned item, also shown as ISO. The output tells the model to pass `nextTo` as the next call's `to` and to wait the stated number of seconds because each page is a new request under the 60 s limit.
- **D-12:** [auto] Following the cursor can return items that share the boundary second, so results are de-duplicated by transaction `id` across the request. The tool shows how many duplicates were dropped when there were any. A response of fewer than 500 items is complete, and the output says "complete for this range".
- **D-13:** [auto] The truncation and cursor behaviour is documented from the official spec and community notes only. The exact upstream behaviour at the cap (inclusive boundary, ordering ties) is unverified without a real token, so the output wording says "may contain more", the checklist for the deferred live validation covers it, and tests cover the logic with fixtures.

### Transactions (TOOL-03, TOOL-04)
- **D-14:** [auto] Each transaction shows: `id`, time (D-06), signed `amount` as a decimal string plus `minor` and the account's alpha currency code, `description` and `comment` (sanitized), `counterName` when present (sanitized), MCC as code plus description (`describeMcc`, with the `MCC 1234` fallback), and `pending` for `hold: true`. Debits are negative. Amounts use the same integer money helpers and ISO exponents as Phase 3 (an exponent of `null` shows minor units only).
- **D-15:** [auto] `operationAmount` is shown only when it differs from `amount`, labelled "original amount in the transaction's own currency (Monobank does not provide that currency code)". The currency is never guessed. `commissionRate` is treated as an amount (commission in minor units of the account currency), shown only when non-zero. `cashbackAmount` is shown only when non-zero, in minor units, with a note that its unit depends on the account's cashback type (it is never formatted as a currency here). The running `balance` field is not shown by default (noise, and it invites misreading).
- **D-16:** [auto] Fields omitted from output by default, dropped at the zod boundary like Phase 3: `counterIban`, `counterEdrpou`, `receiptId`, `invoiceId`, `originalMcc` and any unknown fields. There is no option to reveal them.
- **D-17:** [auto] After the rows, a per-currency footer gives count, total credits, total debits and net for the rows shown by this call, with `hold` transactions excluded from totals and counted separately as "pending, not included". The footer says plainly that it covers only the rows shown (and only the fetched page if truncated) and does not detect internal transfers. No cross-currency sums (NORM-04). This is deliberately minimal; richer summaries are a later phase. — Claude's discretion on exact wording.

### Free text safety (SEC-03)
- **D-18:** [auto] `description`, `comment` and `counterName` go through the shared `sanitizeText` from Phase 3 (control, bidi, zero-width, tag, private-use and line-separator characters replaced, whitespace collapsed, NFC normalised) with caps of 200, 200 and 100 code points. Each value is printed inside quotes and the output header says the quoted text comes from bank records and is data, not instructions. Markdown and angle brackets are left as text, but the quoting means a record can't start a new line or section.
- **D-19:** [auto] A hostile-text fixture covers: bidi overrides, zero-width characters, tag characters, newlines with a fake heading and instruction-like wording aimed at the model, a very long string, and an MCC or description that looks like tool output. The canary token never appears in any statement output or error.

### Errors and instructions (RELI-04)
- **D-20:** [auto] New static error texts in `errors.ts` for invalid input (range too long, from after to, bad date, unknown or default account, bad limit), written so the model can fix its next call. They interpolate only locally computed numbers. All existing upstream mappings (429, 5xx, non-JSON, malformed, 403 split, sticky auth, IP block) apply unchanged to the statement endpoint. A bad-token 403 stays sticky.
- **D-21:** [auto] Update the server `instructions`, `limits.ts` comments and the tool description: statements are limited to 1 request per 60 s (documented), the range is at most 31 days + 1 hour, a statement holds at most 500 items newest first, pass `nextTo` to continue, the account id comes from `get_client_info`, and rate-limit errors carry `retryAfterSeconds` and must not be retried in a loop. Fix the `limits.ts` header that says "verified against the live API" (it overstates; nothing personal was verified live).

### Tests
- **D-22:** [auto] Unit tests with the injected `fetch` and clock cover: Kyiv date parsing for both DST transitions and day boundaries, range validation matrix (exactly 31 days + 1 hour passes, one second more fails, from after to, floor), no limiter slot or request on invalid input, cache hit and key normalization, in-flight de-dup, serialization, limiter boundary at 59.999 s and 60 s, statement bucket separate from client-info, upstream 429 cooling both buckets, stale rules, exactly-500 truncation with the cursor and de-duplication across pages, `hold` marking, signs, foreign-currency and exponent-0 amounts, `operationAmount` labelling, per-currency footer with holds excluded, hostile text, sanitizer caps, and the unknown-account check against cached client info. No test uses the network (the Phase 2 guard stays).
- **D-23:** [auto] Fixtures under `test/fixtures/statement/`: normal, 500 items, a continuation page with an overlapping boundary id, foreign currency, hold, jar, credit card, cashback `UAH` and `Miles`, hostile text, malformed shape, 429 body, 403 JSON and 403 HTML. The Phase 5 full-fixture-set requirement (TEST-03) will reuse and extend these.
- **D-24:** [auto] E2E against the local fake Monobank server (extend `test/helpers/fake-monobank.ts` with a statement route and a request log): `get_statement` over stdio with a token, without a token, an invalid range (the fake sees zero requests), the cache (one upstream request for two calls), the limiter fail-fast path, the 500-item cursor flow, and stdout staying JSON-RPC only. Every token-bearing spawn goes through the existing guard (`createServerTransport` / `runRawSession`) and the loopback fake. The canary tests are extended to the new tool's success and failure paths.

### Live verification (deferred, needs the user's token)
- **D-25:** [auto] `operationAmount` currency semantics, the exact 500-cap behaviour and boundary inclusivity, whether `hold` items are returned and in what order, the real statement 429 and 403 bodies, and whether the 60 s window is shared with client info can only be confirmed with a real token. Plans must not block on them. Phase 4 ships them documented as unverified, with a new optional checklist file (`04-LIVE-VERIFICATION.md`) next to the Phase 3 one for the user's own later run (one call per item, never looped). The token is never requested or handled in the chat.

### Claude's Discretion
- File layout (for example `src/domain/dates.ts`, `src/domain/statement.ts`, `src/monobank/statement-schema.ts`, `src/tools/get-statement.ts`), output wording within D-03 to D-17, the footer wording, the floor date constant and the log lines (redaction rules apply).

### Folded Todos
None — no pending todos matched this phase.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project definition
- `.planning/PROJECT.md` — core value, Key Decisions (SDK v2, ISO exponents from the vendored table)
- `.planning/REQUIREMENTS.md` — TOOL-03, TOOL-04, NORM-03, RELI-05, SEC-03
- `.planning/ROADMAP.md` §"Phase 4: Statements" — goal and five success criteria
- `.planning/STATE.md` — Blockers and concerns (operationAmount semantics, 500-item cap, output-size limits)
- `.claude/CLAUDE.md` — Technology Stack and "What NOT to Use" (its Intl exponent row is superseded by the PROJECT.md decision; its date and tooling advice otherwise applies)

### Prior phases
- `.planning/phases/03-client-info-and-net-worth/03-CONTEXT.md`, `03-RESEARCH.md`, `03-VERIFICATION.md`, `03-LIVE-VERIFICATION.md` — token path, limiter, `TtlCache`, stale rules, `sanitizeText`, money helpers, the unverified shared-limit question (A8)
- `.planning/phases/02-currency-rates-end-to-end/02-CONTEXT.md` and `02-SECURITY.md` — client, error mapping, security follow-ups
- `.planning/phases/01-walking-skeleton-and-handshake/01-CONTEXT.md` — SDK seam, `defineTool`, redaction, canary test

### Research
- `.planning/research/PITFALLS.md` — pitfalls 3 to 5 (limits, IP block), 7 and 8 (money, hold, cashback), 9 (time and Kyiv day boundaries), 10 and 12 (output size, tool descriptions), prompt-injection hygiene for free text
- `.planning/research/ARCHITECTURE.md` and `FEATURES.md` — statement tool behaviour and layering

### Code seams this phase extends
- `src/monobank/{endpoints,http,client,cache,rate-limiter,schemas,client-info-schema}.ts`, `src/errors.ts`, `src/limits.ts`, `src/server.ts`, `src/index.ts`, `src/tools/{define-tool,get-client-info,register}.ts`, `src/domain/{money,decimal,text,mcc,currency,client-info}.ts`, `test/helpers/{fake-monobank,fetch-stub,child-env,spawn}.ts`, `test/setup/no-network.ts`

### External
- https://api.monobank.ua/docs/ — `/personal/statement/{account}/{from}/{to}` (path parameters, the 31 days + 1 hour range, the 500-item cap, newest-first order, `StatementItem` fields: `id`, `time`, `description`, `mcc`, `originalMcc`, `hold`, `amount`, `operationAmount`, `currencyCode`, `commissionRate`, `cashbackAmount`, `balance`, `comment`, `receiptId`, `invoiceId`, `counterEdrpou`, `counterIban`, `counterName`) and the documented 1-per-60-seconds limit. The researcher must read the embedded OpenAPI document, quote it and mark anything unverifiable.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `TtlCache` (`src/monobank/cache.ts`): TTL plus in-flight de-duplication with an injected clock. Reuse for statements with a bounded size.
- `RateLimiter` (`src/monobank/rate-limiter.ts`): per-bucket fail-fast limiter with `acquire` and `cooldown`, `RateLimitedError.origin`.
- `getJson` and the typed errors (`src/monobank/http.ts`, `src/errors.ts`): token only for `auth: true`, 403 JSON versus non-JSON split, 429 and 5xx mapping, 1 MiB body cap (a 500-item statement is about 150 to 200 KB, so the cap holds), `redirect: 'error'`.
- `sanitizeText` (`src/domain/text.ts`): written in Phase 3 for exactly this reuse.
- `formatMinor` / `formatAmount` (`src/domain/money.ts`), `describeCurrency`, `describeMcc`: integer money and the lookup tables with non-throwing fallbacks.
- `ENDPOINTS` table (`src/monobank/endpoints.ts`): add a `statement` entry with its own bucket.
- Test helpers: `fake-monobank.ts` (extend with a statement route), `fetch-stub.ts`, `child-env.ts` and the spawn guard, `no-network.ts`.

### Established Patterns
- SDK imports only in `src/index.ts`, `src/server.ts`, `src/tools/register.ts`. `process.env` only in `config.ts` and `index.ts`. ESLint forbids built-in `Error` constructors in `src/tools/`. No `console.log`. Relative imports use `.js`. No floats in money code.
- Static LLM-visible error text from `toToolError`, with only locally computed numbers interpolated. Personal data is dropped at the zod boundary.
- The client is built once in `src/index.ts` and injected as deps. `createServer(deps)` stays side-effect free.
- Executors run in a git worktree without `node_modules` (plans say to run `npm ci` first), parallel executors in one wave must not share files or edit STATE.md, ROADMAP.md or REQUIREMENTS.md, and no test may send a token to the real API.

### Integration Points
- `src/monobank/client.ts` gains `getStatement`, `src/server.ts` registers `get_statement` and extends the `instructions`, and `src/index.ts` needs no new env reads.

</code_context>

<specifics>
## Specific Ideas

- The first useful asks are "what did I spend last week?" and "show my transactions on the card this month". The tool must make the 31-day window obvious in its error text, so the model splits a longer request instead of failing silently.
- A transaction list should read like a bank statement: one line per transaction, signed amount, date, description, MCC, with `pending` impossible to miss.
- Never put the user's token, account ids from real data or real transaction text in a plan, fixture, log or chat. Fixtures use made-up ids and descriptions.

</specifics>

<deferred>
## Deferred Ideas

- Spending summaries, MCC grouping, internal-transfer detection and `convert_currency` — later phases.
- Pagination that automatically fetches several pages — rejected for this phase: each page costs a 60 s limit slot, so the model must stay in control.
- Inspector CLI smoke in CI, packed-tarball check and the full fixture set — Phase 5.
- Live confirmation of statement semantics, the 500-item cap, `operationAmount` currency and the shared 60 s window — optional manual spike with the user's own token (`04-LIVE-VERIFICATION.md`), together with the still-pending Phase 2 and 3 real-client checks.

</deferred>

---

*Phase: 4-Statements*
*Context gathered: 2026-12-02*
