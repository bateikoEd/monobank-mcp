import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogger, createRedactor } from '../../src/logger.js';

const CANARY = `canary-${randomUUID()}`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createRedactor', () => {
  it('replaces every occurrence of the token', () => {
    const redact = createRedactor(CANARY);
    expect(redact(`one ${CANARY} two ${CANARY}`)).toBe('one [REDACTED] two [REDACTED]');
  });

  it('replaces a token with regex metacharacters literally and leaves near-matches alone', () => {
    const token = 'a.b*c+(d)';
    const redact = createRedactor(token);
    expect(redact(`x ${token} y`)).toBe('x [REDACTED] y');
    expect(redact('axb*c+(d) aab')).toBe('axb*c+(d) aab');
  });

  it.each([undefined, ''])('leaves text unchanged for token %j', (token) => {
    const text = 'plain text with X-Y and "quotes"';
    expect(createRedactor(token)(text)).toBe(text);
  });

  it.each([
    ['X-Token: abc123'],
    ['x-token=abc123'],
    ['{"X-Token":"abc123"}'],
    ["{ 'x-token': 'abc123' }"],
  ])('redacts the X-Token header value in %s even without a known token', (input) => {
    const out = createRedactor(undefined)(input);
    expect(out).not.toContain('abc123');
    expect(out).toContain('[REDACTED]');
  });

  it('keeps the header name and also redacts it with a known token configured', () => {
    const out = createRedactor(CANARY)(`X-Token: abc123 and ${CANARY}`);
    expect(out).not.toContain('abc123');
    expect(out).not.toContain(CANARY);
    expect(out.toLowerCase()).toContain('x-token');
  });
});

describe('createLogger', () => {
  it('writes one redacted line per call with the level name', () => {
    const lines: string[] = [];
    const logger = createLogger(CANARY, (line) => {
      lines.push(line);
    });
    logger.warn(`bad ${CANARY}`);
    expect(lines).toEqual(['[monobank-mcp] warn: bad [REDACTED]\n']);
    logger.info('hello');
    logger.error('oops');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe('[monobank-mcp] info: hello\n');
    expect(lines[2]).toBe('[monobank-mcp] error: oops\n');
  });

  it('writes to stderr only and never to stdout by default', () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    createLogger(undefined).error('x');
    expect(stderr).toHaveBeenCalledTimes(1);
    expect(stderr).toHaveBeenCalledWith('[monobank-mcp] error: x\n');
    expect(stdout).not.toHaveBeenCalled();
  });
});
