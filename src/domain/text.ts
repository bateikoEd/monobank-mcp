// D-17, T-03-05: untrusted upstream text (jar titles and descriptions, account types) is cleaned
// before it reaches the model. Reused by Phase 4 for statement text (SEC-03).
const STRIP = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu;

/**
 * NFC-normalise, replace control, format (bidi, zero-width, tag), private-use, surrogate and
 * line/paragraph-separator characters with a space, collapse whitespace, trim, and cap at `max`
 * code points (a cut string ends with an ellipsis within the cap; no surrogate pair is split).
 */
export function sanitizeText(input: string, max = 80): string {
  const cleaned = input.normalize('NFC').replace(STRIP, ' ').replace(/\s+/gu, ' ').trim();
  const chars = Array.from(cleaned);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : cleaned;
}
