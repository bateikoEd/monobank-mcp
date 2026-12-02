// D-17, T-03-05, SEC-03: untrusted upstream text (jar titles and descriptions, account types, and
// Phase 4 statement descriptions, comments and counterparty names) is cleaned before it reaches the
// model. Statement text and Phase 3 jar text share this one function.
const STRIP = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu;

// D-18: characters that render blank but fall outside the categories above: combining grapheme
// joiner (U+034F), Hangul fillers (U+115F, U+1160, U+3164, U+FFA0), Khmer inherent vowels (U+17B4,
// U+17B5) and braille blank (U+2800).
const FILLERS = /\u034F|\u115F|\u1160|\u17B4|\u17B5|\u2800|\u3164|\uFFA0/gu;

/**
 * NFC-normalise, replace control, format (bidi, zero-width, tag), private-use, surrogate and
 * line/paragraph-separator characters and the invisible fillers with a space, collapse whitespace,
 * trim, and cap at `max` code points (a cut string ends with an ellipsis within the cap; no
 * surrogate pair is split).
 */
export function sanitizeText(input: string, max = 80): string {
  const cleaned = input
    .normalize('NFC')
    .replace(STRIP, ' ')
    .replace(FILLERS, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  const chars = Array.from(cleaned);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : cleaned;
}
