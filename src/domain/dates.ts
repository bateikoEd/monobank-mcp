// src/domain/dates.ts. Pure: no I/O, no SDK, no env, no dependency.
// Intl.DateTimeFormat is the only time-zone engine. The host's local time zone is never used.

export const KYIV_ZONE_CANDIDATES: readonly string[] = ['Europe/Kyiv', 'Europe/Kiev'];

/** Exported for tests: the first zone name this runtime accepts. Throws RangeError when none is known. */
export function buildFormatter(
  candidates: readonly string[] = KYIV_ZONE_CANDIDATES,
): Intl.DateTimeFormat {
  for (const timeZone of candidates) {
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23', // never "24:00"
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      // RangeError for an unknown zone name: try the alias.
    }
  }
  throw new RangeError('this runtime has no Europe/Kyiv time zone data');
}

// Lazy on purpose: a runtime without time-zone data must break get_statement only, never the import
// (and so never server start-up). The constructor is the expensive part, so the instance is kept.
let formatter: Intl.DateTimeFormat | undefined;
function getFormatter(): Intl.DateTimeFormat {
  formatter ??= buildFormatter();
  return formatter;
}

export interface LocalFields {
  readonly y: number;
  readonly mo: number;
  readonly d: number;
  readonly h: number;
  readonly mi: number;
  readonly s: number;
}

export function kyivFields(epochMs: number): LocalFields {
  const out: Record<string, number> = {};
  for (const part of getFormatter().formatToParts(new Date(epochMs))) {
    if (part.type !== 'literal') out[part.type] = Number(part.value);
  }
  return {
    y: out.year ?? NaN,
    mo: out.month ?? NaN,
    d: out.day ?? NaN,
    h: out.hour ?? NaN,
    mi: out.minute ?? NaN,
    s: out.second ?? NaN,
  };
}

/** Seconds east of UTC at a whole-second instant: 7200 in winter, 10800 in summer. */
export function kyivOffsetSeconds(epochMs: number): number {
  const f = kyivFields(epochMs);
  const wallAsUtc = Date.UTC(f.y, f.mo - 1, f.d, f.h, f.mi, f.s);
  return Math.round((wallAsUtc - Math.floor(epochMs / 1000) * 1000) / 1000);
}

const same = (a: LocalFields, b: LocalFields): boolean =>
  a.y === b.y && a.mo === b.mo && a.d === b.d && a.h === b.h && a.mi === b.mi && a.s === b.s;

export type LocalRule = 'exact' | 'gap' | 'overlap';

/**
 * Kyiv wall-clock fields to a UTC instant in epoch ms.
 * 'gap' (spring-forward, the time does not exist): the first valid instant, i.e. the transition.
 * 'overlap' (autumn, the time happens twice): the earlier occurrence.
 */
export function kyivLocalToInstant(f: LocalFields): { epochMs: number; rule: LocalRule } {
  const naive = Date.UTC(f.y, f.mo - 1, f.d, f.h, f.mi, f.s);
  // The offsets a day before and a day after bracket any single transition.
  const before = kyivOffsetSeconds(naive - 86_400_000);
  const after = kyivOffsetSeconds(naive + 86_400_000);
  const matches = [...new Set([before, after])]
    .map((off) => naive - off * 1000)
    .filter((t) => same(kyivFields(t), f))
    .sort((a, b) => a - b);
  const earliest = matches[0];
  if (earliest !== undefined)
    return { epochMs: earliest, rule: matches.length === 2 ? 'overlap' : 'exact' };
  // Gap: the transition lies between (naive - after) and (naive - before). Binary search for the
  // first whole second whose offset is the new one.
  let lo = naive - Math.max(before, after) * 1000; // still on the old offset
  let hi = naive - Math.min(before, after) * 1000; // already on the new offset
  while (hi - lo > 1000) {
    const mid = lo + Math.floor((hi - lo) / 2000) * 1000;
    if (kyivOffsetSeconds(mid) === Math.min(before, after)) lo = mid;
    else hi = mid;
  }
  return { epochMs: hi, rule: 'gap' };
}

