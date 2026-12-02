import { describe, expect, it } from 'vitest';
import {
  EARLIEST_FROM_SECONDS,
  MAX_RANGE_SECONDS,
  planRange,
} from '../../src/domain/statement-range.js';

// 2028-01-01T00:00:00Z, as an integer literal so a bug in the clock helper cannot hide a bug here.
const FAR_NOW = 1830297600000;

describe('tracer', () => {
  it('constants come from the shared limits data', () => {
    expect(MAX_RANGE_SECONDS).toBe(2682000);
    expect(EARLIEST_FROM_SECONDS).toBe(1483221600);
  });

  it('October 1 to November 1 00:00 Kyiv is exactly 31 days and 1 hour and passes', () => {
    const plan = planRange({ from: '2026-10-01', to: '2026-11-01T00:00' }, FAR_NOW);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.toSeconds - plan.fromSeconds).toBe(2682000);
    expect(plan.openEnded).toBe(false);
    expect(plan.toClamped).toBe(false);
  });

  it('October 1 to the end of November 1 is one day too long', () => {
    expect(planRange({ from: '2026-10-01', to: '2026-11-01' }, FAR_NOW)).toEqual({
      ok: false,
      kind: 'range-too-long',
      requestedSeconds: 2768399,
    });
  });
});
