import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildFormatter,
  endOfKyivDay,
  formatKyivDate,
  formatKyivIso,
  formatUtcIso,
  kyivFields,
  kyivLocalToInstant,
  kyivOffsetSeconds,
  parseKyivInput,
  startOfKyivDay,
  type LocalRule,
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

interface Row {
  readonly input: string;
  readonly edge: 'from' | 'to';
  readonly utc: string;
  readonly kyiv: string;
  readonly rule: LocalRule;
}

const row = (
  input: string,
  edge: 'from' | 'to',
  utc: string,
  kyiv: string,
  rule: LocalRule,
): Row => ({ input, edge, utc, kyiv, rule });

describe('worked tables', () => {
  it.each<Row>([
    row('2026-03-29', 'from', '2026-03-28T22:00:00Z', '2026-03-29T00:00:00+02:00', 'exact'),
    row('2026-03-29', 'to', '2026-03-29T20:59:59Z', '2026-03-29T23:59:59+03:00', 'exact'),
    row(
      '2026-03-29T02:59:59',
      'from',
      '2026-03-29T00:59:59Z',
      '2026-03-29T02:59:59+02:00',
      'exact',
    ),
    row('2026-03-29T03:00', 'from', '2026-03-29T01:00:00Z', '2026-03-29T04:00:00+03:00', 'gap'),
    row('2026-03-29T03:30', 'from', '2026-03-29T01:00:00Z', '2026-03-29T04:00:00+03:00', 'gap'),
    row('2026-03-29T03:59:59', 'from', '2026-03-29T01:00:00Z', '2026-03-29T04:00:00+03:00', 'gap'),
    row('2026-03-29T04:00', 'from', '2026-03-29T01:00:00Z', '2026-03-29T04:00:00+03:00', 'exact'),
    row('2026-10-25', 'from', '2026-10-24T21:00:00Z', '2026-10-25T00:00:00+03:00', 'exact'),
    row('2026-10-25', 'to', '2026-10-25T21:59:59Z', '2026-10-25T23:59:59+02:00', 'exact'),
    row(
      '2026-10-25T02:59:59',
      'from',
      '2026-10-24T23:59:59Z',
      '2026-10-25T02:59:59+03:00',
      'exact',
    ),
    row('2026-10-25T03:00', 'from', '2026-10-25T00:00:00Z', '2026-10-25T03:00:00+03:00', 'overlap'),
    row('2026-10-25T03:30', 'from', '2026-10-25T00:30:00Z', '2026-10-25T03:30:00+03:00', 'overlap'),
    row(
      '2026-10-25T03:59:59',
      'from',
      '2026-10-25T00:59:59Z',
      '2026-10-25T03:59:59+03:00',
      'overlap',
    ),
    row('2026-10-25T04:00', 'from', '2026-10-25T02:00:00Z', '2026-10-25T04:00:00+02:00', 'exact'),
    row('2027-03-28T03:30', 'from', '2027-03-28T01:00:00Z', '2027-03-28T04:00:00+03:00', 'gap'),
    row('2027-03-28', 'from', '2027-03-27T22:00:00Z', '2027-03-28T00:00:00+02:00', 'exact'),
    row('2027-03-28', 'to', '2027-03-28T20:59:59Z', '2027-03-28T23:59:59+03:00', 'exact'),
    row('2027-10-31T03:30', 'from', '2027-10-31T00:30:00Z', '2027-10-31T03:30:00+03:00', 'overlap'),
    row('2027-10-31', 'from', '2027-10-30T21:00:00Z', '2027-10-31T00:00:00+03:00', 'exact'),
    row('2027-10-31', 'to', '2027-10-31T21:59:59Z', '2027-10-31T23:59:59+02:00', 'exact'),
    row('2026-01-15T12:00', 'from', '2026-01-15T10:00:00Z', '2026-01-15T12:00:00+02:00', 'exact'),
    row('2026-07-15T12:00', 'from', '2026-07-15T09:00:00Z', '2026-07-15T12:00:00+03:00', 'exact'),
    row(
      '2026-07-15T09:00:00Z',
      'from',
      '2026-07-15T09:00:00Z',
      '2026-07-15T12:00:00+03:00',
      'exact',
    ),
    row(
      '2026-07-15T12:00:00+03:00',
      'to',
      '2026-07-15T09:00:00Z',
      '2026-07-15T12:00:00+03:00',
      'exact',
    ),
    row(
      '2026-07-15T12:00:00.5+03:00',
      'from',
      '2026-07-15T09:00:00Z',
      '2026-07-15T12:00:00+03:00',
      'exact',
    ),
    row('2028-02-29', 'from', '2028-02-28T22:00:00Z', '2028-02-29T00:00:00+02:00', 'exact'),
    row('2017-01-01', 'from', '2016-12-31T22:00:00Z', '2017-01-01T00:00:00+02:00', 'exact'),
  ])('$input ($edge) -> $utc, $kyiv, $rule', ({ input, edge, utc, kyiv, rule }) => {
    const r = parseKyivInput(input, edge);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(formatUtcIso(r.seconds * 1000)).toBe(utc);
    expect(formatKyivIso(r.seconds * 1000)).toBe(kyiv);
    expect(r.rule).toBe(rule);
  });

  it('floors the 2017 floor date to the known epoch second', () => {
    expect(parseKyivInput('2017-01-01', 'from')).toEqual({
      ok: true,
      seconds: 1483221600,
      rule: 'exact',
    });
  });

  it('accepts spaces around a valid value', () => {
    expect(parseKyivInput('  2026-07-15T12:00  ', 'from')).toEqual(
      parseKyivInput('2026-07-15T12:00', 'from'),
    );
    expect(parseKyivInput(' 2026-07-15 ', 'to')).toEqual(parseKyivInput('2026-07-15', 'to'));
  });
});