export function startOfKyivDay(
  y: number,
  mo: number,
  d: number,
): { epochMs: number; rule: LocalRule } {
  return kyivLocalToInstant({ y, mo, d, h: 0, mi: 0, s: 0 });
}

/** The last second of a Kyiv calendar day: the start of the next day minus one second. */
export function endOfKyivDay(
  y: number,
  mo: number,
  d: number,
): { epochMs: number; rule: LocalRule } {
  const next = new Date(Date.UTC(y, mo - 1, d + 1));
  const start = startOfKyivDay(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
  return { epochMs: start.epochMs - 1000, rule: start.rule };
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

/** "2026-10-25T03:30:00+03:00": Kyiv wall clock with its numeric offset. */
export function formatKyivIso(epochMs: number): string {
  const f = kyivFields(epochMs);
  const off = kyivOffsetSeconds(epochMs);
  const abs = Math.abs(off);
  const sign = off < 0 ? '-' : '+';
  return `${pad(f.y, 4)}-${pad(f.mo)}-${pad(f.d)}T${pad(f.h)}:${pad(f.mi)}:${pad(f.s)}${sign}${pad(Math.floor(abs / 3600))}:${pad(Math.floor((abs % 3600) / 60))}`;
}

/** "2026-10-25T00:30:00Z": whole-second UTC instant. */
export function formatUtcIso(epochMs: number): string {
  return new Date(epochMs).toISOString().replace('.000Z', 'Z');
}

/** "2026-12-02": the Kyiv calendar date of an instant (for "Today in Kyiv is ..." texts). */
export function formatKyivDate(epochMs: number): string {
  const f = kyivFields(epochMs);
  return `${pad(f.y, 4)}-${pad(f.mo)}-${pad(f.d)}`;
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const INSTANT =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function validCalendar(y: number, mo: number, d: number, h = 0, mi = 0, s = 0): boolean {
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59) return false;
  const probe = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

export type ParsedInstant =
  | { readonly ok: true; readonly seconds: number; readonly rule: LocalRule }
  | { readonly ok: false };

/** `edge`: a date-only value is the start of its Kyiv day for 'from' and its last second for 'to'. */
export function parseKyivInput(text: string, edge: 'from' | 'to'): ParsedInstant {
  const t = text.trim();
  let m = DATE_ONLY.exec(t);
  if (m !== null) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])] as const;
    if (!validCalendar(y, mo, d)) return { ok: false };
    const r = edge === 'from' ? startOfKyivDay(y, mo, d) : endOfKyivDay(y, mo, d);
    return { ok: true, seconds: r.epochMs / 1000, rule: r.rule };
  }
  m = LOCAL_DATETIME.exec(t);
  if (m !== null) {
    const [y, mo, d, h, mi] = [
      Number(m[1]),
      Number(m[2]),
      Number(m[3]),
      Number(m[4]),
      Number(m[5]),
    ] as const;
    const s = m[6] === undefined ? 0 : Number(m[6]);
    if (!validCalendar(y, mo, d, h, mi, s)) return { ok: false };
    const r = kyivLocalToInstant({ y, mo, d, h, mi, s });
    return { ok: true, seconds: r.epochMs / 1000, rule: r.rule };
  }
  m = INSTANT.exec(t);
  if (m !== null) {
    // The date and time are validated on their own fields before Date.parse, because Date.parse
    // rolls 02-30 and T24:00 into the next day (T-04-02, F1).
    const [y, mo, d, h, mi] = [
      Number(m[1]),
      Number(m[2]),
      Number(m[3]),
      Number(m[4]),
      Number(m[5]),
    ] as const;
    const s = m[6] === undefined ? 0 : Number(m[6]);
    if (!validCalendar(y, mo, d, h, mi, s)) return { ok: false };
    const ms = Date.parse(t);
    if (Number.isNaN(ms)) return { ok: false };
    return { ok: true, seconds: Math.floor(ms / 1000), rule: 'exact' };
  }
  return { ok: false };
}
