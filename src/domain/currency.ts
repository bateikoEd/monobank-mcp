// Pure currency lookups (D-05): no I/O, no SDK, no process.env. Exponents come only from the
// vendored ISO 4217 table in src/data/currencies.ts, never from Intl number formatting
// (research Pitfall 4: Intl disagrees with ISO for 16 currencies). Names come from Intl.DisplayNames.
import { CURRENCIES, type CurrencyRow } from '../data/currencies.js';

export interface CurrencyLabel {
  readonly numeric: number;
  readonly alpha: string;
  readonly name: string;
  readonly exponent: number | null;
  readonly known: boolean;
  readonly withdrawn: boolean;
}

const BY_NUMERIC: ReadonlyMap<number, CurrencyRow> = new Map(CURRENCIES.map((r) => [r.numeric, r]));
const BY_ALPHA: ReadonlyMap<string, CurrencyRow> = new Map(CURRENCIES.map((r) => [r.alpha, r]));

// The constructor is the expensive part, so one instance lives at module scope.
const DISPLAY_NAMES = new Intl.DisplayNames(['en'], { type: 'currency', fallback: 'none' });
const NAME_CACHE = new Map<string, string>();

/** English currency name from ICU/CLDR, or the alpha code itself when Intl has none. Never throws. */
export function currencyName(alpha: string): string {
  const cached = NAME_CACHE.get(alpha);
  if (cached !== undefined) return cached;
  let name: string;
  try {
    name = DISPLAY_NAMES.of(alpha) ?? alpha;
  } catch {
    name = alpha; // RangeError for a malformed code
  }
  NAME_CACHE.set(alpha, name);
  return name;
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Describe an ISO 4217 numeric code. Never throws; unknown input yields an UNKNOWN(...) label. */
export function describeCurrency(code: number): CurrencyLabel {
  if (!isNonNegativeSafeInteger(code)) {
    return {
      numeric: code,
      alpha: 'UNKNOWN(?)',
      name: 'UNKNOWN(?)',
      exponent: null,
      known: false,
      withdrawn: false,
    };
  }
  const row = BY_NUMERIC.get(code);
  if (row === undefined) {
    const label = `UNKNOWN(${String(code)})`;
    return {
      numeric: code,
      alpha: label,
      name: label,
      exponent: null,
      known: false,
      withdrawn: false,
    };
  }
  return {
    numeric: code,
    alpha: row.alpha,
    name: currencyName(row.alpha),
    exponent: row.exponent,
    known: true,
    withdrawn: row.withdrawn,
  };
}

/** Case-insensitive lookup by alpha code. Never throws, also for non-string input. */
export function findCurrencyByAlpha(alpha: string): CurrencyRow | undefined {
  if (typeof alpha !== 'string') return undefined;
  return BY_ALPHA.get(alpha.toUpperCase());
}
