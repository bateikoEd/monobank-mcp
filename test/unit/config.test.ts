import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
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
