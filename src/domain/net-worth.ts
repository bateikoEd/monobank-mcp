// Net worth in UAH (D-09 to D-14, F-7, F-8, NORM-01, NORM-04): pure, no I/O, no SDK, no env.
// Every foreign currency is converted once, with bigint math, using only the direct X/UAH pair.
// Nothing is inverted or chained, and every converted line states the rate kind and time.
import {
  IpBlockedError,
  MalformedResponseError,
  RateLimitedError,
  UpstreamError,
} from '../errors.js';
import type { ClientInfoResult, RatesResult } from '../monobank/client.js';
import type { Rate } from '../monobank/schemas.js';
import {
  CREDIT_NOTE,
  clientInfoHeader,
  ownFundsByCurrency,
  type CurrencyTotals,
} from './client-info.js';
import { describeCurrency } from './currency.js';
import { convertMinor, decimalOf, formatDecimal } from './decimal.js';
import { formatAmount, formatMinor } from './money.js';
import { STALE_PHRASES, isoTime } from './rates.js';
import { sanitizeText } from './text.js';

const UAH = 980;
// The exponent of UAH in the vendored ISO table; the fallback only guards a broken table.
const UAH_EXPONENT = describeCurrency(UAH).exponent ?? 2;

export type NetWorthLine =
  | { readonly kind: 'uah'; readonly totals: CurrencyTotals }
  | {
      readonly kind: 'converted';
      readonly totals: CurrencyTotals;
      readonly uahMinor: bigint;
      readonly rateKind: 'buy' | 'cross';
      readonly rate: number;
      readonly rateDate: number;
    }
  | {
      readonly kind: 'not-converted';
      readonly totals: CurrencyTotals;
      readonly reason: 'unknown-exponent' | 'no-rate' | 'rates-unavailable';
    };

export interface NetWorth {
  readonly lines: readonly NetWorthLine[];
  // Undefined only when rates were needed and unavailable.
  readonly totalUahMinor: bigint | undefined;
}

export type RatesOutcome =
  | { readonly kind: 'not-needed' }
  | { readonly kind: 'ok'; readonly result: RatesResult }
  | { readonly kind: 'unavailable'; readonly reason: string };

/** True when some non-UAH currency has a known exponent, so a conversion could be attempted. */
export function needsRates(totals: readonly CurrencyTotals[]): boolean {
  return totals.some(
    (total) => total.currencyCode !== UAH && describeCurrency(total.currencyCode).exponent !== null,
  );
}

function convertLine(totals: CurrencyTotals, rates: readonly Rate[] | undefined): NetWorthLine {
  const { exponent } = describeCurrency(totals.currencyCode);
  // F-8: a null exponent is never guessed, even when a rate exists for the code.
  if (exponent === null) return { kind: 'not-converted', totals, reason: 'unknown-exponent' };
  if (rates === undefined) return { kind: 'not-converted', totals, reason: 'rates-unavailable' };
  // D-12, Pitfall 6: only the direct X/UAH pair.
  const entry = rates.find(
    (rate) => rate.currencyCodeA === totals.currencyCode && rate.currencyCodeB === UAH,
  );
  const buy = entry?.rateBuy;
  const cross = entry?.rateCross;
  if (entry !== undefined && buy !== undefined) {
    return {
      kind: 'converted',
      totals,
      uahMinor: convertMinor(totals.ownMinor, exponent, buy, UAH_EXPONENT),
      rateKind: 'buy',
      rate: buy,
      rateDate: entry.date,
    };
  }
  if (entry !== undefined && cross !== undefined) {
    return {
      kind: 'converted',
      totals,
      uahMinor: convertMinor(totals.ownMinor, exponent, cross, UAH_EXPONENT),
      rateKind: 'cross',
      rate: cross,
      rateDate: entry.date,
    };
  }
  return { kind: 'not-converted', totals, reason: 'no-rate' };
}

export function computeNetWorth(
  totals: readonly CurrencyTotals[],
  rates: readonly Rate[] | undefined,
): NetWorth {
  const lines = totals.map((entry): NetWorthLine => {
    if (entry.currencyCode === UAH) return { kind: 'uah', totals: entry };
    return convertLine(entry, rates);
  });
  let total = 0n;
  for (const line of lines) {
    if (line.kind === 'uah') total += line.totals.ownMinor;
    else if (line.kind === 'converted') total += line.uahMinor;
    else if (line.reason === 'rates-unavailable') return { lines, totalUahMinor: undefined };
  }
  return { lines, totalUahMinor: total };
}

/** Static text for the four typed failures of the rates source, else undefined (the tool rethrows). */
export function ratesUnavailableReason(err: unknown): string | undefined {
  if (err instanceof RateLimitedError) {
    return `Monobank is rate limiting requests, retryAfterSeconds: ${String(err.retryAfterSeconds)}`;
  }
  if (err instanceof IpBlockedError) {
    return `HTTP 403 from Monobank, retryAfterSeconds: ${String(err.retryAfterSeconds)}`;
  }
  if (err instanceof UpstreamError) return 'Monobank could not be reached';
  if (err instanceof MalformedResponseError) {
    return 'Monobank returned rates this server could not understand';
  }
  return undefined;
}

export interface NetWorthTextInput {
  readonly clientInfo: ClientInfoResult;
  readonly includeJars: boolean;
  readonly rates: RatesOutcome;
  readonly minIntervalSeconds: number;
}

