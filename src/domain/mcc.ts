// Pure MCC lookup (D-06): no I/O, no SDK, no process.env. Never throws and never echoes raw input.
// MCC_RANGES stays exported from the data file and is unused in Phase 2 (locked resolution 5).
import { MCC_DESCRIPTIONS } from '../data/mcc.js';

const UNKNOWN = 'MCC unknown';

function normalize(code: unknown): string | undefined {
  if (typeof code === 'number') {
    if (!Number.isSafeInteger(code) || code < 0 || code > 9999) return undefined;
    return String(code).padStart(4, '0');
  }
  if (typeof code === 'string') {
    const trimmed = code.trim();
    if (!/^[0-9]{1,4}$/.test(trimmed)) return undefined;
    return trimmed.padStart(4, '0');
  }
  return undefined;
}

/** Describe a merchant category code: description, 'MCC 5815' when unlisted, 'MCC unknown' for junk. */
export function describeMcc(code: string | number): string {
  const key = normalize(code);
  if (key === undefined) return UNKNOWN;
  return MCC_DESCRIPTIONS.get(key) ?? `MCC ${key}`;
}
