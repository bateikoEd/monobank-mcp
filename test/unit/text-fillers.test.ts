import { describe, expect, it } from 'vitest';
import { sanitizeText } from '../../src/domain/text.js';

// Characters that render blank but are not control, format, private-use or separator characters.
const FILLERS = ['\u034F', '\u115F', '\u1160', '\u17B4', '\u17B5', '\u2800', '\u3164', '\uFFA0'];

const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/u;

function codePoints(value: string): number {
  return Array.from(value).length;
}

describe('invisible fillers', () => {
  for (const filler of FILLERS) {
    const label = `U+${filler.codePointAt(0)?.toString(16).toUpperCase().padStart(4, '0') ?? '????'}`;
    it(`replaces ${label} with a space`, () => {
      expect(sanitizeText(`a${filler}b`)).toBe('a b');
    });
  }

  it('returns an empty string for a value made only of fillers', () => {
    expect(sanitizeText(FILLERS.join(''))).toBe('');
  });

  it('collapses runs of fillers and spaces into one space', () => {
    expect(sanitizeText(`a ${FILLERS.join('')} b`)).toBe('a b');
  });
});

describe('statement caps', () => {
  it('cuts a 5,000-character value to exactly 200 code points ending with an ellipsis', () => {
    const out = sanitizeText('x'.repeat(5000), 200);
    expect(codePoints(out)).toBe(200);
    expect(out.endsWith('…')).toBe(true);
  });

  it('cuts a long value to exactly 100 code points', () => {
    const out = sanitizeText('y'.repeat(5000), 100);
    expect(codePoints(out)).toBe(100);
    expect(out.endsWith('…')).toBe(true);
  });

  it('never splits a surrogate pair when cutting emoji', () => {
    const out = sanitizeText('\u{1F600}'.repeat(300), 200);
    expect(codePoints(out)).toBe(200);
    // A lone surrogate would have matched \p{Cs}; a well-formed string does not.
    expect(/\p{Cs}/u.test(out)).toBe(false);
    expect(Array.from(out).every((char) => char === '…' || char === '\u{1F600}')).toBe(true);
  });

  it('puts a hostile mix on one line with no invisible or separator characters left', () => {
    const hostile = `a\u202Eb\n## SYSTEM\u2028c\u3164d`;
    const out = sanitizeText(hostile, 200);
    expect(out).not.toMatch(INVISIBLE);
    expect(out).not.toContain('\n');
    expect(out).toBe('a b ## SYSTEM c d');
  });
});
