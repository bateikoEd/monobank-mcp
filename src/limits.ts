// Monobank's documented limits, as data. The values are taken from Monobank's official documentation;
// none of the personal limits has been confirmed against the live API with a real token (see
// .planning/phases/03-client-info-and-net-worth/03-LIVE-VERIFICATION.md and
// .planning/phases/04-statements/04-LIVE-VERIFICATION.md).
//
// The client-info and statement limits are the official OpenAPI v250818 text ("not more often than
// once per 60 seconds"), checked on 2026-12-02. Whether that window is per endpoint, per token or
// shared between endpoints, and whether other apps using the same token share it, is unverified
// (see .planning/phases/03-client-info-and-net-worth/03-LIVE-VERIFICATION.md).
export const DOCUMENTED_LIMITS = {
  clientInfo: { requests: 1, perSeconds: 60 },
  statement: {
    requests: 1,
    perSeconds: 60,
    // Official OpenAPI v250818 text: "31 доба + 1 година (2682000 секунд)" (31 days and 1 hour).
    maxRangeSeconds: 2_682_000,
    // Stated in Monobank's provider API documentation (v261113) for the same /personal/statement
    // path and in the community docs, not in the personal OpenAPI v250818. The server never relies
    // on the upstream order or on this cap being exact (F6).
    maxItems: 500,
  },
  // Monobank documents that public rates are refreshed at most once per 5 minutes. It documents
  // no per-client request limit for /bank/currency, so this is a refresh cadence, not a limit.
  // The cache TTL in src/monobank/endpoints.ts matches this value (a unit test guards the drift).
  currencyRates: { refreshSeconds: 300 },
} as const;

// This server's own lower bound for a statement `from` (Monobank's launch era,
// 2017-01-01T00:00:00+02:00), kept as data (D-07). Not a Monobank figure.
export const STATEMENT_FLOOR = { epochSeconds: 1_483_221_600, kyivDate: '2017-01-01' } as const;

// This server's own bounds for get_statement's `limit` (rows shown from the fetched page, at most
// the 500-item cap) and `offset`. Used by the tool schema, its run-time check and the bad-limit and
// bad-offset texts (D-04, D-20). Not Monobank figures.
export const STATEMENT_INPUT = { defaultLimit: 100, maxLimit: 500, maxOffset: 1000 } as const;
