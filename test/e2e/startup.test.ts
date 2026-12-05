import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { initializeRequest } from '../helpers/json-rpc.js';
import { runRawSession } from '../helpers/spawn.js';

// Startup rejection over the built server. Every spawn goes through runRawSession, which merges
// env over { PATH } only. MONOBANK_TOKEN is passed only together with a loopback base URL, so no
// request can leave the process (and the F-9 harness guard accepts every case).
const LOOPBACK = 'http://127.0.0.1:9';

describe('startup', () => {
  it.each(['http://example.com', 'file:///etc/passwd', 'http://user:pw@127.0.0.1:9'])(
    'exits 1 naming only MONOBANK_API_BASE_URL for base URL %j',
    async (url) => {
      const result = await runRawSession({
        env: { MONOBANK_API_BASE_URL: url },
        messages: [],
        waitForIds: [],
      });
      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain('MONOBANK_API_BASE_URL');
      expect(result.stderr).not.toContain(url);
      expect(result.stderr).not.toContain('pw@');
    },
  );

  it('exits 1 naming only MONOBANK_TOKEN for a token containing a tab', async () => {
    const prefix = `canary-${randomUUID()}`;
    const token = `${prefix}\tx`;
    const result = await runRawSession({
      env: { MONOBANK_TOKEN: token, MONOBANK_API_BASE_URL: LOOPBACK },
      messages: [],
      waitForIds: [],
    });
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('MONOBANK_TOKEN');
    expect(result.stderr).not.toContain(prefix);
  });

  it('starts normally with a loopback base URL and no token', async () => {
    const result = await runRawSession({
      env: { MONOBANK_API_BASE_URL: LOOPBACK },
      messages: [initializeRequest(1)],
      waitForIds: [1],
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('"id":1');
    expect(result.stderr).not.toContain('Invalid environment variable');
  });
});
