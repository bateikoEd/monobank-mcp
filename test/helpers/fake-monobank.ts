import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';

// A local stand-in for api.monobank.ua, reached through MONOBANK_API_BASE_URL. The mode is
// switchable so one server can serve a good response, then an error.
export interface FakeMode {
  status: number;
  body: string;
  headers?: Record<string, string>;
}

/**
 * What a prefix route answers with: one mode, a sequence of modes (answered in order, the last one
 * repeating), or a function of the request path (without the query string).
 */
export type FakeAnswer = FakeMode | readonly FakeMode[] | ((path: string) => FakeMode);

export interface SeenRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
}

export interface FakeMonobank {
  baseUrl: string;
  seen: SeenRequest[];
  setMode(mode: FakeMode): void;
  /**
   * Answer one path (the URL without its query string) with a mode, or with a sequence of modes:
   * an array answers in order and keeps repeating its last entry. Routes win over the default mode.
   */
  setRoute(path: string, mode: FakeMode | readonly FakeMode[]): void;
  /**
   * Answer every path that starts with `prefix`. An exact `setRoute` route wins, then the longest
   * matching prefix, then the default mode. A sequence repeats its last entry, like `setRoute`.
   */
  setPrefixRoute(prefix: string, answer: FakeAnswer): void;
  /** The recorded requests whose path (without the query string) equals `path`. */
  requestsTo(path: string): SeenRequest[];
  /** The recorded requests whose path (without the query string) starts with `prefix`. */
  requestsUnder(prefix: string): SeenRequest[];
  close(): Promise<void>;
}

function pathOf(url: string): string {
  const query = url.indexOf('?');
  return query === -1 ? url : url.slice(0, query);
}

export async function startFakeMonobank(initial: FakeMode): Promise<FakeMonobank> {
  let mode = initial;
  const seen: SeenRequest[] = [];
  const routes = new Map<string, { modes: readonly FakeMode[]; next: number }>();
  const prefixRoutes = new Map<string, { answer: FakeAnswer; next: number }>();

  function pickPrefixAnswer(path: string): FakeMode | undefined {
    let best: { prefix: string; route: { answer: FakeAnswer; next: number } } | undefined;
    for (const [prefix, route] of prefixRoutes) {
      if (path.startsWith(prefix) && (best === undefined || prefix.length > best.prefix.length)) {
        best = { prefix, route };
      }
    }
    if (best === undefined) return undefined;
    const { answer } = best.route;
    if (typeof answer === 'function') return answer(path);
    if (Array.isArray(answer)) {
      const modes = answer as readonly FakeMode[];
      const picked = modes[Math.min(best.route.next, modes.length - 1)];
      best.route.next += 1;
      return picked;
    }
    return answer as FakeMode;
  }

  const server = createServer((req, res) => {
    const url = req.url ?? '';
    seen.push({ method: req.method ?? '', url, headers: req.headers });
    let answer = mode;
    const route = routes.get(pathOf(url));
    if (route !== undefined) {
      const picked = route.modes[Math.min(route.next, route.modes.length - 1)];
      route.next += 1;
      if (picked !== undefined) answer = picked;
    } else {
      const prefixed = pickPrefixAnswer(pathOf(url));
      if (prefixed !== undefined) answer = prefixed;
    }
    res.writeHead(answer.status, { 'content-type': 'application/json', ...answer.headers });
    res.end(answer.body);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${String(port)}`,
    seen,
    setMode: (next) => {
      mode = next;
    },
    setRoute: (path, next) => {
      routes.set(path, { modes: Array.isArray(next) ? next : [next as FakeMode], next: 0 });
    },
    setPrefixRoute: (prefix, answer) => {
      prefixRoutes.set(prefix, { answer, next: 0 });
    },
    requestsTo: (path) => seen.filter((request) => pathOf(request.url) === path),
    requestsUnder: (prefix) => seen.filter((request) => pathOf(request.url).startsWith(prefix)),
    close: () =>
      new Promise<void>((resolve) => {
        // Keep-alive sockets from the child must not hold the test open.
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
