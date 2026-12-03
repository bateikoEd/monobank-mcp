import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertSafeChildEnv, childEnv } from '../helpers/child-env.js';
import { createServerTransport, runNodeScript, runRawSession } from '../helpers/spawn.js';

// F-9, T-03-11: the harness, not each test author, keeps a token away from the real Monobank API.
// These tests never put a real token anywhere: CANARY is made up, and no case below starts a
// server that calls a tool, so nothing is ever sent upstream.
const CANARY = 'canary-spawn-guard-0001';

// A helper that must refuse throws before any promise or process exists. A promise that slipped
// through is silenced so a regression shows up as one clear failure, not an unhandled rejection.
function expectSynchronousRefusal(call: () => unknown): void {
  let result: unknown;
  try {
    result = call();
  } catch {
    return;
  }
  if (result instanceof Promise) result.catch(() => undefined);
  expect.unreachable('expected a synchronous throw before any process was spawned');
}

describe('spawn guard', () => {
  describe('assertSafeChildEnv', () => {
    it('refuses a token with no base URL', () => {
      expect(() => {
        assertSafeChildEnv({ MONOBANK_TOKEN: CANARY });
      }).toThrow();
    });

    it('refuses a token with a remote https base URL', () => {
      expect(() => {
        assertSafeChildEnv({
          MONOBANK_TOKEN: CANARY,
          MONOBANK_API_BASE_URL: 'https://api.monobank.ua',
        });
      }).toThrow();
    });

    it.each([
      'http://example.com:80',
      'http://127.0.0.1.evil.com:80',
      'http://localhost.evil.com:80',
      'http://127.0.0.1',
      'http://user@127.0.0.1:80',
      'https://127.0.0.1:43210',
      '',
    ])('refuses a token with the base URL %j', (baseUrl) => {
      expect(() => {
        assertSafeChildEnv({ MONOBANK_TOKEN: CANARY, MONOBANK_API_BASE_URL: baseUrl });
      }).toThrow();
    });

    it('refuses an empty token string as well', () => {
      expect(() => {
        assertSafeChildEnv({ MONOBANK_TOKEN: '' });
      }).toThrow();
    });

    it.each([
      'http://127.0.0.1:43210',
      'http://127.0.0.1:43210/',
      'http://localhost:43210',
      'http://[::1]:43210',
    ])('allows a token with the loopback base URL %s', (baseUrl) => {
      expect(() => {
        assertSafeChildEnv({ MONOBANK_TOKEN: CANARY, MONOBANK_API_BASE_URL: baseUrl });
      }).not.toThrow();
    });

    it('allows no token with no base URL', () => {
      expect(() => {
        assertSafeChildEnv({});
      }).not.toThrow();
    });

    it('allows a remote base URL when there is no token', () => {
      expect(() => {
        assertSafeChildEnv({ MONOBANK_API_BASE_URL: 'https://api.monobank.ua' });
      }).not.toThrow();
    });

    it('never puts the token in its message', () => {
      let message = '';
      try {
        assertSafeChildEnv({ MONOBANK_TOKEN: CANARY });
      } catch (error) {
        message = error instanceof Error ? error.message : '';
      }
      expect(message).toContain('MONOBANK_API_BASE_URL');
      expect(message).not.toContain(CANARY);
    });
  });

  describe('the spawn helpers', () => {
    const unsafeEnvs: Record<string, string>[] = [
      { MONOBANK_TOKEN: CANARY },
      { MONOBANK_TOKEN: CANARY, MONOBANK_API_BASE_URL: 'https://api.monobank.ua' },
    ];

    it.each(unsafeEnvs)('runRawSession throws synchronously for %j', (env) => {
      // No messages and a short timeout: if the guard were missing, the child would start and
      // call nothing, so no request could leave the machine.
      expectSynchronousRefusal(() =>
        runRawSession({ env, messages: [], waitForIds: [], timeoutMs: 100 }),
      );
    });

    it.each(unsafeEnvs)('createServerTransport throws synchronously for %j', (env) => {
      expectSynchronousRefusal(() => createServerTransport(env));
    });

    it('createServerTransport returns an unstarted transport for a safe env', () => {
      const transport = createServerTransport({});
      expect(transport.pid).toBeNull();
    });

    describe('runNodeScript', () => {
      afterEach(() => {
        vi.unstubAllEnvs();
      });

      it('gives the child only PATH, so no parent variable reaches it (F6)', async () => {
        // A made-up name and value, never a token.
        vi.stubEnv('SPAWN_ENV_LEAK_SENTINEL', 'sentinel-0001');
        const fixture = fileURLToPath(new URL('../fixtures/print-env-keys.mjs', import.meta.url));
        const { stdout, exitCode } = await runNodeScript(fixture);
        expect(exitCode).toBe(0);
        const names = JSON.parse(stdout.trim()) as string[];
        expect(names).toContain('PATH');
        expect(names).not.toContain('SPAWN_ENV_LEAK_SENTINEL');
        expect(names).not.toContain('MONOBANK_TOKEN');
      });
    });
  });

  describe('childEnv', () => {
    it('returns both variables for a loopback base URL', () => {
      expect(childEnv({ token: CANARY, baseUrl: 'http://127.0.0.1:43210' })).toEqual({
        MONOBANK_TOKEN: CANARY,
        MONOBANK_API_BASE_URL: 'http://127.0.0.1:43210',
      });
    });

    it('keeps other variables and omits an unset token', () => {
      expect(childEnv({ baseUrl: 'https://example.com', extra: { FOO: 'bar' } })).toEqual({
        FOO: 'bar',
        MONOBANK_API_BASE_URL: 'https://example.com',
      });
    });

    it('applies the same check as assertSafeChildEnv', () => {
      expect(() => childEnv({ token: CANARY })).toThrow();
      expect(() => childEnv({ token: CANARY, baseUrl: 'https://api.monobank.ua' })).toThrow();
    });

    it('refuses either guarded variable in extra', () => {
      expect(() => childEnv({ extra: { MONOBANK_TOKEN: CANARY } })).toThrow();
      expect(() => childEnv({ extra: { MONOBANK_API_BASE_URL: 'http://127.0.0.1:1' } })).toThrow();
    });
  });

  // WR-01: a child's exit event fires before its stdio pipes drain, so a gate that resolves there
  // can miss a late write (and pass a canary check vacuously). Resolve on the close event.
  describe('output collection (WR-01)', () => {
    const read = (relative: string): string =>
      readFileSync(new URL(`../../${relative}`, import.meta.url), 'utf8');
    // Built from parts so this file does not spell the searched listener forms as one token.
    const listener = (event: string): RegExp =>
      new RegExp(`\\.(on|once|addListener)\\(\\s*['"]${event}['"]`);
    const exitListener = listener('ex' + 'it');
    const closeListener = listener('clo' + 'se');

    it.each(['scripts/smoke.mjs', 'test/helpers/spawn.ts'])(
      '%s resolves on close and registers no exit listener',
      (relative) => {
        const text = read(relative);
        expect(text).not.toMatch(exitListener);
        expect(text).toMatch(closeListener);
      },
    );

    it('scripts/pack-check.mjs still resolves on close', () => {
      expect(read('scripts/pack-check.mjs')).toMatch(closeListener);
    });
  });

  describe('e2e source scan', () => {
    const e2eDir = fileURLToPath(new URL('../e2e/', import.meta.url));
    const files = readdirSync(e2eDir).filter((name) => name.endsWith('.test.ts'));

    it('finds the e2e test files (the scan cannot pass on an empty list)', () => {
      expect(files.length).toBeGreaterThanOrEqual(2);
    });

    it.each(['StdioClientTransport', 'node:child_process'])(
      'no e2e test file contains %s, so every spawn goes through test/helpers/spawn.ts',
      (literal) => {
        const offenders = files.filter((name) =>
          readFileSync(`${e2eDir}${name}`, 'utf8').includes(literal),
        );
        expect(offenders).toEqual([]);
      },
    );
  });
});
