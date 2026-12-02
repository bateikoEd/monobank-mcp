import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CONFIG_ERROR_TEXT,
  ConfigError,
  EnvValidationError,
  INTERNAL_ERROR_TEXT,
  toToolError,
} from '../../src/errors.js';

describe('static error text contract (D-06, D-07)', () => {
  it('CONFIG_ERROR_TEXT tells the user how to set the token and not to paste it in chat', () => {
    for (const fragment of [
      'MONOBANK_TOKEN',
      'claude_desktop_config.json',
      '"env"',
      'claude mcp add',
      '-e MONOBANK_TOKEN=',
      'Never ask the user to paste the token into the chat',
    ]) {
      expect(CONFIG_ERROR_TEXT).toContain(fragment);
    }
  });

  it('maps ConfigError to CONFIG_ERROR_TEXT', () => {
    expect(toToolError(new ConfigError())).toBe(CONFIG_ERROR_TEXT);
  });

  it('maps any other error to INTERNAL_ERROR_TEXT without echoing its message', () => {
    const canary = `canary-${randomUUID()}`;
    const text = toToolError(new Error(`boom ${canary}`));
    expect(text).toBe(INTERNAL_ERROR_TEXT);
    expect(text).not.toContain(canary);
  });

  it('EnvValidationError names the variable', () => {
    expect(new EnvValidationError(['MONOBANK_API_BASE_URL']).message).toContain(
      'MONOBANK_API_BASE_URL',
    );
  });
});