describe('utc to kyiv', () => {
  it.each<[string, string]>([
    ['2026-03-28T21:59:59Z', '2026-03-28T23:59:59+02:00'],
    ['2026-10-25T00:59:59Z', '2026-10-25T03:59:59+03:00'],
    ['2026-10-25T01:00:00Z', '2026-10-25T03:00:00+02:00'],
    ['2027-10-31T00:00:00Z', '2027-10-31T03:00:00+03:00'],
    ['2027-10-31T01:00:00Z', '2027-10-31T03:00:00+02:00'],
  ])('%s prints as %s', (utc, kyiv) => {
    expect(formatKyivIso(Date.parse(utc))).toBe(kyiv);
    expect(formatUtcIso(Date.parse(utc))).toBe(utc);
  });
});

describe('rejected input', () => {
  it.each([
    '2026-02-30',
    '2026-13-01',
    '2026-01-01T24:00',
    '2026-01-01 10:00',
    '01/02/2026',
    '',
    '2027-02-29',
    '2026-01-01T10:60',
    '2026-1-01',
  ])('rejects %j for both edges', (input) => {
    expect(parseKyivInput(input, 'from')).toEqual({ ok: false });
    expect(parseKyivInput(input, 'to')).toEqual({ ok: false });
  });
});

describe('rejected ISO instants (T-04-02, F1)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    '2026-02-30T00:00:00Z',
    '2026-02-30T00:00:00+02:00',
    '2026-04-31T10:00Z',
    '2026-01-01T24:00:00Z',
    '2027-02-29T12:00:00Z',
  ])('rejects %j for both edges without calling Date.parse', (input) => {
    const parse = vi.spyOn(Date, 'parse');
    expect(parseKyivInput(input, 'from')).toEqual({ ok: false });
    expect(parseKyivInput(input, 'to')).toEqual({ ok: false });
    expect(parse).not.toHaveBeenCalled();
  });
});

describe('valid ISO instants still parse (F1 regression)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['2028-02-29T12:00:00Z', 1835438400],
    ['2024-02-29T23:59:59+02:00', 1709243999],
    ['2026-12-31T23:59:59Z', 1798761599],
  ])('%s parses to %i with one Date.parse call', (input, seconds) => {
    const parse = vi.spyOn(Date, 'parse');
    expect(parseKyivInput(input, 'from')).toEqual({ ok: true, seconds, rule: 'exact' });
    expect(parse).toHaveBeenCalledTimes(1);
  });
});