// D-17: a short word such as black or white is shown bare; anything else is JSON-quoted after
// sanitising, so quotes and newlines in an upstream account type cannot restructure the text.
function typeLabel(type: string | undefined): string {
  if (type === undefined) return 'unknown type';
  const clean = sanitizeText(type);
  return /^[A-Za-z]{1,20}$/.test(clean) ? clean : JSON.stringify(clean);
}

function ratesLine(outcome: RatesOutcome): string {
  if (outcome.kind === 'not-needed') {
    return 'Rates: not needed (all convertible own funds are in UAH).';
  }
  if (outcome.kind === 'unavailable') return `Rates: unavailable (${outcome.reason}).`;
  const { result } = outcome;
  if (result.stale) {
    const retry =
      result.retryAfterSeconds === undefined
        ? ''
        : ` retryAfterSeconds: ${String(result.retryAfterSeconds)}.`;
    return `Rates: STALE: ${STALE_PHRASES[result.reason]}. Using cached rates fetched ${String(result.ageSeconds)} s ago.${retry}`;
  }
  return result.ageSeconds === 0
    ? 'Rates: Monobank public rates, fetched now.'
    : `Rates: Monobank public rates, cached, age ${String(result.ageSeconds)} s.`;
}

const NOT_CONVERTED_WHY = (alpha: string) =>
  ({
    'unknown-exponent': 'unknown minor-unit exponent',
    'no-rate': `no buy or cross ${alpha}/UAH rate in Monobank's list`,
    'rates-unavailable': 'current rates unavailable',
  }) as const;

function currencyLine(line: NetWorthLine): string {
  const { totals } = line;
  const alpha = describeCurrency(totals.currencyCode).alpha;
  const own = formatAmount(totals.ownMinor, totals.currencyCode);
  const credit = totals.hasCreditUsed ? '; includes credit used' : '';
  if (line.kind === 'uah') return `- UAH ${own}: already UAH${credit}`;
  if (line.kind === 'converted') {
    const rate = formatDecimal(decimalOf(line.rate));
    const rateText =
      line.rateKind === 'buy'
        ? `buy rate ${rate}`
        : `cross rate ${rate} (indicative, not a buy rate)`;
    return `- ${alpha} ${own} -> ${formatMinor(line.uahMinor, UAH_EXPONENT)} UAH (minor ${line.uahMinor.toString()}) at ${rateText}, rate time ${isoTime(line.rateDate)}${credit}`;
  }
  return `- ${alpha} ${own}: not converted (${NOT_CONVERTED_WHY(alpha)[line.reason]}), excluded from the total${credit}`;
}

function totalLine(net: NetWorth, outcome: RatesOutcome): string {
  if (net.totalUahMinor === undefined) {
    const reason = outcome.kind === 'unavailable' ? outcome.reason : 'unavailable';
    return `TOTAL: not computed because current rates are unavailable (${reason}); the per-currency own funds above are exact.`;
  }
  const excluded = net.lines
    .filter(
      (line) =>
        line.kind === 'not-converted' &&
        (line.reason === 'unknown-exponent' || line.reason === 'no-rate'),
    )
    .map((line) => describeCurrency(line.totals.currencyCode).alpha);
  const suffix = excluded.length > 0 ? `, excluding ${excluded.join(', ')} (see above)` : '';
  return `TOTAL: ${formatMinor(net.totalUahMinor, UAH_EXPONENT)} UAH (minor ${net.totalUahMinor.toString()})${suffix}`;
}

function includedLine(info: ClientInfoResult['info'], includeJars: boolean): string {
  const counts = new Map<string, number>();
  for (const account of info.accounts) {
    const label = typeLabel(account.type);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const breakdown = [...counts.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([label, count]) => `${label} ${String(count)}`)
    .join(', ');
  const accounts = `${String(info.accounts.length)} accounts${breakdown === '' ? '' : ` (${breakdown})`}`;
  return includeJars
    ? `Included: ${accounts} and ${String(info.jars.length)} jars.`
    : `Included: ${accounts}; jars excluded.`;
}

export function formatNetWorthText(input: NetWorthTextInput): string {
  const { clientInfo, includeJars, rates, minIntervalSeconds } = input;
  const { info } = clientInfo;
  const totals = ownFundsByCurrency(info, includeJars);
  const net = computeNetWorth(totals, rates.kind === 'ok' ? rates.result.rates : undefined);
  const lines: string[] = [
    `Net worth in UAH from Monobank own funds (credit limits are not own funds; jars ${includeJars ? 'included' : 'excluded'}).`,
    clientInfoHeader(clientInfo, minIntervalSeconds),
    ratesLine(rates),
    'OWN FUNDS BY CURRENCY, each converted to UAH once (rounded half away from zero to 0.01 UAH)',
  ];
  if (net.lines.length === 0) lines.push('- none');
  for (const line of net.lines) lines.push(currencyLine(line));
  lines.push(totalLine(net, rates), includedLine(info, includeJars));
  const limits = totals.filter((entry) => entry.creditLimitMinor > 0n);
  if (limits.length > 0) {
    lines.push(
      `CREDIT LIMITS (not own funds, not in the total): ${limits
        .map(
          (entry) =>
            `${describeCurrency(entry.currencyCode).alpha} ${formatAmount(entry.creditLimitMinor, entry.currencyCode)}`,
        )
        .join(', ')}`,
      CREDIT_NOTE,
    );
  }
  if (info.dropped > 0) {
    lines.push(
      `Note: ${String(info.dropped)} account or jar entries in Monobank's response could not be read and were skipped; the total may be incomplete.`,
    );
  }
  return lines.join('\n');
}
