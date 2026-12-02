// D-07, D-12, D-13: endpoint facts are data, so a limit or cooldown change needs no code edit.
// Domain code stays free of I/O: nothing here imports the SDK or reads the environment.

export const DEFAULT_BASE_URL = 'https://api.monobank.ua';
export const DEFAULT_TIMEOUT_MS = 10_000;
// Upper bound for one response body; consumed by the capped body reader (plan 02-04).
export const MAX_BODY_BYTES = 1_048_576;
// Community-reported (assumption A4): a Monobank IP block lasts about 24 h. Kept as data so it
// can change without code edits; consumed by plans 02-04 and 02-05.
export const IP_BLOCK_COOLDOWN_SECONDS = 86_400;

export interface Endpoint {
  readonly path: string;
  // Whether the request carries the personal token. The public rates endpoint never does.
  readonly auth: boolean;
  // Limiter bucket key (D-18): one bucket per endpoint.
  readonly bucket: string;
  readonly ttlSeconds: number;
  readonly staleMaxSeconds: number;
  readonly minIntervalSeconds: number;
  readonly forbidden: 'ip-block' | 'auth';
}

export const ENDPOINTS = {
  // 300 s is Monobank's documented refresh cadence for public rates ("refreshed at most once per
  // 5 minutes"), not a documented per-client request limit.
  currency: {
    path: '/bank/currency',
    auth: false,
    bucket: 'currency',
    ttlSeconds: 300,
    staleMaxSeconds: 3600,
    minIntervalSeconds: 300,
    forbidden: 'ip-block',
  },
  // The official OpenAPI (v250818) says client info may be called "not more often than once per
  // 60 seconds". Whether that window is per endpoint, per token or shared with statements is
  // unverified (assumption A8), which is why the limiter is keyed by `bucket`. 900 s is this
  // server's own stale cap for personal data (D-19, discretion), not a Monobank figure.
  clientInfo: {
    path: '/personal/client-info',
    auth: true,
    bucket: 'client-info',
    ttlSeconds: 60,
    staleMaxSeconds: 900,
    minIntervalSeconds: 60,
    forbidden: 'auth',
  },
} as const satisfies Record<string, Endpoint>;
