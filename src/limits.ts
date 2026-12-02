// Monobank's documented limits, as data. Verified against the live API in Phases 2 and 3.
export const DOCUMENTED_LIMITS = {
  clientInfo: { requests: 1, perSeconds: 60 },
  statement: { requests: 1, perSeconds: 60 },
} as const;
