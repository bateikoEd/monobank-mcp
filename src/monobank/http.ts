import {
  AuthError,
  ConfigError,
  IpBlockedError,
  MalformedResponseError,
  RateLimitedError,
  UpstreamError,
} from '../errors.js';
import { IP_BLOCK_COOLDOWN_SECONDS, MAX_BODY_BYTES, type Endpoint } from './endpoints.js';

// D-08: no token field on purpose. The personal token is a separate argument of getJson, so the
// public endpoint's code path can never carry it (D-01, T-02-04, T-03-03).
export interface HttpDeps {
  readonly fetch: typeof fetch;
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly userAgent: string;
}

// String concatenation on purpose: resolving the path with the URL constructor drops a base path prefix.
export function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}

const RETRY_AFTER_MIN_SECONDS = 1;
const RETRY_AFTER_MAX_SECONDS = 3600;

// D-11, T-02-15: a Retry-After is used only when it is one to six ASCII digits. An HTTP date, a
// negative number, junk or a huge value falls back to the endpoint interval, and the result is
// clamped so a hostile header can neither set a day-long wait nor a zero-second hot loop. The
// header text itself is never echoed anywhere.
export function parseRetryAfter(header: string | null, fallbackSeconds: number): number {
  const trimmed = header?.trim() ?? '';
  const seconds = /^\d{1,6}$/.test(trimmed) ? Number(trimmed) : fallbackSeconds;
  return Math.min(RETRY_AFTER_MAX_SECONDS, Math.max(RETRY_AFTER_MIN_SECONDS, seconds));
}

interface BodyRead {
  readonly text: string;
  readonly truncated: boolean;
}

// D-09 refinement, T-02-14: read at most MAX_BODY_BYTES. Once the total passes the cap the stream
// is cancelled and the body is reported as truncated, so a hostile endpoint cannot make the
// server buffer an unbounded body. The caller's abort timeout still covers every read.
async function readCappedText(res: Response): Promise<BodyRead> {
  if (res.body === null) return { text: '', truncated: false };
  const reader: ReadableStreamDefaultReader<Uint8Array> = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return { text: '', truncated: true };
    }
    chunks.push(value);
  }
  return { text: Buffer.concat(chunks).toString('utf8'), truncated: false };
}

// F-4: true only for a body that parses to a non-null, non-array object. The text is tested for its
// shape and then dropped: no part of it ever reaches a message, a log line or a result.
function isJsonObject(text: string): boolean {
  try {
    const parsed = JSON.parse(text) as unknown;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

// D-09: text first, status code before any parse, one attempt, no retry, no sleep (RELI-03).
// Upstream bodies and caught errors are never read into a message (T-02-05).
export async function getJson(
  deps: HttpDeps,
  endpoint: Endpoint,
  token?: string,
): Promise<unknown> {
  // Defence in depth behind the tool gate: an auth endpoint never goes out without a token.
  if (endpoint.auth && token === undefined) throw new ConfigError();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': deps.userAgent,
  };
  // The header is added only for an auth endpoint, whatever token the caller passes.
  if (endpoint.auth && token !== undefined) headers['X-Token'] = token;
  let res: Response;
  let body: BodyRead;
  try {
    res = await deps.fetch(joinUrl(deps.baseUrl, endpoint.path), {
      method: 'GET',
      headers,
      // The API never redirects, so any 3xx is refused rather than followed to another host. This
      // is load-bearing: a cross-origin redirect would forward X-Token (T-03-02).
      redirect: 'error',
      signal: AbortSignal.timeout(deps.timeoutMs),
    });
    // The body read is covered by the same timeout signal.
    body = await readCappedText(res);
  } catch {
    throw new UpstreamError('network');
  }
  // Status decides before any parse, so an HTML or plain-text WAF page can never become a parse
  // error (research Pitfall 2). On the public endpoint no token is sent, so a 403 is an IP block.
  if (res.status === 403) {
    // D-21, F-4: on an auth endpoint a 403 whose body is a JSON object is read as a rejected token;
    // anything else (HTML, plain text, empty, an array, a string, a truncated body) is read as an IP
    // block. The live bad-token and IP-block bodies are unverified (research A3), so this is a
    // best guess from the body's shape; only the shape is tested, the text is never used.
    if (endpoint.forbidden === 'auth' && !body.truncated && isJsonObject(body.text)) {
      throw new AuthError();
    }
    throw new IpBlockedError(IP_BLOCK_COOLDOWN_SECONDS);
  }
  // Research A5: harmless hardening, a 401 on an auth endpoint is also a rejected token.
  if (res.status === 401 && endpoint.auth) throw new AuthError();
  if (res.status === 429) {
    throw new RateLimitedError(
      parseRetryAfter(res.headers.get('retry-after'), endpoint.minIntervalSeconds),
    );
  }
  if (!res.ok) throw new UpstreamError(res.status >= 500 ? 'server' : 'status', res.status);
  if (body.truncated) throw new MalformedResponseError();
  try {
    return JSON.parse(body.text) as unknown;
  } catch {
    throw new MalformedResponseError();
  }
}
