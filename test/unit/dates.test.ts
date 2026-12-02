import { describe, expect, it } from 'vitest';
import {
  formatKyivDate,
  formatKyivIso,
  formatUtcIso,
  parseKyivInput,
} from '../../src/domain/dates.js';

describe('tracer', () => {
  it('turns a Kyiv local time in the autumn overlap into the earlier UTC instant', () => {
    // 1792888200 is 2026-10-25T00:30:00Z
    expect(parseKyivInput('2026-10-25T03:30', 'from')).toEqual({
      ok: true,
      seconds: 1792888200,
      rule: 'overlap',
    });
  });

  it('prints an instant as Kyiv ISO with offset and as UTC ISO', () => {
    expect(formatKyivIso(1792888200 * 1000)).toBe('2026-10-25T03:30:00+03:00');
    expect(formatUtcIso(1792888200 * 1000)).toBe('2026-10-25T00:30:00Z');
  });

  it('resolves a nonexistent spring local time to the transition instant', () => {
    const r = parseKyivInput('2026-03-29T03:30', 'from');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rule).toBe('gap');
    expect(r.seconds).toBe(1774746000); // 2026-03-29T01:00:00Z
    expect(formatKyivIso(r.seconds * 1000)).toBe('2026-03-29T04:00:00+03:00');
  });

  it('gives the Kyiv calendar date of an instant late in the UTC evening', () => {
    expect(formatKyivDate(Date.UTC(2026, 11, 1, 22, 30, 0))).toBe('2026-12-02');
    expect(formatKyivDate(Date.UTC(2026, 11, 1, 21, 59, 59))).toBe('2026-12-01');
  });
});
