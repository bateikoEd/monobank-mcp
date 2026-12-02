import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// TEST-01: a scripted fetch for unit tests. Each call consumes the next reply in order, so a test
// that expects exactly one request can assert `calls.length === 1`.
export type StubReply = Response | Error | ((init: RequestInit | undefined) => Promise<Response>);

export interface FetchCall {
  readonly url: string;
  readonly init: RequestInit | undefined;
}

export interface FetchStub {
  readonly fetch: typeof fetch;
  readonly calls: FetchCall[];
}

export function createFetchStub(replies: StubReply[]): FetchStub {
  const calls: FetchCall[] = [];
  let next = 0;
  const stub = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    const reply = replies[next];
    next += 1;
    if (reply === undefined) return Promise.reject(new Error('fetch stub exhausted'));
    if (reply instanceof Error) return Promise.reject(reply);
    if (typeof reply === 'function') return reply(init);
    return Promise.resolve(reply);
  };
  return { fetch: stub, calls };
}

export function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

export function textResponse(
  body: string,
  status: number,
  headers: Record<string, string> = {},
): Response {
  return new Response(body, { status, headers });
}

export function readFixture(
  name: string,
  dir: 'currency' | 'client-info' | 'statement' = 'currency',
): string {
  return readFileSync(
    fileURLToPath(new URL(`../fixtures/${dir}/${name}`, import.meta.url)),
    'utf8',
  );
}
