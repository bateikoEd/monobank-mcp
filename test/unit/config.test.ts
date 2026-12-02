import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { isAllowedBaseUrl, loadConfig } from '../../src/config.js';
import { EnvValidationError } from '../../src/errors.js';

const CANARY = `canary-${randomUUID()}`;

describe('loadConfig', () => {
  it('returns an unset, frozen config for an empty env', () => {
    const config = loadConfig({});
    expect(config.token).toBeUndefined();
    expect(config.apiBaseUrl).toBeUndefined();
    expect(Object.isFrozen(config)).toBe(true);
  });

  it.each([
    ['  abc  \n', 'abc'],
    ['"abc"', 'abc'],
    ["'abc'", 'abc'],
    [' "abc" ', 'abc'],
    ['"abc', '"abc'],
  ])('normalizes token %j to %j', (raw, expected) => {
    expect(loadConfig({ MONOBANK_TOKEN: raw }).token).toBe(expected);
  });

  it.each(['', '   ', '""', "''"])('treats token %j as not set', (raw) => {
    expect(loadConfig({ MONOBANK_TOKEN: raw }).token).toBeUndefined();
  });

  it('ignores unrelated env keys', () => {
    const config = loadConfig({ PATH: '/usr/bin', HOME: '/home/x' });
    expect(Object.keys(config).sort()).toEqual(['apiBaseUrl', 'token']);
  });

  it('never reveals the token through JSON.stringify or util.inspect', () => {
    const config = loadConfig({ MONOBANK_TOKEN: CANARY });
    expect(config.token).toBe(CANARY);
    const json = JSON.stringify(config);
    const inspected = inspect(config, { depth: 5 });
    expect(json).not.toContain(CANARY);
    expect(inspected).not.toContain(CANARY);
    expect(json).toContain('[REDACTED]');
    expect(inspected).toContain('[REDACTED]');
  });

  it('shows no token placeholder when the token is unset', () => {
    const json = JSON.stringify(loadConfig({}));
    expect(json).not.toContain('[REDACTED]');
  });

  it('accepts a valid MONOBANK_API_BASE_URL', () => {
    expect(loadConfig({ MONOBANK_API_BASE_URL: 'https://example.test/' }).apiBaseUrl).toBe(
      'https://example.test/',
    );
  });

  it('rejects an invalid MONOBANK_API_BASE_URL naming only the variable', () => {
    let caught: unknown;
    try {
      loadConfig({ MONOBANK_API_BASE_URL: 'not a url', MONOBANK_TOKEN: CANARY });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(EnvValidationError);
    const error = caught as EnvValidationError;
    expect(error.variables).toEqual(['MONOBANK_API_BASE_URL']);
    expect(error.message).toContain('MONOBANK_API_BASE_URL');
    expect(error.message).not.toContain('not a url');
    expect(error.message).not.toContain(CANARY);
  });
});

const ACCEPTED_URLS = [
  'https://api.monobank.ua',
  'HTTPS://example.test/',
  'https://example.test/prefix',
  'http://127.0.0.1:8080',
  'http://localhost:3000/x',
  'http://LOCALHOST',
  'http://[::1]:8080/x',
  'http://[0:0:0:0:0:0:0:1]/',
  'http://127.1',
  'http://0x7f.1',
];

const REJECTED_URLS = [
  'http://example.com',
  'file:///etc/passwd',
  'javascript:alert(1)',
  'data:text/plain,hi',
  'ftp://127.0.0.1',
  'not a url',
  '',
  'http://localhost.evil.com',
  'http://127.0.0.1.evil.com',
  'http://localhost@evil.com',
  'http://[::ffff:127.0.0.1]',
  'http://127.0.0.2',
  'http://user:pw@127.0.0.1:8080',
  'https://user@api.monobank.ua',
  'https://:pw@example.test',
  'ws://127.0.0.1',
];

function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (err) {
    return err;
  }
  return undefined;
}

describe('base url allow-list', () => {
  it.each(ACCEPTED_URLS)('accepts %j', (raw) => {
    expect(isAllowedBaseUrl(raw)).toBe(true);
    expect(loadConfig({ MONOBANK_API_BASE_URL: raw }).apiBaseUrl).toBe(raw);
  });

  it.each(REJECTED_URLS)('rejects %j naming only the variable', (raw) => {
    expect(isAllowedBaseUrl(raw)).toBe(false);
    const caught = catchError(() =>
      loadConfig({ MONOBANK_API_BASE_URL: raw, MONOBANK_TOKEN: CANARY }),
    );
    expect(caught).toBeInstanceOf(EnvValidationError);
    const error = caught as EnvValidationError;
    expect(error.variables).toEqual(['MONOBANK_API_BASE_URL']);
    expect(error.message).toContain('MONOBANK_API_BASE_URL');
    expect(error.message).not.toContain(CANARY);
    if (raw !== '') expect(error.message).not.toContain(raw);
  });
});

describe('token sanity', () => {
  it.each([
    ['a tab', 'abc\tdef'],
    ['an inner newline', 'abc\ndef'],
    ['an inner space', 'abc def'],
    ['NUL', 'abc\u0000def'],
    ['DEL', 'abc\u007fdef'],
    ['a quoted inner space', '"abc def"'],
  ])('rejects a token with %s naming only MONOBANK_TOKEN', (_label, raw) => {
    const caught = catchError(() => loadConfig({ MONOBANK_TOKEN: raw }));
    expect(caught).toBeInstanceOf(EnvValidationError);
    const error = caught as EnvValidationError;
    expect(error.variables).toEqual(['MONOBANK_TOKEN']);
    expect(error.message).toContain('MONOBANK_TOKEN');
    expect(error.message).not.toContain('abc');
  });

  it('still accepts an ordinary token', () => {
    expect(loadConfig({ MONOBANK_TOKEN: CANARY }).token).toBe(CANARY);
  });
});