describe('transition windows', () => {
  const transitions: readonly [string, number, number][] = [
    ['2026-03-29T01:00:00Z', 7200, 10800],
    ['2026-10-25T01:00:00Z', 10800, 7200],
    ['2027-03-28T01:00:00Z', 7200, 10800],
    ['2027-10-31T01:00:00Z', 10800, 7200],
  ];
  const HOUR = 3_600_000;
  const MINUTE = 60_000;

  it.each(transitions)(
    'every minute within 3 hours of %s round-trips through Kyiv wall time',
    (iso, oldOffset, newOffset) => {
      const transition = Date.parse(iso);
      let checked = 0;
      for (let t = transition - 3 * HOUR; t <= transition + 3 * HOUR; t += MINUTE) {
        const back = kyivLocalToInstant(kyivFields(t));
        expect(back.rule).not.toBe('gap');
        if (back.rule === 'exact') expect(back.epochMs).toBe(t);
        else expect([t, t - HOUR]).toContain(back.epochMs);
        expect(formatKyivIso(back.epochMs).slice(0, 19)).toBe(formatKyivIso(t).slice(0, 19));
        expect([7200, 10800]).toContain(kyivOffsetSeconds(t));
        expect(kyivOffsetSeconds(t)).toBe(t < transition ? oldOffset : newOffset);
        checked += 1;
      }
      expect(checked).toBe(361);
    },
  );

  it('covers 1,444 instants across the four transitions', () => {
    expect(transitions.length * 361).toBe(1444);
  });

  it('switches the offset exactly at the transition second', () => {
    for (const [iso, oldOffset, newOffset] of transitions) {
      const transition = Date.parse(iso);
      expect(kyivOffsetSeconds(transition - 1000)).toBe(oldOffset);
      expect(kyivOffsetSeconds(transition)).toBe(newOffset);
    }
  });
});

describe('day lengths', () => {
  it.each<[number, number, number, number]>([
    [2026, 3, 29, 23],
    [2027, 3, 28, 23],
    [2026, 10, 25, 25],
    [2027, 10, 31, 25],
    [2026, 7, 15, 24],
    [2026, 12, 2, 24],
  ])('%s-%s-%s is %s hours long', (y, mo, d, hours) => {
    const start = startOfKyivDay(y, mo, d).epochMs;
    const end = endOfKyivDay(y, mo, d).epochMs;
    expect(end - start + 1000).toBe(hours * 3_600_000);
  });
});

describe('formatKyivDate', () => {
  it.each<[string, string]>([
    ['2026-12-01T22:30:00Z', '2026-12-02'],
    ['2026-12-01T21:59:59Z', '2026-12-01'],
    ['2026-07-14T21:00:00Z', '2026-07-15'],
    ['2026-07-14T20:59:59Z', '2026-07-14'],
  ])('%s is the Kyiv date %s', (utc, date) => {
    expect(formatKyivDate(Date.parse(utc))).toBe(date);
  });
});

describe('zone fallback', () => {
  it('falls back to the Europe/Kiev alias when the first name is unknown', () => {
    const fmt = buildFormatter(['Not/AZone', 'Europe/Kiev']);
    const hour = fmt
      .formatToParts(new Date(Date.parse('2026-07-15T09:00:00Z')))
      .find((p) => p.type === 'hour');
    expect(hour?.value).toBe('12');
  });

  it('throws RangeError when no candidate is accepted', () => {
    expect(() => buildFormatter(['Not/AZone'])).toThrow(RangeError);
  });
});

describe('source guard', () => {
  const text = readFileSync(
    fileURLToPath(new URL('../../src/domain/dates.ts', import.meta.url)),
    'utf8',
  );

  it.each([
    '.getHours(',
    '.getMinutes(',
    '.getDate(',
    '.getDay(',
    '.getMonth(',
    '.getFullYear(',
    'getTimezoneOffset',
    'toLocale',
    'process.env',
    '@modelcontextprotocol',
  ])('does not contain %s', (token) => {
    expect(text).not.toContain(token);
  });

  it('does not use the multi-argument local Date constructor', () => {
    expect(text).not.toMatch(/new Date\(\s*\w+\s*,/);
  });
});
