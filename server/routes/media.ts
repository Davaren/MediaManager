import type { ServerResponse } from 'http';
import * as fs from 'fs';
import * as path from 'path';
import type { HttpOnlyRoute, MediaRoute } from '../../src/shared/routes';
import { streamFileToHttpResponse, guessMediaContentType } from '../core/mediaServe';
import { pickFolder } from '../dialog';
import type { HttpHandlerContext } from './types';

export async function handleHttpOnlyRoute(
  route: HttpOnlyRoute,
  context: HttpHandlerContext & {
    sseClients: Set<ServerResponse>;
  },
): Promise<boolean> {
  const { ctx, req, res, readJsonBody, sendJson, sseClients } = context;

  switch (route.name) {
    case 'health':
      sendJson(200, { ok: true, photos: ctx.getIndexedCount() });
      return true;

    case 'events':
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write('\n');
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return true;

    case 'locationsPick': {
      const body = await readJsonBody<{ defaultPath?: string }>();
      sendJson(200, { path: pickFolder(body.defaultPath) });
      return true;
    }

    case 'pickExportFolder': {
      const body = await readJsonBody<{ defaultPath?: string }>();
      sendJson(200, { path: pickFolder(body.defaultPath) });
      return true;
    }

    default:
      return false;
  }
}

export async function handleMediaRoute(
  route: MediaRoute,
  context: HttpHandlerContext,
): Promise<boolean> {
  const { ctx, req, res, params, url, sendJson } = context;

  switch (route.name) {
    case 'mediaThumb': {
      const result = await ctx.resolveThumbnail(params.id);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const stat = await fs.promises.stat(result.path);
      await streamFileToHttpResponse(req, res, result.path, result.contentType, undefined, {
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: `"thumb-${params.id}-${stat.mtimeMs}"`,
      });
      return true;
    }

    case 'mediaFull': {
      const asDownload = url.searchParams.get('download') === '1';
      const result = await ctx.resolveMedia(params.id, { original: asDownload });
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const downloadName = asDownload ? ctx.getPhotoDownloadName(params.id) ?? undefined : undefined;
      const stat = await fs.promises.stat(result.path);
      await streamFileToHttpResponse(req, res, result.path, result.contentType, downloadName, {
        ETag: `"media-${params.id}-${stat.mtimeMs}"`,
      });
      return true;
    }

    case 'mediaMotion': {
      const result = await ctx.resolveMotion(params.id);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const stat = await fs.promises.stat(result.path);
      await streamFileToHttpResponse(req, res, result.path, result.contentType, undefined, {
        ETag: `"motion-${params.id}-${stat.mtimeMs}"`,
      });
      return true;
    }

    case 'mediaEditBase': {
      const result = await ctx.resolveEditBase(params.id);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      await streamFileToHttpResponse(req, res, result.path, result.contentType);
      return true;
    }

    case 'mediaFace': {
      const result = await ctx.resolveFaceCrop(params.id);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const stat = await fs.promises.stat(result.path);
      await streamFileToHttpResponse(req, res, result.path, result.contentType, undefined, {
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: `"face-${params.id}-${stat.mtimeMs}"`,
      });
      return true;
    }

    case 'mediaPersonAvatar': {
      const result = await ctx.resolvePersonAvatar(params.id);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const stat = await fs.promises.stat(result.path);
      await streamFileToHttpResponse(req, res, result.path, result.contentType, undefined, {
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: `"person-avatar-${params.id}-${stat.mtimeMs}"`,
      });
      return true;
    }

    case 'mediaCharacterSheetPanel': {
      const panelPath = ctx.resolveCharacterSheetPanelPath(
        params.personId,
        params.eraKey,
        params.slotKey,
      );
      if (!panelPath) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const stat = await fs.promises.stat(panelPath);
      await streamFileToHttpResponse(req, res, panelPath, 'image/jpeg', undefined, {
        'Cache-Control': 'public, max-age=3600',
        ETag: `"character-sheet-${params.personId}-${params.eraKey}-${params.slotKey}-${stat.mtimeMs}"`,
      });
      return true;
    }

    case 'mediaContactAvatar': {
      const result = await ctx.resolveContactAvatar(params.locationId, params.contactId);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const stat = await fs.promises.stat(result.path);
      await streamFileToHttpResponse(req, res, result.path, result.contentType, undefined, {
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: `"contact-avatar-${params.locationId}-${params.contactId}-${stat.mtimeMs}"`,
      });
      return true;
    }

    case 'mediaVoicemailAudio': {
      const result = await ctx.resolveVoicemailAudio(params.locationId, params.entryId);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const download = url.searchParams.get('download') === '1';
      const fileName = download ? `voicemail-${params.entryId}${path.extname(result.path) || '.amr'}` : undefined;
      await streamFileToHttpResponse(req, res, result.path, result.contentType, fileName);
      return true;
    }

    case 'mediaAppFile': {
      const relativePath = url.searchParams.get('path');
      if (!relativePath) {
        sendJson(400, { error: 'Missing path query parameter' });
        return true;
      }
      try {
        const filePath = await ctx.resolvePhoneAppFile(params.locationId, params.appId, relativePath);
        const download = url.searchParams.get('download') === '1';
        const fileName = download ? path.basename(relativePath) : undefined;
        const contentType = guessMediaContentType(filePath) ?? 'application/octet-stream';
        await streamFileToHttpResponse(req, res, filePath, contentType, fileName);
      } catch (err) {
        sendJson(404, { error: err instanceof Error ? err.message : 'Not found' });
      }
      return true;
    }

    case 'generationPreview': {
      try {
        const preview = await ctx.getGenerationPreview(params.jobId);
        res.writeHead(200, {
          'Content-Type': preview.mimeType,
          'Content-Length': preview.buffer.length,
          'Cache-Control': 'no-cache',
        });
        res.end(preview.buffer);
      } catch {
        sendJson(404, { error: 'Preview not found' });
      }
      return true;
    }

    default:
      return false;
  }
}
