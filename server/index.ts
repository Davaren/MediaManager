import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import type { IncomingMessage, ServerResponse } from 'http';
import { MediaManagerContext, type EventChannel } from './core/context';
import { configurePaths, getDefaultUserDataDir } from './core/paths';
import { initWritableSqliteBackend } from './core/sqlite/writableDb';
import { initLibraryStore } from './core/library/init';
import {
  IPC_EVENT_CHANNELS,
  matchHttpOnlyRoute,
  matchManifestHttpRoute,
  matchMediaRoute,
} from '../src/shared/routes';
import {
  createCustomHttpHandlers,
  createManifestHttpHandlers,
  dispatchManifestRoute,
  handleHttpOnlyRoute,
  handleMediaRoute,
} from './routeHandlers';
import { bootMark, bootSummary, bootTimed, bootTimedSync } from '../src/shared/bootLog';

const PORT = Number(process.env.MEDIA_MANAGER_PORT ?? 8787);
const HOST = process.env.MEDIA_MANAGER_HOST ?? '0.0.0.0';
const AUTH_TOKEN = process.env.MEDIA_MANAGER_TOKEN?.trim() || undefined;
const MAX_BODY_BYTES = 1024 * 1024;
const DIST_DIR = path.join(__dirname, '..', 'dist');

const CORS_ORIGINS = new Set([
  'http://127.0.0.1:2958',
  'http://localhost:2958',
  `http://127.0.0.1:${PORT}`,
]);

const manifestHttpHandlers = createManifestHttpHandlers();
const customHttpHandlers = createCustomHttpHandlers();

function isPrivateLanHost(hostname: string): boolean {
  if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname);
}

function isDavarenHost(hostname: string): boolean {
  return hostname === 'davaren.com' || hostname.endsWith('.davaren.com');
}

function isAllowedCorsOrigin(origin: string): boolean {
  if (CORS_ORIGINS.has(origin)) return true;
  try {
    const url = new URL(origin);
    if (isDavarenHost(url.hostname)) return true;
    return isPrivateLanHost(url.hostname);
  } catch {
    return false;
  }
}

