// Pure formatting and selection of Monobank rates (D-01, D-02, D-03): no I/O, no SDK, no env.
// Type-only imports keep this module free of the client's runtime code.
import type { RatesResult } from '../monobank/client.js';
import type { Rate } from '../monobank/schemas.js';
import { describeCurrency } from './currency.js';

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

// D-03: no arithmetic on rate values. String(n) switches to exponent form only below 1e-6.
export function formatRate(value: number): string {
  const plain = String(value);
  if (!plain.includes('e')) return plain;
  return value.toFixed(12).replace(/0+$/, '').replace(/\.$/, '');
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

const STALE_PHRASES = {
  'rate-limited': 'Monobank is rate limiting requests (HTTP 429)',
  'ip-blocked': "Monobank has blocked requests from this machine's IP address (HTTP 403)",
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
function isoTime(epochSeconds: number): string {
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
