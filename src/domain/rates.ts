// Pure formatting and selection of Monobank rates (D-01, D-02, D-03): no I/O, no SDK, no env.
// Type-only imports keep this module free of the client's runtime code.
import type { RatesResult } from '../monobank/client.js';
import type { Rate } from '../monobank/schemas.js';
import { describeCurrency, findCurrencyByAlpha } from './currency.js';
import { decimalOf, formatDecimal } from './decimal.js';

export interface PairRequest {
  readonly base: number;
  readonly quote: number;
}

// USD/UAH, EUR/UAH, EUR/USD: exactly the three pairs that carry buy and sell in the live response.
export const DEFAULT_PAIRS: readonly PairRequest[] = [
  { base: 840, quote: 980 },
  { base: 978, quote: 980 },
  { base: 978, quote: 840 },
];

export interface RateSelection {
  readonly found: readonly Rate[];
  readonly notFound: readonly string[];
}

export function pairLabel(base: number, quote: number): string {
  return `${describeCurrency(base).alpha}/${describeCurrency(quote).alpha}`;
}

// D-03, D-23: no arithmetic on rate values. The exact printed decimal is shown, so a very small or
// very large value never falls into exponent form. The schema bounds rates, so the fallback is
// only for a value that decimalOf rejects (non-finite or non-positive).
export function formatRate(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return String(value);
  return formatDecimal(decimalOf(value));
}

export function selectRates(
  rates: readonly Rate[],
  requests: readonly PairRequest[],
): RateSelection {
  const found: Rate[] = [];
  const notFound: string[] = [];
  for (const request of requests) {
    const match = rates.find(
      (rate) => rate.currencyCodeA === request.base && rate.currencyCodeB === request.quote,
    );
    if (match === undefined) notFound.push(pairLabel(request.base, request.quote));
    else found.push(match);
  }
  return { found, notFound };
}

export type PairQuery =
  | { readonly kind: 'default' }
  | { readonly kind: 'all' }
  | {
      readonly kind: 'list';
      readonly requests: readonly PairRequest[];
      readonly invalid: readonly string[];
    };

const UAH = 980;
const MAX_ECHO_LENGTH = 16;
const MAX_ECHOES = 10;

// T-02-11: model-written text is echoed back only as upper-case letters, digits and pair
// separators, so nothing markup-like or instruction-like survives.
function echoToken(token: string): string {
  const safe = token.replace(/[^A-Z0-9/\-_]/g, '').slice(0, MAX_ECHO_LENGTH);
  return safe === '' ? '?' : safe;
}

// One side of a pair: three letters (ISO alpha) or three digits (ISO numeric). Else undefined.
function parseCurrencyPart(part: string): number | undefined {
  if (/^[A-Z]{3}$/.test(part)) return findCurrencyByAlpha(part)?.numeric;
  if (/^\d{3}$/.test(part)) return Number(part);
  return undefined;
}

function parseToken(token: string): PairRequest | undefined {
  const parts = token.split(/[/\-_]/);
  if (parts.length === 1) {
    const base = parseCurrencyPart(parts[0] ?? '');
    return base === undefined ? undefined : { base, quote: UAH };
  }
  if (parts.length === 2) {
    const base = parseCurrencyPart(parts[0] ?? '');
    const quote = parseCurrencyPart(parts[1] ?? '');
    return base === undefined || quote === undefined ? undefined : { base, quote };
  }
  return undefined;
}

// D-01: never throws. Entries may hold several comma, semicolon or space separated tokens.
export function parsePairRequests(pairs: readonly string[] | undefined): PairQuery {
  const tokens = (pairs ?? [])
    .flatMap((entry) => entry.toUpperCase().split(/[,;\s]+/))
    .filter((token) => token !== '');
  if (tokens.length === 0) return { kind: 'default' };
  if (tokens.includes('ALL')) return { kind: 'all' };

  const requests: PairRequest[] = [];
  const invalid: string[] = [];
  for (const token of tokens) {
    const request = parseToken(token);
    if (request === undefined) {
      const echo = echoToken(token);
      if (invalid.length < MAX_ECHOES && !invalid.includes(echo)) invalid.push(echo);
    } else if (!requests.some((r) => r.base === request.base && r.quote === request.quote)) {
      requests.push(request);
    }
  }
  return { kind: 'list', requests, invalid };
}

export function selectForQuery(rates: readonly Rate[], query: PairQuery): RateSelection {
  if (query.kind === 'default') return selectRates(rates, DEFAULT_PAIRS);
  if (query.kind === 'all') return { found: rates, notFound: [] };
  const selection = selectRates(rates, query.requests);
  return { found: selection.found, notFound: [...selection.notFound, ...query.invalid] };
}

// Shared with the net-worth text. F-4: a bare HTTP 403 is a signal, not proof, so the wording
// no longer claims certainty about an IP block.
export const STALE_PHRASES = {
  'rate-limited': 'Monobank is rate limiting requests (HTTP 429)',
  'ip-blocked': 'Monobank answered HTTP 403, which usually means it is blocking this IP address',
  unavailable: 'Monobank could not be reached',
} as const;

function header(result: RatesResult): string {
  if (result.stale) {
    const retry =
      result.retryAfterSeconds === undefined
        ? ''
        : ` retryAfterSeconds: ${String(result.retryAfterSeconds)}.`;
    return `STALE: ${STALE_PHRASES[result.reason]}. Showing cached rates fetched ${String(result.ageSeconds)} s ago.${retry}`;
  }
  const age =
    result.ageSeconds === 0 ? 'fetched now' : `cached, age ${String(result.ageSeconds)} s`;
  return `Monobank currency rates (public data, no token needed; ${age}; Monobank refreshes rates at most every 5 minutes).`;
}

// Seconds-precision ISO UTC, e.g. 2026-12-01T22:01:13Z. `date` is bounded by the schema.
export function isoTime(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toISOString().replace('.000Z', 'Z');
}

function rateLine(rate: Rate): string {
  const a = describeCurrency(rate.currencyCodeA);
  const b = describeCurrency(rate.currencyCodeB);
  const values: string[] = [];
  if (rate.rateBuy !== undefined) values.push(`buy ${formatRate(rate.rateBuy)}`);
  if (rate.rateSell !== undefined) values.push(`sell ${formatRate(rate.rateSell)}`);
  if (values.length === 0 && rate.rateCross !== undefined) {
    values.push(`cross ${formatRate(rate.rateCross)}`);
  }
  return `${a.alpha}/${b.alpha} (${a.name} / ${b.name}): ${values.join(', ')}, rate time ${isoTime(rate.date)}`;
}

export function formatRatesText(result: RatesResult, selection: RateSelection): string {
  const lines = [header(result), ...selection.found.map(rateLine)];
  if (selection.notFound.length > 0) {
    const available = result.rates
      .map((rate) => pairLabel(rate.currencyCodeA, rate.currencyCodeB))
      .join(', ');
    lines.push(
      `Not found in Monobank's current rate list: ${selection.notFound.join(', ')}. ` +
        `Pairs are BASE/QUOTE alpha codes such as USD/UAH. Available pairs: ${available}.`,
    );
  }
  return lines.join('\n');
}
