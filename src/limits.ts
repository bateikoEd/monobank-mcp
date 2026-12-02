// Monobank's documented limits, as data. Verified against the live API in Phases 2 and 3.
export const DOCUMENTED_LIMITS = {
  clientInfo: { requests: 1, perSeconds: 60 },
  statement: { requests: 1, perSeconds: 60 },
  // Monobank documents that public rates are refreshed at most once per 5 minutes. It documents
  // no per-client request limit for /bank/currency, so this is a refresh cadence, not a limit.
  // The cache TTL in src/monobank/endpoints.ts matches this value (a unit test guards the drift).
  currencyRates: { refreshSeconds: 300 },
} as const;
