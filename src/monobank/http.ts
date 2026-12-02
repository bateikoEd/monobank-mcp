import { MalformedResponseError, UpstreamError } from '../errors.js';
import type { Endpoint } from './endpoints.js';

// D-08: no token field. The public endpoint never carries the personal-token header (D-04, T-02-04).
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

// D-09: text first, status code before any parse, one attempt, no retry, no sleep (RELI-03).
// Upstream bodies and caught errors are never read into a message (T-02-05).
export async function getJson(deps: HttpDeps, endpoint: Endpoint): Promise<unknown> {
  let res: Response;
  let text: string;
  try {
    res = await deps.fetch(joinUrl(deps.baseUrl, endpoint.path), {
      method: 'GET',
      headers: { Accept: 'application/json', 'User-Agent': deps.userAgent },
      // The API never redirects, so any 3xx is refused rather than followed to another host.
      redirect: 'error',
      signal: AbortSignal.timeout(deps.timeoutMs),
    });
    // The body read is covered by the same timeout signal.
    text = await res.text();
  } catch {
    throw new UpstreamError('network');
  }
  if (!res.ok) throw new UpstreamError(res.status >= 500 ? 'server' : 'status', res.status);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new MalformedResponseError();
  }
}
