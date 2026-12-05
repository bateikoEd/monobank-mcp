import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseKyivInput } from '../../src/domain/dates.js';
import {
  cursorIso,
  EARLIEST_FROM_SECONDS,
  MAX_RANGE_SECONDS,
  planRange,
  type RangeErrorKind,
} from '../../src/domain/statement-range.js';
import type { StatementInputKind } from '../../src/errors.js';
import { STATEMENT_FLOOR } from '../../src/limits.js';

// 2028-01-01T00:00:00Z, as an integer literal so a bug in the clock helper cannot hide a bug here.
const FAR_NOW = 1830297600000;
// 2026-12-02T12:00:00Z, which is 14:00 in Kyiv (UTC+2 in December).
const DEC_NOW = 1796212800000;
const DEC_NOW_SECONDS = 1796212800;

function okPlan(from: string, to: string | undefined, nowMs: number) {
  const plan = planRange({ from, to }, nowMs);
  if (!plan.ok) throw new Error(`expected an ok plan, got ${plan.kind}`);
  return plan;
}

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

describe('boundaries', () => {
  // 2026-10-01T00:00:00Z and the instants 2,681,999 / 2,682,000 / 2,682,001 seconds later.
  it.each([
    ['2026-10-01T00:00:00Z', '2026-11-01T00:59:59Z', 2681999],
    ['2026-10-01T00:00:00Z', '2026-11-01T01:00:00Z', 2682000],
  ])('explicit instants %s .. %s span %i seconds and pass', (from, to, span) => {
    const plan = okPlan(from, to, FAR_NOW);
    expect(plan.toSeconds - plan.fromSeconds).toBe(span);
  });

  it('explicit instants 2,682,001 seconds apart are range-too-long with the requested seconds', () => {
    expect(
      planRange({ from: '2026-10-01T00:00:00Z', to: '2026-11-01T01:00:01Z' }, FAR_NOW),
    ).toEqual({
      ok: false,
      kind: 'range-too-long',
      requestedSeconds: 2682001,
    });
  });

  it.each([
    ['2026-10-01', '2026-10-31', 2681999],
    ['2026-12-01', '2026-12-31', 2678399],
    ['2026-03-01', '2026-03-31', 2674799],
    ['2026-02-01', '2026-02-28', 2419199],
    ['2027-10-01', '2027-10-31', 2681999],
  ])('date-only %s .. %s spans %i seconds and passes', (from, to, span) => {
    const plan = okPlan(from, to, FAR_NOW);
    expect(plan.toSeconds - plan.fromSeconds).toBe(span);
  });

  it('judges the length after clamping a future to to now', () => {
    expect(planRange({ from: '2026-10-25', to: '2027-01-30' }, DEC_NOW)).toEqual({
      ok: false,
      kind: 'range-too-long',
      requestedSeconds: 3337200,
    });
  });
});

describe('error kinds', () => {
  it.each([
    ['nonsense', undefined, 'bad-from'],
    ['2026-11-25', 'nonsense', 'bad-to'],
    ['nonsense', 'nonsense', 'bad-from'],
    ['2026-12-03', undefined, 'from-in-future'],
    ['2026-12-02T14:00:00', undefined, 'from-in-future'],
    ['2016-12-31', undefined, 'before-floor'],
    ['2017-01-01T00:00', '2017-01-01T00:00', 'from-not-before-to'],
  ])('from %s to %s is %s', (from, to, kind) => {
    expect(planRange({ from, to }, DEC_NOW)).toEqual({ ok: false, kind });
  });

  it.each<[string, string, RangeErrorKind]>([
    ['2026-02-30T00:00:00Z', '2026-03-15', 'bad-from'],
    ['2026-02-20', '2026-02-30T00:00:00+02:00', 'bad-to'],
    ['2026-04-20', '2026-04-31T10:00Z', 'bad-to'],
    ['2026-01-01T24:00:00Z', '2026-01-20', 'bad-from'],
  ])('rejects the impossible ISO instant in from %s to %s as %s (F1)', (from, to, kind) => {
    expect(planRange({ from, to }, DEC_NOW)).toEqual({ ok: false, kind });
  });

  it('checks a future from before a reversed range, and a reversed range before the length', () => {
    expect(planRange({ from: '2026-12-05', to: '2026-12-01' }, DEC_NOW)).toEqual({
      ok: false,
      kind: 'from-in-future',
    });
    expect(planRange({ from: '2026-11-20', to: '2026-11-10' }, DEC_NOW)).toEqual({
      ok: false,
      kind: 'from-not-before-to',
    });
  });

  it('an omitted to means now and is open-ended', () => {
    const plan = okPlan('2026-11-25', undefined, DEC_NOW);
    expect(plan.openEnded).toBe(true);
    expect(plan.toClamped).toBe(false);
    expect(plan.toSeconds).toBe(DEC_NOW_SECONDS);
  });
});

