# API Coverage — Monobank Personal API (Phase 3)

> Full coverage by default. Opt-outs are explicit, reasoned decisions. Phase 3 adds the first token-bearing endpoint (`/personal/client-info`) on top of the Phase 2 public rates endpoint. The matrix carries forward from `02-COVERAGE.md` and re-decides each capability for this phase.

| capability | decision | reason |
|---|---|---|
| GET /bank/currency (public currency rates) | INTEGRATE | |
| GET /personal/client-info: accounts[] and jars[] (balances, credit limits, currency codes, types, cashback type, jar title, description and goal) | INTEGRATE | |
| GET /personal/client-info: clientId, name, webHookUrl, permissions, account sendId, maskedPan and iban, jar sendId | OPT-OUT | explicitly out of scope: SEC-02 and D-15 omit these from all output; the response schema drops them at the parse boundary |
| GET /personal/client-info: managedClients[] (other clients' FOP accounts and their TIN, seen by an accountant) | OPT-OUT | explicitly out of scope: other people's data and a TIN (SEC-02, locked resolution 2); never parsed, counted or shown |
| GET /personal/statement/{account}/{from}/{to} | OPT-OUT | not needed yet: Phase 4 (TOOL-03, TOOL-04) |
| POST /personal/webhook | OPT-OUT | explicitly out of scope: REQUIREMENTS Out of Scope (needs a public endpoint and overwrites the user's webhook config) |
| Corporate, acquiring and provider authorization APIs | OPT-OUT | explicitly out of scope: read-only personal server; payments and multi-token are REQUIREMENTS Out of Scope |

## Carry-over closed in this phase

- Phase 2 T-02-10 / AR-1: `src/index.ts` logs one stderr warning naming only the host whenever `MONOBANK_API_BASE_URL` is set (plan 03-01, D-03), and `src/config.ts` accepts only `https:` or loopback `http:` without credentials (plan 03-02, D-02, F-6).
- Phase 2 F4: `getJson` sends `X-Token` only when the endpoint declares `auth: true` (plan 03-01, D-01).
