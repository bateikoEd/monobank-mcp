import { describe, expect, it } from 'vitest';
import { MCC_DESCRIPTIONS, MCC_RANGES } from '../../src/data/mcc.js';
import { describeMcc } from '../../src/domain/mcc.js';

describe('describeMcc', () => {
  it('describes listed codes given as string or number', () => {
    expect(describeMcc('5411')).toBe('Groceries and supermarkets');
    expect(describeMcc(5411)).toBe('Groceries and supermarkets');
    expect(describeMcc('5812')).toBe('Eating places and restaurants');
    expect(describeMcc(4829)).toBe('Wire transfers and money orders');
  });

  it('falls back to "MCC 1234" for codes outside the ISO list', () => {
    expect(describeMcc(5815)).toBe('MCC 5815');
    expect(describeMcc('5815')).toBe('MCC 5815');
    expect(describeMcc(3000)).toBe('MCC 3000');
  });

  it('zero-pads short codes', () => {
    expect(describeMcc(742)).toBe(describeMcc('0742'));
    expect(describeMcc(742)).toBe('Veterinary services');
    expect(describeMcc('1')).toBe('MCC 0001');
  });

  it('returns "MCC unknown" for junk without throwing', () => {
    const inputs: unknown[] = [
      'abc',
      NaN,
      -1,
      10000,
      1.5,
      '12345',
      '',
      '  ',
      '-5',
      '54 11',
      Infinity,
      null,
      undefined,
      {},
      '__proto__',
    ];
    for (const input of inputs) {
      expect(describeMcc(input as string)).toBe('MCC unknown');
    }
  });

  it('never echoes raw input', () => {
    expect(describeMcc('<script>')).toBe('MCC unknown');
  });

  it('loads the generated tables', () => {
    expect(MCC_DESCRIPTIONS.size).toBeGreaterThanOrEqual(200);
    expect(MCC_RANGES.length).toBeGreaterThan(0);
    for (const key of MCC_DESCRIPTIONS.keys()) expect(key).toMatch(/^\d{4}$/);
  });
});
