import { createServer, type Server } from 'node:http';

/** One canned reply for the fake model catalogue. */
export interface FakeHttpReply {
  readonly status?: number;
  /** JSON body; ignored when `raw` is set. */
  readonly body?: unknown;
  /** Non-JSON body for error paths. */
  readonly raw?: string;
}

export interface FakeHttpRequest {
  readonly method: string;
  readonly path: string;
  readonly authorization: string | undefined;
}

export type FakeHttpHandler = (request: FakeHttpRequest) => FakeHttpReply;

export interface FakeHttpServer {
  readonly url: string;
  readonly requests: FakeHttpRequest[];
  close(): Promise<void>;
}

/**
 * Minimal HTTP server for key-check tests (no real network). It records every
 * request so tests can assert which endpoints were called.
 */
export async function startFakeHttpServer(handler: FakeHttpHandler): Promise<FakeHttpServer> {
  const requests: FakeHttpRequest[] = [];
  const server: Server = createServer((req, res) => {
    const request: FakeHttpRequest = {
      method: req.method ?? 'GET',
      path: req.url ?? '',
      authorization: req.headers.authorization,
    };
    requests.push(request);
    const reply = handler(request);
    const status = reply.status ?? 200;
    if (reply.raw !== undefined) {
      res.writeHead(status, { 'content-type': 'text/plain' });
      res.end(reply.raw);
      return;
    }
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(reply.body ?? {}));
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });

  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('fake HTTP server did not bind');
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      }),
  };
}