describe('unix seconds and cursor', () => {
  it('accepts 10 digit Unix seconds, trimmed, for from and to', () => {
    const plan = okPlan('1793484000', ' 1794779999 ', FAR_NOW);
    expect(plan.fromSeconds).toBe(1793484000);
    expect(plan.toSeconds).toBe(1794779999);
    expect(plan.rules).toEqual([
      { edge: 'from', rule: 'exact' },
      { edge: 'to', rule: 'exact' },
    ]);
  });

  it.each(['12345678', '12345678901'])('rejects %s (not 9 to 10 digits)', (value) => {
    expect(planRange({ from: value }, FAR_NOW)).toEqual({ ok: false, kind: 'bad-from' });
  });

  it('round trips the cursor: the ISO Z form parses to the same second as the digits', () => {
    const s = 1794700000;
    const iso = cursorIso(s);
    expect(iso.endsWith('Z')).toBe(true);
    for (const to of [iso, String(s)]) {
      const plan = okPlan('1793484000', to, FAR_NOW);
      expect(plan.toSeconds).toBe(s);
      expect(plan.openEnded).toBe(false);
      expect(plan.toClamped).toBe(false);
    }
  });
});

describe('clamping and open ranges', () => {
  it('clamps a future to to now and marks it', () => {
    const plan = okPlan('2026-12-01', '2027-01-01', DEC_NOW);
    expect(plan.toClamped).toBe(true);
    expect(plan.openEnded).toBe(true);
    expect(plan.toSeconds).toBe(DEC_NOW_SECONDS);
  });

  it('does not clamp a to equal to the now second', () => {
    const plan = okPlan('2026-12-01', String(DEC_NOW_SECONDS), DEC_NOW);
    expect(plan.toClamped).toBe(false);
    expect(plan.openEnded).toBe(false);
    expect(plan.toSeconds).toBe(DEC_NOW_SECONDS);
  });

  it('floors a clock with milliseconds to whole seconds', () => {
    const plan = okPlan('2026-12-01', undefined, DEC_NOW + 999);
    expect(plan.toSeconds).toBe(DEC_NOW_SECONDS);
  });
});

describe('local-time rules', () => {
  it('reports a gap for a from in the spring-forward hour', () => {
    const plan = okPlan('2026-03-29T03:30', '2026-04-05', FAR_NOW);
    expect(plan.rules[0]).toEqual({ edge: 'from', rule: 'gap' });
  });

  it('reports an overlap for a to in the fall-back hour', () => {
    const plan = okPlan('2026-10-20', '2026-10-25T03:30', FAR_NOW);
    expect(plan.rules[1]).toEqual({ edge: 'to', rule: 'overlap' });
  });

  it('reports exact for plain dates', () => {
    const plan = okPlan('2026-11-01', '2026-11-05', FAR_NOW);
    expect(plan.rules).toEqual([
      { edge: 'from', rule: 'exact' },
      { edge: 'to', rule: 'exact' },
    ]);
  });
});

describe('data and purity', () => {
  it('the floor date parses to the floor seconds', () => {
    const parsed = parseKyivInput(STATEMENT_FLOOR.kyivDate, 'from');
    expect(parsed.ok && parsed.seconds).toBe(EARLIEST_FROM_SECONDS);
  });

  it('every range error kind is a statement input kind (compile-time)', () => {
    const kinds: RangeErrorKind[] = [
      'bad-from',
      'bad-to',
      'from-in-future',
      'from-not-before-to',
      'before-floor',
      'range-too-long',
    ];
    const widened: StatementInputKind[] = kinds;
    expect(widened).toHaveLength(6);
  });

  it('the source reads no clock, no host time zone, no environment and no SDK or client', () => {
    const text = readFileSync(
      fileURLToPath(new URL('../../src/domain/statement-range.ts', import.meta.url)),
      'utf8',
    );
    for (const banned of [
      'Date.now',
      '.getHours(',
      '.getDate(',
      'toLocale',
      'getTimezoneOffset',
      'process.env',
      '@modelcontextprotocol',
      '/monobank/',
    ]) {
      expect(text, banned).not.toContain(banned);
    }
  });
});
