// Integer money (D-08, NORM-01, F-8): no I/O, no SDK, no env. Every digit comes from bigint string
// handling, so no float arithmetic or power-of-ten division can introduce a rounding artifact.
// The exponent comes only from the vendored ISO 4217 table via describeCurrency.
import { describeCurrency } from './currency.js';

/**
 * Safe-integer or bigint minor units to an exact decimal string, exponent 0 to 6. Trailing zeros
 * are kept (1.50, 1.000). The sign is applied to the absolute value, so "-0.00" cannot occur.
 */
export function formatMinor(minor: bigint | number, exponent: number): string {
  if (typeof minor === 'number' && !Number.isSafeInteger(minor)) {
    throw new RangeError('minor must be a safe integer');
  }
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > 6) {
    throw new RangeError('exponent must be an integer from 0 to 6');
  }
  const value = BigInt(minor);
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString();
  const sign = negative ? '-' : '';
  if (exponent === 0) return `${sign}${digits}`;
  const padded = digits.padStart(exponent + 1, '0');
  const whole = padded.slice(0, padded.length - exponent);
  const fraction = padded.slice(padded.length - exponent);
  return `${sign}${whole}.${fraction}`;
}

/**
 * "<decimal> (minor <n>)" for a code with a known exponent. A null exponent (unknown or withdrawn
 * code, F-8) is never guessed as two decimals: it prints minor units only.
 */
export function formatAmount(minor: bigint | number, currencyCode: number): string {
  const { exponent } = describeCurrency(currencyCode);
  const raw = BigInt(minor).toString();
  if (exponent === null) return `minor ${raw} (unknown minor-unit exponent)`;
  return `${formatMinor(minor, exponent)} (minor ${raw})`;
}
