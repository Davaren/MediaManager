import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import type { IncomingMessage, ServerResponse } from 'http';
import { MediaManagerContext, type EventChannel } from './core/context';
import { configurePaths, getDefaultUserDataDir } from './core/paths';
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

const PORT = Number(process.env.MEDIA_MANAGER_PORT ?? 8787);
const HOST = process.env.MEDIA_MANAGER_HOST ?? '127.0.0.1';
const DIST_DIR = path.join(__dirname, '..', 'dist');

const CORS_ORIGINS = new Set([
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  `http://${HOST}:${PORT}`,
  `http://127.0.0.1:${PORT}`,
]);

let ctx: MediaManagerContext;
const sseClients = new Set<ServerResponse>();
const manifestHttpHandlers = createManifestHttpHandlers();
const customHttpHandlers = createCustomHttpHandlers();

function setCors(req: IncomingMessage, res: ServerResponse): void {
  const origin = req.headers.origin;
  if (origin && CORS_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(payload);
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

function broadcastEvent(channel: EventChannel, payload: unknown): void {
  const message = `data: ${JSON.stringify({ channel, payload })}\n\n`;
  for (const client of sseClients) {
    client.write(message);
  }
}

function wireEvents(): void {
  for (const channel of IPC_EVENT_CHANNELS) {
    ctx.on(channel, (payload) => broadcastEvent(channel, payload));
  }
}

async function handleApi(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<boolean> {
  const method = req.method ?? 'GET';

  try {
    const httpOnlyMatch = matchHttpOnlyRoute(method, url.pathname);
    if (httpOnlyMatch) {
      return handleHttpOnlyRoute(httpOnlyMatch.route, {
        ctx,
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
        ctx,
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
          ctx,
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
    sendJson(res, 500, { error: String((err as Error)?.message ?? err) });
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

function createServer(): http.Server {
  return http.createServer(async (req, res) => {
    setCors(req, res);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    if (await handleApi(req, res, url)) return;

    if (req.method === 'GET' && serveStatic(req, res, url.pathname)) return;

    sendJson(res, 404, { error: 'Not found' });
  });
}

export async function startServer(): Promise<http.Server> {
  configurePaths({ userDataDir: getDefaultUserDataDir() });

  ctx = new MediaManagerContext();
  await ctx.autoUnlockSavedBackups();
  wireEvents();

  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(
      `[PhotoManager] Server http://${HOST}:${PORT} — ${ctx.getIndexedCount().toLocaleString()} photos indexed`,
    );
  });
  return server;
}

if (require.main === module) {
  void startServer();
}
