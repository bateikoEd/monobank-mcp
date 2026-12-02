// Monobank's documented limits, as data. Verified against the live API in Phases 2 and 3.
//
// The client-info and statement limits are the official OpenAPI v250818 text ("not more often than
// once per 60 seconds"), checked on 2026-12-02. Whether that window is per endpoint, per token or
// shared between endpoints, and whether other apps using the same token share it, is unverified
// (see .planning/phases/03-client-info-and-net-worth/03-LIVE-VERIFICATION.md).
export const DOCUMENTED_LIMITS = {
  clientInfo: { requests: 1, perSeconds: 60 },
  statement: { requests: 1, perSeconds: 60 },
  // Monobank documents that public rates are refreshed at most once per 5 minutes. It documents
  // no per-client request limit for /bank/currency, so this is a refresh cadence, not a limit.
  // The cache TTL in src/monobank/endpoints.ts matches this value (a unit test guards the drift).
  currencyRates: { refreshSeconds: 300 },
} as const;
