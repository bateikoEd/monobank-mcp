import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { formatAmount, formatMinor } from '../../src/domain/money.js';

describe('formatMinor', () => {
  it.each<[bigint | number, number, string]>([
    [123456, 2, '1234.56'],
    [5, 2, '0.05'],
    [-5, 2, '-0.05'],
    [0, 2, '0.00'],
    [-0, 2, '0.00'],
    [1234, 0, '1234'],
    [-1234, 0, '-1234'],
    [0, 0, '0'],
    [1234567, 3, '1234.567'],
    [5, 3, '0.005'],
    [-5, 3, '-0.005'],
    [1000, 3, '1.000'],
    [Number.MAX_SAFE_INTEGER, 2, '90071992547409.91'],
    [-12345678901234567890n, 2, '-123456789012345678.90'],
  ])('formats %s at exponent %s as %s', (minor, exponent, expected) => {
    expect(formatMinor(minor, exponent)).toBe(expected);
  });

  it.each<[number, number]>([
    [1.5, 2],
    [2 ** 53, 2],
    [Number.NaN, 2],
    [Number.POSITIVE_INFINITY, 2],
    [1, 7],
    [1, -1],
    [1, 1.5],
  ])('throws RangeError for (%s, %s)', (minor, exponent) => {
    expect(() => formatMinor(minor, exponent)).toThrow(RangeError);
  });
});

describe('formatAmount', () => {
  it.each<[bigint | number, number, string]>([
    [1234567, 980, '12345.67 (minor 1234567)'],
    [1234, 392, '1234 (minor 1234)'],
    [1234567, 414, '1234.567 (minor 1234567)'],
    [0, 980, '0.00 (minor 0)'],
  ])('formats %s of code %s as %s', (minor, code, expected) => {
    expect(formatAmount(minor, code)).toBe(expected);
  });

  it.each<[bigint | number, number, string]>([
    [2500, 975, 'minor 2500 (unknown minor-unit exponent)'],
    [42, 999, 'minor 42 (unknown minor-unit exponent)'],
    [1000, 123, 'minor 1000 (unknown minor-unit exponent)'],
  ])('shows minor units only for %s of null-exponent code %s', (minor, code, expected) => {
    expect(formatAmount(minor, code)).toBe(expected);
  });

  it('keeps the sign of a negative bigint in both parts', () => {
    expect(formatAmount(-749950n, 980)).toBe('-7499.50 (minor -749950)');
    expect(formatAmount(-12345678901234567890n, 980)).toBe(
      '-123456789012345678.90 (minor -12345678901234567890)',
    );
    expect(formatAmount(-5n, 123)).toBe('minor -5 (unknown minor-unit exponent)');
  });
});

describe('float guard', () => {
  const FORBIDDEN_TOKENS = ['toFixed', 'parseFloat', '/ 100', 'Math.round'] as const;

  it.each(['../../src/domain/money.ts', '../../src/domain/client-info.ts'])(
    'keeps float formatting, float parsing, division by 100 and rounding out of %s',
    (relative) => {
      const source = readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
      for (const token of FORBIDDEN_TOKENS) {
        expect(source.includes(token), `${relative} contains ${token}`).toBe(false);
      }
    },
  );
});
