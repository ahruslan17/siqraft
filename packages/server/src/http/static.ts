import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

const CONTENT_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const PLACEHOLDER = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Siqraft</title>
  </head>
  <body>
    <main>
      <h1>Siqraft server is running</h1>
      <p>The web UI is not built yet (apps/web/dist is missing).</p>
    </main>
  </body>
</html>
`;

export interface StaticOptions {
  /** Absolute path to the web build. A missing directory serves the placeholder. */
  readonly root: string;
}

/**
 * Serves files from the web build only: no directory listings, no `..` and no
 * absolute or backslash paths. Unknown files are 404; when the build is absent,
 * `/` returns a small placeholder page.
 */
export async function serveStatic(
  req: IncomingMessage,
  res: ServerResponse,
  opts: StaticOptions,
): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' });
    res.end();
    return;
  }

  const pathname = requestPath(req.url);
  if (pathname === undefined) {
    res.writeHead(400);
    res.end();
    return;
  }

  const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
  const candidate = safeJoin(opts.root, relative);
  if (candidate === undefined) {
    res.writeHead(404);
    res.end();
    return;
  }

  const info = await statOrUndefined(candidate);
  if (info === undefined || !info.isFile()) {
    if (pathname === '/') {
      writePlaceholder(res, req.method === 'HEAD');
      return;
    }
    res.writeHead(404);
    res.end();
    return;
  }

  res.writeHead(200, {
    'content-type': contentType(candidate),
    'content-length': Number(info.size),
    'x-content-type-options': 'nosniff',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  await new Promise<void>((resolveStream, rejectStream) => {
    const stream = createReadStream(candidate);
    stream.on('error', rejectStream);
    stream.on('end', resolveStream);
    stream.pipe(res);
  });
}

function requestPath(rawUrl: string | undefined): string | undefined {
  if (rawUrl === undefined) {
    return undefined;
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(rawUrl, 'http://127.0.0.1').pathname);
  } catch {
    return undefined;
  }

  if (pathname.includes('\0') || pathname.includes('\\')) {
    return undefined;
  }
  return pathname;
}

/** Resolves `relative` inside `root`; rejects `..`, absolute paths and escapes. */
function safeJoin(root: string, relative: string): string | undefined {
  const segments = relative.split('/');
  if (segments.some((segment) => segment === '..' || segment === '.' || segment === '')) {
    return undefined;
  }

  const base = resolve(root);
  const candidate = resolve(base, ...segments);
  if (candidate !== base && !candidate.startsWith(`${base}${sep}`)) {
    return undefined;
  }
  return candidate;
}

async function statOrUndefined(
  path: string,
): Promise<Awaited<ReturnType<typeof stat>> | undefined> {
  try {
    return await stat(path);
  } catch {
    return undefined;
  }
}

function contentType(path: string): string {
  return CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

function writePlaceholder(res: ServerResponse, headOnly: boolean): void {
  const body = Buffer.from(PLACEHOLDER, 'utf8');
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': body.byteLength,
    'x-content-type-options': 'nosniff',
  });
  res.end(headOnly ? undefined : body);
}
