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
  close(): Promise<void>;
}

export async function startFakeMonobank(initial: FakeMode): Promise<FakeMonobank> {
  let mode = initial;
  const seen: SeenRequest[] = [];
  const server = createServer((req, res) => {
    seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers });
    res.writeHead(mode.status, { 'content-type': 'application/json', ...mode.headers });
    res.end(mode.body);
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
