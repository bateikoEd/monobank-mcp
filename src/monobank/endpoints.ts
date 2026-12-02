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
  // The official OpenAPI (v250818) says statements may be requested "not more often than once per
  // 60 seconds". The TTL of 300 s and the stale cap of 900 s are this server's own choices (D-09),
  // not Monobank figures. The bucket is separate from client info (D-08) because a shared one would
  // block get_statement for 60 s after every get_client_info. Whether Monobank's real window is
  // shared is unverified (assumption A8); switching is the one-line edit `bucket: 'client-info'`.
  // `path` is the prefix only: the request path comes from statementPath().
  statement: {
    path: '/personal/statement',
    auth: true,
    bucket: 'statement',
    ttlSeconds: 300,
    staleMaxSeconds: 900,
    minIntervalSeconds: 60,
    forbidden: 'auth',
  },
} as const satisfies Record<string, Endpoint>;

const STATEMENT_ACCOUNT_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

// T-04-04: only a regex-checked id and two safe non-negative integers are interpolated, so a
// slash, dot segment, query, fragment, space or control character can never reach the URL path and
// no encoding is needed. The message is constant and never echoes the input. An explicit `to` is
// always sent (research "Decision: always send an explicit to").
export function statementPath(account: string, fromSeconds: number, toSeconds: number): string {
  if (
    !STATEMENT_ACCOUNT_PATTERN.test(account) ||
    !Number.isSafeInteger(fromSeconds) ||
    fromSeconds < 0 ||
    !Number.isSafeInteger(toSeconds) ||
    toSeconds < 0
  ) {
    throw new RangeError('Invalid statement request parameters.');
  }
  return `${ENDPOINTS.statement.path}/${account}/${String(fromSeconds)}/${String(toSeconds)}`;
}
