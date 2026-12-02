import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';

// A local stand-in for api.monobank.ua, reached through MONOBANK_API_BASE_URL. The mode is
// switchable so one server can serve a good response, then an error.
export interface FakeMode {
  status: number;
  body: string;
  headers?: Record<string, string>;
}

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
  /** The recorded requests whose path (without the query string) equals `path`. */
  requestsTo(path: string): SeenRequest[];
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
  const server = createServer((req, res) => {
    const url = req.url ?? '';
    seen.push({ method: req.method ?? '', url, headers: req.headers });
    let answer = mode;
    const route = routes.get(pathOf(url));
    if (route !== undefined) {
      const picked = route.modes[Math.min(route.next, route.modes.length - 1)];
      route.next += 1;
      if (picked !== undefined) answer = picked;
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
    requestsTo: (path) => seen.filter((request) => pathOf(request.url) === path),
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
