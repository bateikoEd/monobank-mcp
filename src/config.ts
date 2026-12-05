import { inspect } from 'node:util';
import * as z from 'zod/v4';
import { EnvValidationError } from './errors.js';

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

// D-02, F-6: the personal token is sent to this host, so the override is parsed with the WHATWG
// URL parser (zod's URL validator accepts javascript:, file: and data:). Accepted: https to any
// host, or http only on loopback. A URL carrying a username or password is always rejected, so a
// host-only log line can never print credentials. URL.hostname keeps the brackets of an IPv6
// literal, so it is compared against '[::1]'.
export function isAllowedBaseUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.username !== '' || url.password !== '') return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
}

// D-10: this module is the only place that reads the environment (src/index.ts
// just hands process.env to loadConfig).
const EnvSchema = z.object({
  MONOBANK_TOKEN: z.string().optional(),
  // Test-only override. The personal token is sent to this host, so it must be https, or http on
  // loopback only, and never carry credentials (D-02). The issue path stays the variable name.
  MONOBANK_API_BASE_URL: z.string().refine(isAllowedBaseUrl).optional(),
});

export interface Config {
  readonly token: string | undefined;
  readonly apiBaseUrl: string | undefined;
}

const REDACTED = '[REDACTED]';

// A pasted token often carries a trailing newline or one pair of matching quotes.
// Normalizing here means the redactor and the (later) X-Token header see the same string.
function normalizeToken(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  let value = raw.trim();
  const first = value[0];
  if (value.length >= 2 && (first === '"' || first === "'") && value.endsWith(first)) {
    value = value.slice(1, -1).trim();
  }
  return value === '' ? undefined : value;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  // Unknown keys are stripped, so a full process.env never throws on unrelated variables.
  const result = EnvSchema.safeParse(env);
  if (!result.success) {
    // Issue paths only: issue messages and inputs can echo the offending value.
    const variables = new Set<string>();
    for (const issue of result.error.issues) {
      const name = issue.path[0];
      if (typeof name === 'string') variables.add(name);
    }
    throw new EnvValidationError([...variables]);
  }
  const token = normalizeToken(result.data.MONOBANK_TOKEN);
  // Research A7, T-03-12: whitespace or a control character would make every fetch throw on the
  // X-Token header and read as a misleading "network error". Fail at startup, naming the variable.
  if (token !== undefined && /[\s\p{Cc}]/u.test(token)) {
    throw new EnvValidationError(['MONOBANK_TOKEN']);
  }
  const apiBaseUrl = result.data.MONOBANK_API_BASE_URL;
  const masked = (): Config => ({
    token: token === undefined ? undefined : REDACTED,
    apiBaseUrl,
  });
  const config: Config = { token, apiBaseUrl };
  // Non-enumerable, so Object.keys and spreads stay clean while JSON.stringify and
  // util.inspect (console.error(config), a debugger) never reveal the token.
  Object.defineProperties(config, {
    toJSON: { value: masked, enumerable: false },
    [Symbol.for('nodejs.util.inspect.custom')]: {
      value: (depth: number, options: object) => inspect(masked(), { ...options, depth }),
      enumerable: false,
    },
  });
  return Object.freeze(config);
}
