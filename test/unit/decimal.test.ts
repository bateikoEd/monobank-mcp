import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { convertMinor, decimalOf, formatDecimal } from '../../src/domain/decimal.js';

describe('decimalOf', () => {
  it('reads the exact decimal of the printed rate', () => {
    expect(decimalOf(45.04)).toEqual({ mantissa: 4504n, scale: 2 });
    expect(decimalOf(0.0005)).toEqual({ mantissa: 5n, scale: 4 });
    expect(decimalOf(1e-7)).toEqual({ mantissa: 1n, scale: 7 });
    expect(decimalOf(48.9)).toEqual({ mantissa: 489n, scale: 1 });
  });

  it('multiplies a positive exponent out so the scale is never negative', () => {
    const value = decimalOf(1e30);
    expect(value.scale).toBe(0);
    expect(value.mantissa.toString()).toHaveLength(31);
    expect(value.mantissa).toBe(10n ** 30n);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects %s with a RangeError',
    (value) => {
      expect(() => decimalOf(value)).toThrow(RangeError);
    },
  );
});

describe('formatDecimal', () => {
  it('prints plain decimals with no padding and no exponent form', () => {
    expect(formatDecimal({ mantissa: 4504n, scale: 2 })).toBe('45.04');
    expect(formatDecimal({ mantissa: 489n, scale: 1 })).toBe('48.9');
    expect(formatDecimal({ mantissa: 5n, scale: 7 })).toBe('0.0000005');
    expect(formatDecimal({ mantissa: 1n, scale: 13 })).toBe('0.0000000000001');
    expect(formatDecimal({ mantissa: 10n ** 30n, scale: 0 })).toBe(`1${'0'.repeat(30)}`);
  });
});

describe('convertMinor', () => {
  it.each([
    [123456n, 2, 45.04, 2, 5560458n],
    [50n, 2, 45.05, 2, 2253n],
    [-50n, 2, 45.05, 2, -2253n],
    [1n, 2, 45.04, 2, 45n],
    [1n, 2, 0.2845, 2, 0n],
    [12345n, 0, 0.2845, 2, 351215n],
    [1234567n, 3, 147.0961, 2, 18159999n],
    [0n, 2, 45.04, 2, 0n],
  ])('converts %s (exp %s) at %s to exp %s as %s', (minor, ex, rate, et, expected) => {
    expect(convertMinor(minor, ex, rate, et)).toBe(expected);
  });

  it('agrees with an independent quotient-and-remainder reference on 200 seeded cases', () => {
    // A small linear congruential generator keeps the cases reproducible.
    let state = 123456789n;
    const next = (bound: bigint): bigint => {
      state = (state * 6364136223846793005n + 1442695040888963407n) % 2n ** 64n;
      return (state >> 11n) % bound;
    };
    const exponents = [0, 2, 3];
    for (let i = 0; i < 200; i += 1) {
      const magnitude = next(10n ** 12n + 1n);
      const minor = next(2n) === 0n ? magnitude : -magnitude;
      const exponentX = exponents[Number(next(3n))] ?? 2;
      const exponentTarget = exponents[Number(next(3n))] ?? 2;
      const mantissa = next(10n ** 7n) + 1n;
      const scale = Number(next(7n));
      const rate = Number(`${mantissa.toString()}e-${String(scale)}`);

      let numerator = minor * mantissa;
      let denominator = 10n ** BigInt(scale);
      if (exponentTarget > exponentX) numerator *= 10n ** BigInt(exponentTarget - exponentX);
      if (exponentX > exponentTarget) denominator *= 10n ** BigInt(exponentX - exponentTarget);
      const negative = numerator < 0n;
      const absolute = negative ? -numerator : numerator;
      let quotient = absolute / denominator;
      if (2n * (absolute % denominator) >= denominator) quotient += 1n;
      const expected = negative ? -quotient : quotient;

      expect(convertMinor(minor, exponentX, rate, exponentTarget)).toBe(expected);
    }
  });
});

describe('float guard', () => {
  const FLOAT_TOKENS = ['toFixed', 'parseFloat', '/ 100', 'Math.round'];
  it.each(['src/domain/decimal.ts', 'src/domain/net-worth.ts'])(
    '%s contains no float arithmetic helper',
    (file) => {
      const source = readFileSync(fileURLToPath(new URL(`../../${file}`, import.meta.url)), 'utf8');
      for (const token of FLOAT_TOKENS) {
        expect(source.includes(token), `${file} contains ${token}`).toBe(false);
      }
    },
  );
});
