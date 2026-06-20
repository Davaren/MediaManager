import * as fs from 'fs';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import * as path from 'path';

export function guessMediaContentType(filePath: string, fallback?: string): string {
  if (fallback) return fallback;
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.dib': 'image/bmp',
    '.tif': 'image/tiff',
    '.tiff': 'image/tiff',
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo',
    '.mkv': 'video/x-matroska',
    '.3gp': 'video/3gpp',
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.flac': 'audio/flac',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.opus': 'audio/opus',
    '.wma': 'audio/x-ms-wma',
    '.aiff': 'audio/aiff',
    '.aif': 'audio/aiff',
    '.alac': 'audio/mp4',
    '.amr': 'audio/amr',
    '.caf': 'audio/x-caf',
  };
  return map[ext] ?? 'application/octet-stream';
}

type ParsedRange = { start: number; end: number };

function parseRangeHeader(
  range: string | null | undefined,
  size: number,
): ParsedRange | null | 'invalid' {
  if (!range) return null;
  const match = /^bytes=(\d+)-(\d*)$/i.exec(range.trim());
  if (!match) return 'invalid';
  const start = parseInt(match[1], 10);
  const end = match[2] ? parseInt(match[2], 10) : size - 1;
  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
    return 'invalid';
  }
  return { start, end: Math.min(end, size - 1) };
}

function mediaCorsHeaders(req: IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  if (origin) {
    return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }
  return { 'Access-Control-Allow-Origin': '*' };
}

export async function streamFileToHttpResponse(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string,
  contentType?: string,
  downloadFileName?: string,
  extraHeaders: Record<string, string> = {},
): Promise<void> {
  const stat = await fs.promises.stat(filePath);
  const size = stat.size;
  const type = guessMediaContentType(filePath, contentType);
  const parsed = parseRangeHeader(req.headers.range, size);
  const cors = mediaCorsHeaders(req);
  const disposition = downloadFileName
    ? { 'Content-Disposition': `attachment; filename="${downloadFileName.replace(/"/g, '')}"` }
    : {};

  if (parsed === 'invalid') {
    res.writeHead(416, { 'Content-Range': `bytes */${size}`, ...cors });
    res.end();
    return;
  }

  if (parsed) {
    const { start, end } = parsed;
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Type': type,
      'Content-Length': chunkSize,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Accept-Ranges': 'bytes',
      ...disposition,
      ...cors,
      ...extraHeaders,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': size,
    'Accept-Ranges': 'bytes',
    ...disposition,
    ...cors,
    ...extraHeaders,
  });
  fs.createReadStream(filePath).pipe(res);
}

function fetchMediaCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('origin');
  if (origin) {
    return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }
  return { 'Access-Control-Allow-Origin': '*' };
}

export async function serveMediaFetchResponse(
  request: Request,
  filePath: string,
  contentType?: string,
): Promise<Response> {
  const stat = await fs.promises.stat(filePath);
  const size = stat.size;
  const type = guessMediaContentType(filePath, contentType);
  const parsed = parseRangeHeader(request.headers.get('range'), size);
  const cors = fetchMediaCorsHeaders(request);

  if (parsed === 'invalid') {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}`, ...cors } });
  }

  if (parsed) {
    const { start, end } = parsed;
    const chunkSize = end - start + 1;
    const stream = fs.createReadStream(filePath, { start, end });
    return new Response(Readable.toWeb(stream), {
      status: 206,
      headers: {
        'Content-Type': type,
        'Content-Length': String(chunkSize),
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Accept-Ranges': 'bytes',
        ...cors,
      },
    });
  }

  // Small files (face crops, icons) load more reliably in <img> as buffers than streams.
  if (size <= 512 * 1024) {
    const data = await fs.promises.readFile(filePath);
    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': type,
        'Content-Length': String(data.length),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache',
        ...cors,
      },
    });
  }

  const stream = fs.createReadStream(filePath);
  return new Response(Readable.toWeb(stream), {
    status: 200,
    headers: {
      'Content-Type': type,
      'Content-Length': String(size),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
      ...cors,
    },
  });
}
