# API Coverage — Monobank Personal API (Phase 4)

> Full coverage by default. Opt-outs are explicit, reasoned decisions. Phase 4 adds the statement endpoint (`/personal/statement/{account}/{from}/{to}`) on top of the Phase 2 public rates endpoint and the Phase 3 client-info endpoint. The matrix carries forward from `03-COVERAGE.md` and re-decides each capability for this phase.

| capability | decision | reason |
|---|---|---|
| GET /bank/currency (public currency rates) | INTEGRATE | |
| GET /personal/client-info: accounts[] and jars[] (balances, credit limits, currency codes, types, cashback type, jar title, description and goal) | INTEGRATE | |
| GET /personal/client-info: clientId, name, webHookUrl, permissions, account sendId, maskedPan and iban, jar sendId | OPT-OUT | explicitly out of scope: SEC-02 and Phase 3 D-15 omit these from all output; the response schema drops them at the parse boundary |
| GET /personal/client-info: managedClients[] | OPT-OUT | explicitly out of scope: other people's data and a TIN (SEC-02); never parsed, counted or shown |
| GET /personal/statement/{account}/{from}/{to} for an account or jar id from client info, with an explicit `to` | INTEGRATE | |
| Statement item fields id, time, description, mcc, hold, amount, operationAmount, currencyCode, commissionRate, cashbackAmount, comment, counterName | INTEGRATE | |
| Statement item fields counterIban, counterEdrpou, receiptId, invoiceId, originalMcc | OPT-OUT | explicitly out of scope: D-16 drops them at the zod boundary (counterparty identifiers and receipt ids are personal data of the user or third parties), with no option to reveal them |
| Statement item field balance (running balance after the transaction) | OPT-OUT | explicitly out of scope: D-15 (noise that invites misreading; current balances come from get_client_info) |
| Statement account value `0` (Monobank's default account) | OPT-OUT | explicitly out of scope: D-02 rejects it because it silently returns only part of the data for users with several accounts |
| Statement pages beyond the first 500 items in one call (automatic multi-page fetching) | OPT-OUT | explicitly out of scope: CONTEXT Deferred Ideas (each page costs a 60 s limit slot, so the model stays in control and follows `nextTo` itself) |
| POST /personal/webhook | OPT-OUT | explicitly out of scope: REQUIREMENTS Out of Scope (needs a public endpoint and overwrites the user's webhook config) |
| Corporate, acquiring and provider authorization APIs (X-Key-Id, X-Sign) | OPT-OUT | explicitly out of scope: read-only personal server; payments and multi-token are REQUIREMENTS Out of Scope (the provider spec is read only for its documentation of the shared statement path) |

## Carry-over closed in this phase

- Phase 3 verification observation: the `src/limits.ts` header no longer claims a live check (plan 04-03, D-21, locked resolution 6).
- Phase 3 open question A8 (shared 60 s window): handled defensively with a separate statement bucket plus cooldown on both personal buckets after a real 429 (plan 04-06, D-08); confirmation stays in `04-LIVE-VERIFICATION.md` row S8.
