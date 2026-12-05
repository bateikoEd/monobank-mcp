// Exact decimal arithmetic for rates (D-13, NORM-01, T-03-08): no I/O, no SDK, no env.
// A rate arrives as a JavaScript number, but what the user sees is its shortest printed form
// (String(45.04) is "45.04"). This module takes that printed form as the exact decimal and does
// every conversion on bigint, so the only rounding is one explicit division. There is no float
// arithmetic here: digits come from string handling and the division is a bigint division.

export interface ExactDecimal {
  readonly mantissa: bigint;
  // Digits after the decimal point. Never negative: a value with a positive exponent is multiplied out.
  readonly scale: number;
}

const PRINTED_NUMBER = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/;

/** The exact decimal of the printed rate: 45.04 gives {4504n, 2}; 1e-7 gives {1n, 7}. */
export function decimalOf(value: number): ExactDecimal {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError('rate must be finite and positive');
  }
  const match = PRINTED_NUMBER.exec(String(value));
  if (match === null) throw new RangeError('unparseable rate');
  const [, whole = '', fraction = '', exponent = '0'] = match;
  let mantissa = BigInt(whole + fraction);
  let scale = fraction.length - Number(exponent);
  if (scale < 0) {
    mantissa *= 10n ** BigInt(-scale);
    scale = 0;
  }
  return { mantissa, scale };
}

/** Plain decimal text: no exponent form and no padding. {4504n, 2} gives "45.04". */
export function formatDecimal(value: ExactDecimal): string {
  const digits = value.mantissa.toString();
  if (value.scale === 0) return digits;
  const padded = digits.padStart(value.scale + 1, '0');
  return `${padded.slice(0, padded.length - value.scale)}.${padded.slice(padded.length - value.scale)}`;
}

// den is positive. Half away from zero on the absolute value, then the sign is restored.
function divideRoundHalfAway(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n;
  const absolute = negative ? -numerator : numerator;
  const quotient = (2n * absolute + denominator) / (2n * denominator);
  return negative ? -quotient : quotient;
}

/**
 * minorX (a currency with exponentX decimals) times rate, as minor units of the target currency
 * (exponentTarget decimals), rounded once half away from zero.
 */
export function convertMinor(
  minorX: bigint,
  exponentX: number,
  rate: number,
  exponentTarget: number,
): bigint {
  const { mantissa, scale } = decimalOf(rate);
  const up = exponentTarget > exponentX ? 10n ** BigInt(exponentTarget - exponentX) : 1n;
  const down = exponentX > exponentTarget ? 10n ** BigInt(exponentX - exponentTarget) : 1n;
  return divideRoundHalfAway(minorX * mantissa * up, 10n ** BigInt(scale) * down);
}