function setCors(req: IncomingMessage, res: ServerResponse): void {
  const origin = req.headers.origin;
  if (origin && isAllowedCorsOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function isApiPath(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/');
}

function isAuthorized(req: IncomingMessage, url?: URL): boolean {
  if (!AUTH_TOKEN) return true;
  if (req.headers.authorization === `Bearer ${AUTH_TOKEN}`) return true;
  if (url?.searchParams.get('token') === AUTH_TOKEN) return true;
  return false;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(payload);
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    totalBytes += (chunk as Buffer).length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new Error('Request body too large');
    }
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

function broadcastEvent(
  channel: EventChannel,
  payload: unknown,
  sseClients: Set<ServerResponse>,
): void {
  const message = `data: ${JSON.stringify({ channel, payload })}\n\n`;
  for (const client of sseClients) {
    client.write(message);
  }
}

function wireEvents(context: MediaManagerContext, sseClients: Set<ServerResponse>): void {
  for (const channel of IPC_EVENT_CHANNELS) {
    context.on(channel, (payload) => broadcastEvent(channel, payload, sseClients));
  }
}

async function handleApi(
  context: MediaManagerContext,
  sseClients: Set<ServerResponse>,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<boolean> {
  const method = req.method ?? 'GET';

  try {
    const httpOnlyMatch = matchHttpOnlyRoute(method, url.pathname);
    if (httpOnlyMatch) {
      return handleHttpOnlyRoute(httpOnlyMatch.route, {
        ctx: context,
        req,
        res,
        url,
        params: httpOnlyMatch.params,
        readJsonBody: () => readJsonBody(req),
        sendJson: (status, body) => sendJson(res, status, body),
        sseClients,
      });
    }

    const mediaMatch = matchMediaRoute(method, url.pathname);
    if (mediaMatch) {
      return handleMediaRoute(mediaMatch.route, {
        ctx: context,
        req,
        res,
        url,
        params: mediaMatch.params,
        readJsonBody: () => readJsonBody(req),
        sendJson: (status, body) => sendJson(res, status, body),
      });
    }

    const manifestMatch = matchManifestHttpRoute(method, url.pathname);
    if (manifestMatch) {
      return dispatchManifestRoute(
        manifestMatch.route,
        {
          ctx: context,
          req,
          res,
          url,
          params: manifestMatch.params,
          readJsonBody: () => readJsonBody(req),
          sendJson: (status, body) => sendJson(res, status, body),
        },
        manifestHttpHandlers,
        customHttpHandlers,
      );
    }

    const segments = url.pathname.split('/').filter(Boolean);
    if (segments[0] === 'api') {
      sendJson(res, 404, { error: 'Not found' });
      return true;
    }

    return false;
  } catch (err) {
    console.error('[PhotoManager] API error:', err);
    sendJson(res, 500, { error: 'Internal server error' });
    return true;
  }
}

function serveStatic(_req: IncomingMessage, res: ServerResponse, urlPath: string): boolean {
  if (!fs.existsSync(DIST_DIR)) return false;

  let rel = urlPath === '/' ? '/index.html' : urlPath;
  const filePath = path.normalize(path.join(DIST_DIR, rel));
  if (!filePath.startsWith(DIST_DIR)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return true;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const indexPath = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      fs.createReadStream(indexPath).pipe(res);
      return true;
    }
    return false;
  }

  const ext = path.extname(filePath).toLowerCase();
  const types: Record<string, string> = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
  };
  res.writeHead(200, { 'Content-Type': types[ext] ?? 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

function createServer(
  context: MediaManagerContext,
  sseClients: Set<ServerResponse>,
  options: { serveStatic?: boolean } = {},
): http.Server {
  const serveStaticFiles = options.serveStatic ?? true;
  return http.createServer(async (req, res) => {
    setCors(req, res);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    if (isApiPath(url.pathname) && !isAuthorized(req, url)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    if (await handleApi(context, sseClients, req, res, url)) return;

    if (serveStaticFiles && req.method === 'GET' && serveStatic(req, res, url.pathname)) return;

    sendJson(res, 404, { error: 'Not found' });
  });
}

export async function listenHttpApi(
  context: MediaManagerContext,
  options: { port?: number; host?: string; serveStatic?: boolean } = {},
): Promise<http.Server> {
  const port = options.port ?? PORT;
  const host = options.host ?? HOST;
  const sseClients = new Set<ServerResponse>();
  wireEvents(context, sseClients);

  const server = createServer(context, sseClients, { serveStatic: options.serveStatic });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  console.log(
    `[PhotoManager] Server http://${host}:${port} — ${context.getIndexedCount().toLocaleString()} photos indexed`,
  );
  return server;
}

export async function startServer(): Promise<http.Server> {
  bootMark('server:start');
  bootTimedSync('server:configure-paths', () =>
    configurePaths({ userDataDir: getDefaultUserDataDir() }),
  );
  await bootTimed('server:sqlite-writable', () => initWritableSqliteBackend());
  bootTimedSync('server:library-store', () => initLibraryStore());

  const context = bootTimedSync('server:context', () => new MediaManagerContext());
  const server = await bootTimed('server:http-listen', () => listenHttpApi(context));
  // Defer backup auto-unlock so the HTTP API is available immediately; backups
  // unlock in the background (matches Electron's deferred startup behavior).
  bootMark('server:backup-unlock:start');
  setImmediate(() => {
    void context
      .autoUnlockSavedBackups()
      .then(() => bootMark('server:backup-unlock:done'))
      .catch((err) => {
        console.error('[PhotoManager] Backup auto-unlock failed:', err);
      });
  });
  bootSummary('server-start');
  return server;
}

if (require.main === module) {
  void startServer();
}
