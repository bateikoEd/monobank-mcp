// Pure: the clock is a parameter. Every check here runs before the cache, the limiter and the
// network exist (D-07), so an invalid range cannot spend the one-per-60-seconds statement slot.
import { DOCUMENTED_LIMITS, STATEMENT_FLOOR } from '../limits.js';
import { formatUtcIso, parseKyivInput, type LocalRule } from './dates.js';

// 31 days + 1 hour, from the Monobank OpenAPI document; the value lives in limits.ts as data.
export const MAX_RANGE_SECONDS: number = DOCUMENTED_LIMITS.statement.maxRangeSeconds;
// 2017-01-01T00:00:00+02:00 (Kyiv), kept as data next to the documented limits.
export const EARLIEST_FROM_SECONDS: number = STATEMENT_FLOOR.epochSeconds;

export type RangeErrorKind =
  | 'bad-from'
  | 'bad-to'
  | 'from-in-future'
  | 'from-not-before-to'
  | 'before-floor'
  | 'range-too-long';

export type RangePlan =
  | {
      readonly ok: true;
      readonly fromSeconds: number;
      readonly toSeconds: number;
      // true when `to` was omitted or was in the future and was replaced by "now": the cache key
      // must then use the 'now' sentinel, not toSeconds (F3).
      readonly openEnded: boolean;
      readonly toClamped: boolean;
      readonly rules: readonly { readonly edge: 'from' | 'to'; readonly rule: LocalRule }[];
    }
  | { readonly ok: false; readonly kind: RangeErrorKind; readonly requestedSeconds?: number };

// Unix seconds as a bare integer string: the form `nextTo` can also take (F5).
const UNIX_SECONDS = /^\d{9,10}$/;

function parseEdge(
  text: string,
  edge: 'from' | 'to',
):
  | { readonly ok: true; readonly seconds: number; readonly rule: LocalRule }
  | { readonly ok: false } {
  const t = text.trim();
  if (UNIX_SECONDS.test(t)) return { ok: true, seconds: Number(t), rule: 'exact' };
  return parseKyivInput(t, edge);
}

export function planRange(
  input: { from: string; to?: string | undefined },
  nowMs: number,
): RangePlan {
  const nowSeconds = Math.floor(nowMs / 1000);
  const from = parseEdge(input.from, 'from');
  if (!from.ok) return { ok: false, kind: 'bad-from' };
  const rules: { edge: 'from' | 'to'; rule: LocalRule }[] = [{ edge: 'from', rule: from.rule }];
  let toSeconds = nowSeconds;
  let openEnded = true;
  let toClamped = false;
  if (input.to !== undefined) {
    const to = parseEdge(input.to, 'to');
    if (!to.ok) return { ok: false, kind: 'bad-to' };
    rules.push({ edge: 'to', rule: to.rule });
    if (to.seconds <= nowSeconds) {
      toSeconds = to.seconds;
      openEnded = false;
    } else {
      toClamped = true; // explicit future `to`: clamped to now
    }
  }
  // Order matters: every check below is pure and runs before the cache, the limiter and the network.
  if (from.seconds >= nowSeconds) return { ok: false, kind: 'from-in-future' };
  if (from.seconds < EARLIEST_FROM_SECONDS) return { ok: false, kind: 'before-floor' };
  if (from.seconds >= toSeconds) return { ok: false, kind: 'from-not-before-to' };
  const requested = toSeconds - from.seconds;
  if (requested > MAX_RANGE_SECONDS)
    return { ok: false, kind: 'range-too-long', requestedSeconds: requested };
  return { ok: true, fromSeconds: from.seconds, toSeconds, openEnded, toClamped, rules };
}

// '2026-11-20T09:15:42Z': whole-second UTC instant that parses back to the same second.
export const cursorIso = (seconds: number): string => formatUtcIso(seconds * 1000);
