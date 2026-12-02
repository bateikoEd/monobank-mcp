// F-9, T-03-11: the single check that keeps a personal token away from the real Monobank API.
// Every e2e spawn goes through test/helpers/spawn.ts, which calls assertSafeChildEnv first.

const LOOPBACK_BASE_URL = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+(\/|$)/;

/**
 * Throws when MONOBANK_TOKEN is defined (any string, even an empty one) unless
 * MONOBANK_API_BASE_URL is a loopback http URL with a port. Without a token it always returns:
 * nothing secret can be sent, so a startup test may pass a remote URL it expects to be rejected.
 * The message names the rule and the two variables, never a value.
 */
export function assertSafeChildEnv(env: Readonly<Record<string, string>>): void {
  if (env.MONOBANK_TOKEN === undefined) return;
  const baseUrl = env.MONOBANK_API_BASE_URL;
  if (baseUrl !== undefined && LOOPBACK_BASE_URL.test(baseUrl)) return;
  throw new Error(
    'refusing to spawn the server: MONOBANK_TOKEN may be set only together with a loopback ' +
      'MONOBANK_API_BASE_URL (http://127.0.0.1:<port>, http://localhost:<port> or http://[::1]:<port>), ' +
      'so a token can never reach the real Monobank API',
  );
}

export interface ChildEnvOptions {
  readonly token?: string;
  readonly baseUrl?: string;
  // Other variables only. The two guarded variables must come through token and baseUrl.
  readonly extra?: Readonly<Record<string, string>>;
}

export function childEnv(options: ChildEnvOptions): Record<string, string> {
  const { token, baseUrl, extra = {} } = options;
  if ('MONOBANK_TOKEN' in extra || 'MONOBANK_API_BASE_URL' in extra) {
    throw new Error('pass MONOBANK_TOKEN and MONOBANK_API_BASE_URL through token and baseUrl');
  }
  const env: Record<string, string> = { ...extra };
  if (baseUrl !== undefined) env.MONOBANK_API_BASE_URL = baseUrl;
  if (token !== undefined) env.MONOBANK_TOKEN = token;
  assertSafeChildEnv(env);
  return env;
}
