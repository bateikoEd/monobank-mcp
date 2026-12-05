# API Coverage — Monobank Personal API (Phase 2)

> Full coverage by default. Opt-outs are explicit, reasoned decisions. Phase 2 integrates only the public currency endpoint; the token endpoints land in Phases 3 and 4 (locked resolution 11, plan 02-02 "API coverage" section).

| capability | decision | reason |
|---|---|---|
| GET /bank/currency (public currency rates) | INTEGRATE | |
| GET /personal/client-info (accounts and jars) | OPT-OUT | not needed yet: Phase 3 (TOOL-02, TOOL-05) |
| GET /personal/statement/{account}/{from}/{to} | OPT-OUT | not needed yet: Phase 4 (TOOL-03, TOOL-04) |
| POST /personal/webhook | OPT-OUT | explicitly out of scope: REQUIREMENTS Out of Scope (needs a public endpoint and overwrites the user's webhook config) |
| Corporate, acquiring and provider authorization APIs | OPT-OUT | explicitly out of scope: read-only personal server; payments and multi-token are REQUIREMENTS Out of Scope |

## Carry-over to Phase 3

Before the first token-bearing endpoint (`/personal/client-info`) is integrated, Phase 3 must log a stderr warning whenever `MONOBANK_API_BASE_URL` is set, so a stray override cannot silently send the personal token to another host (02-RESEARCH.md Security Domain; threat T-02-10 in plan 02-02). Phase 2 sends no token, so its surface does not need it.
