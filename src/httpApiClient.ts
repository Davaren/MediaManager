import type { MediaManagerApi } from './shared/api.types';
import type { DownloadPhotosResult, ReviewPreviewOptions, Settings, UnifiedReviewQueue } from './shared/types';
import { IPC_EVENT_CHANNELS } from './shared/routes';
import { createEventApiMethods, createHttpApiMethods } from './shared/routeBinding';
import { downloadBackupPhotosInBrowser } from './downloadBackup';
import { editBaseUrl, mediaUrl } from './mediaUrls';
import { isElectron } from './platform';

const API_BASE = import.meta.env.VITE_API_BASE ?? '/api';
const API_TOKEN = import.meta.env.VITE_API_TOKEN as string | undefined;

function authHeaders(): Record<string, string> {
  if (!API_TOKEN) return {};
  return { Authorization: `Bearer ${API_TOKEN}` };
}

async function bytesToBase64(bytes: Uint8Array): Promise<string> {
  const chunkSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, slice as unknown as number[]);
  }
  return btoa(binary);
}

async function fetchImageBase64(url: string): Promise<string | null> {
  const res = await fetch(url);
  if (!res.ok) return null;
  const buffer = await res.arrayBuffer();
  return bytesToBase64(new Uint8Array(buffer));
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...authHeaders(), ...(init?.headers ?? {}) },
    ...init,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return body as T;
}

async function pickExportDestinationFolder(): Promise<string | undefined> {
  if (isElectron()) {
    return (await window.api.pickExportFolder()) ?? undefined;
  }
  const result = await request<{ path: string | null }>('/photos/pick-export-folder', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return result.path ?? undefined;
}

type EventPayload = { channel: string; payload: unknown };

let eventSource: EventSource | null = null;
const eventHandlers = new Map<string, Set<(payload: unknown) => void>>();

function ensureEventSource(): EventSource {
  if (eventSource) return eventSource;
  const eventsUrl = API_TOKEN
    ? `${API_BASE}/events?token=${encodeURIComponent(API_TOKEN)}`
    : `${API_BASE}/events`;
  eventSource = new EventSource(eventsUrl);
  eventSource.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data) as EventPayload;
      const handlers = eventHandlers.get(data.channel);
      if (!handlers) return;
      for (const handler of handlers) {
        handler(data.payload);
      }
    } catch {
      // Ignore malformed SSE payloads.
    }
  };
  return eventSource;
}

function subscribeEvent<T>(
  channel: (typeof IPC_EVENT_CHANNELS)[number],
  callback: (payload: T) => void,
): () => void {
  ensureEventSource();
  let set = eventHandlers.get(channel);
  if (!set) {
    set = new Set();
    eventHandlers.set(channel, set);
  }
  const listener = (payload: unknown) => callback(payload as T);
  set.add(listener);
  return () => set!.delete(listener);
}

const manifestMethods = createHttpApiMethods(request);

export function createHttpApi(): MediaManagerApi {
  return {
    ...(manifestMethods as unknown as MediaManagerApi),

    isReady: () => checkApiHealth().then(() => undefined),
    isCatalogReady: () => checkApiHealth().then(() => undefined),
    notifyAppLoadInteractive: () =>
      request('/startup/app-load-interactive', { method: 'POST', body: '{}' }).then(() => undefined),

    addLocation: (path?: string) =>
      request('/locations', {
        method: 'POST',
        body: JSON.stringify(path ? { path } : {}),
      }),
    addBackupLocation: async (path?: string) => {
      const picked =
        path?.trim() ||
        (await request<{ path: string | null }>('/locations/pick-backup', {
          method: 'POST',
          body: '{}',
        })).path;
      if (!picked) {
        throw new Error('No backup path selected.');
      }
      return request<Settings>('/locations', {
        method: 'POST',
        body: JSON.stringify({ path: picked, backup: true }),
      });
    },
    pickBackup: () =>
      request<{ path: string | null }>('/locations/pick-backup', { method: 'POST', body: '{}' }).then(
        (r) => r.path,
      ),
    pickExportFolder: () =>
      request<{ path: string | null }>('/photos/pick-export-folder', {
        method: 'POST',
        body: '{}',
      }).then((r) => r.path),
    rescanLocation: (id) =>
      request(`/locations/${encodeURIComponent(id)}/rescan`, { method: 'POST', body: '{}' }).then(() => undefined),
    cancelLocationScan: (id) =>
      request(`/locations/${encodeURIComponent(id)}/scan/cancel`, { method: 'POST', body: '{}' }).then(
        () => undefined,
      ),
    getPhoneMessages: (locationId, query) => {
      const params = new URLSearchParams();
      if (query.beforeId !== undefined) params.set('beforeId', String(query.beforeId));
      if (query.limit !== undefined) params.set('limit', String(query.limit));
      if (query.highlightMessageId !== undefined) {
        params.set('highlightMessageId', String(query.highlightMessageId));
      }
      const qs = params.toString();
      return request(
        `/locations/${encodeURIComponent(locationId)}/phone/messages/chats/${query.chatId}${qs ? `?${qs}` : ''}`,
      );
    },
    getPhoneCalendarEvents: (locationId, query) => {
      const params = new URLSearchParams();
      if (query?.startMs !== undefined) params.set('startMs', String(query.startMs));
      if (query?.endMs !== undefined) params.set('endMs', String(query.endMs));
      const qs = params.toString();
      return request(`/locations/${encodeURIComponent(locationId)}/phone/calendar${qs ? `?${qs}` : ''}`);
    },
    getPhoneAppFiles: (locationId, appId, opts) => {
      const params = new URLSearchParams();
      if (opts?.pathPrefix) params.set('path', opts.pathPrefix);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
      const qs = params.toString();
      return request(
        `/locations/${encodeURIComponent(locationId)}/phone/apps/${encodeURIComponent(appId)}/files${qs ? `?${qs}` : ''}`,
      );
    },
    getPhoneAppMessages: (locationId, app, query) => {
      const params = new URLSearchParams();
      if (query.beforeId !== undefined) params.set('beforeId', String(query.beforeId));
      if (query.limit !== undefined) params.set('limit', String(query.limit));
      const qs = params.toString();
      return request(
        `/locations/${encodeURIComponent(locationId)}/phone/apps/${encodeURIComponent(app)}/chats/${encodeURIComponent(query.chatId)}/messages${qs ? `?${qs}` : ''}`,
      );
    },
    getPhotoMessageLink: async (photoId) => {
      try {
        return await request(`/photos/${encodeURIComponent(photoId)}/message-link`);
      } catch {
        return null;
      }
    },
    downloadBackupPhotos: async (photoIds, destDir) => {
      if (isElectron()) {
        return window.api.downloadBackupPhotos(photoIds, destDir);
      }
      if (destDir) {
        return request<DownloadPhotosResult>('/photos/download-backup', {
          method: 'POST',
          body: JSON.stringify({ photoIds, destDir }),
        });
      }
      return downloadBackupPhotosInBrowser(photoIds, async (id) => {
        const photo = await request<{ name?: string }>(`/photos/${encodeURIComponent(id)}`);
        return photo?.name ?? 'download';
      });
    },
    exportPhoneBackups: async (options) => {
      if (isElectron() && typeof window.api.exportPhoneBackups === 'function') {
        return window.api.exportPhoneBackups(options);
      }
      return request<import('./shared/types').PhoneBackupExportResult>('/backups/export', {
        method: 'POST',
        body: JSON.stringify(options),
      });
    },
    cancelPhoneBackupExport: async () => {
      if (isElectron() && typeof window.api.cancelPhoneBackupExport === 'function') {
        await window.api.cancelPhoneBackupExport();
        return;
      }
      await request('/backups/export/cancel', { method: 'POST', body: '{}' });
    },
    exportPerson: async (personId, destDir) => {
      if (isElectron() && typeof window.api.exportPerson === 'function') {
        return window.api.exportPerson(personId, destDir);
      }
      let folder = destDir;
      if (!folder) {
        folder = await pickExportDestinationFolder();
        if (!folder) {
          return { rootDir: '', personName: '', photos: { saved: 0, failed: 0 }, errors: [] };
        }
      }
      return request(`/ai/people/${encodeURIComponent(personId)}/export`, {
        method: 'POST',
        body: JSON.stringify({ destDir: folder }),
      });
    },
    exportCharacterReferenceSheet: async (personId, eraKey, destDir) => {
      if (isElectron() && typeof window.api.exportCharacterReferenceSheet === 'function') {
        return window.api.exportCharacterReferenceSheet(personId, eraKey, destDir);
      }
      let folder = destDir;
      if (!folder) {
        folder = await pickExportDestinationFolder();
        if (!folder) return { path: '' };
      }
      const fileName = `character-sheet-${eraKey}.jpg`;
      const destPath = `${folder.replace(/\\/g, '/')}/${fileName}`;
      return request(
        `/ai/people/${encodeURIComponent(personId)}/character-reference-sheets/${encodeURIComponent(eraKey)}/export`,
        { method: 'POST', body: JSON.stringify({ destPath }) },
      );
    },
    exportPhotos: async (photoIds, destDir, title) => {
      if (isElectron() && typeof window.api.exportPhotos === 'function') {
        return window.api.exportPhotos(photoIds, destDir, title);
      }
      let folder = destDir;
      if (!folder) {
        folder = await pickExportDestinationFolder();
        if (!folder) {
          return { rootDir: '', collectionTitle: '', photos: { saved: 0, failed: 0 }, errors: [] };
        }
      }
      return request('/photos/export', {
        method: 'POST',
        body: JSON.stringify({ photoIds, destDir: folder, title }),
      });
    },
    exportPhotosFromQuery: async (query, destDir, title) => {
      if (isElectron() && typeof window.api.exportPhotosFromQuery === 'function') {
        return window.api.exportPhotosFromQuery(query, destDir, title);
      }
      let folder = destDir;
      if (!folder) {
        folder = await pickExportDestinationFolder();
        if (!folder) {
          return { rootDir: '', collectionTitle: '', photos: { saved: 0, failed: 0 }, errors: [] };
        }
      }
      return request('/photos/export-query', {
        method: 'POST',
        body: JSON.stringify({ query, destDir: folder, title }),
      });
    },
    syncPhotos: (sinceRevision) => request(`/photos/sync?since=${sinceRevision}`),
    syncAiData: (sinceRevision) => request(`/ai/sync?since=${sinceRevision}`),
    revealPhoto: async () => undefined,
    openPhotoExternal: async () => undefined,
    createFolder: async (parentDir, name) => {
      const result = await request<{ path: string }>('/photos/create-folder', {
        method: 'POST',
        body: JSON.stringify({ parentDir, name }),
      });
      return result.path;
    },
    cancelDupes: () => request('/dupes/cancel', { method: 'POST', body: '{}' }).then(() => undefined),
    cancelImageRepair: () =>
      request('/images/repair/cancel', { method: 'POST', body: '{}' }).then(() => undefined),
    cancelImageStraighten: () =>
      request('/images/straighten/cancel', { method: 'POST', body: '{}' }).then(() => undefined),
    cancelAnalysis: () => request('/ai/cancel', { method: 'POST', body: '{}' }).then(() => undefined),
    getAgentProviderStatus: (options?: import('./shared/types').AiStatusProbeOptions) => {
      const qs =
        options?.probeFunctionCalling === false ? '?probeFunctionCalling=false' : '';
      return request<import('./shared/types').AgentProviderStatus>(
        `/ai/agent-provider-status${qs}`,
      );
    },
    getAiCapabilityStatus: (options?: import('./shared/types').AiStatusProbeOptions) => {
      const qs =
        options?.probeFunctionCalling === false ? '?probeFunctionCalling=false' : '';
      return request<import('./shared/types').AiCapabilityStatus>(`/ai/capability-status${qs}`);
    },
    getOllamaModels: (baseUrl?: string) => {
      const qs = baseUrl?.trim() ? `?baseUrl=${encodeURIComponent(baseUrl.trim())}` : '';
      return request<import('./shared/types').OllamaModelsResult>(`/ai/ollama-models${qs}`);
    },
    runAssistantChat: (chatRequest) =>
      request<import('./shared/types').AssistantChatResponse>('/ai/assistant/chat', {
        method: 'POST',
        body: JSON.stringify(chatRequest),
      }),
    confirmAssistantAction: (confirmRequest) =>
      request<import('./shared/types').AssistantConfirmResponse>('/ai/assistant/confirm', {
        method: 'POST',
        body: JSON.stringify(confirmRequest),
      }),
    synthesizeAssistantTts: (text: string) =>
      request<{ audioBase64: string; mimeType: string }>('/ai/assistant/tts', {
        method: 'POST',
        body: JSON.stringify({ text }),
      }),
    createAssistantVoiceSession: (sessionRequest?: import('./shared/types').AssistantVoiceSessionRequest) =>
      request<import('./shared/types').AssistantVoiceSessionResponse>(
        '/ai/assistant/voice-session',
        { method: 'POST', body: JSON.stringify(sessionRequest ?? {}) },
      ),
    runAssistantVoiceTool: (payload: import('./shared/types').AssistantVoiceToolRequest) =>
      request<import('./shared/types').AssistantChatResponse>('/ai/assistant/voice-tool', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    saveAssistantGeneratedImage: async (saveRequest) => {
      if (window.api?.saveAssistantGeneratedImage) {
        return window.api.saveAssistantGeneratedImage(saveRequest);
      }
      const { downloadBase64File } = await import('./lib/downloadBase64File');
      const result = await request<import('./shared/types').SaveAssistantGeneratedImageResult>(
        '/ai/assistant/save-image',
        { method: 'POST', body: JSON.stringify(saveRequest) },
      );
      if (result.ok && result.dataBase64 && result.filename) {
        downloadBase64File(result.dataBase64, result.filename, result.mimeType ?? 'image/png');
        return { ok: true, filename: result.filename };
      }
      return result;
    },
    deletePerson: (personId) =>
      request(`/ai/people/${encodeURIComponent(personId)}`, { method: 'DELETE' }).then(() => undefined),
    deleteFace: (faceId) =>
      request<{ reviewDelta?: import('./shared/types').ReviewDeltaEvent }>(
        `/ai/faces/${encodeURIComponent(faceId)}`,
        { method: 'DELETE' },
      ),
    getFaceReviewQueue: (preview?: ReviewPreviewOptions) => {
      const params = new URLSearchParams();
      if (preview?.clusterThreshold !== undefined) {
        params.set('clusterThreshold', String(preview.clusterThreshold));
      }
      if (preview?.matchMinScore !== undefined) {
        params.set('matchMinScore', String(preview.matchMinScore));
      }
      if (preview?.matchMinMargin !== undefined) {
        params.set('matchMinMargin', String(preview.matchMinMargin));
      }
      const qs = params.toString();
      return request<UnifiedReviewQueue>(`/ai/review${qs ? `?${qs}` : ''}`);
    },
    getReviewQueueStats: () => request<import('./shared/types').ReviewQueueStats>('/ai/review/stats'),
    hasEdits: async (photoId) => {
      const result = await request<{ hasEdits: boolean }>(`/edits/${encodeURIComponent(photoId)}/has`);
      return result.hasEdits;
    },
    saveEditProject: async (payload) => {
      const result = await request<{ ok: boolean }>('/edits/save', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return result.ok;
    },
    revertEdits: async (photoId) => {
      const result = await request<{ ok: boolean }>(
        `/edits/${encodeURIComponent(photoId)}/revert`,
        { method: 'POST', body: '{}' },
      );
      return result.ok;
    },
    rotatePhoto: async (photoId, direction) => {
      const result = await request<{ ok: boolean }>(
        `/photos/${encodeURIComponent(photoId)}/rotate`,
        { method: 'POST', body: JSON.stringify({ direction }) },
      );
      return result.ok;
    },
    straightenPhoto: (photoId) =>
      request(`/photos/${encodeURIComponent(photoId)}/straighten`, {
        method: 'POST',
        body: '{}',
      }),
    hasStraightenBackup: async (photoId) => {
      const result = await request<{ hasStraightenBackup: boolean }>(
        `/photos/${encodeURIComponent(photoId)}/straighten/backup`,
      );
      return result.hasStraightenBackup;
    },
    restoreStraightenBackup: (photoId) =>
      request(`/photos/${encodeURIComponent(photoId)}/straighten/restore`, {
        method: 'POST',
        body: '{}',
      }),
    loadBaseImage: async (photoId) => editBaseUrl(photoId),
    readEditBaseImage: (photoId) => fetchImageBase64(editBaseUrl(photoId)),
    readMediaImage: async (photoId) => {
      const url = mediaUrl(photoId);
      const res = await fetch(url);
      if (!res.ok) return null;
      const buffer = await res.arrayBuffer();
      const base64 = await bytesToBase64(new Uint8Array(buffer));
      return { base64, contentType: res.headers.get('content-type') ?? 'image/jpeg' };
    },

    ...createEventApiMethods(subscribeEvent),
  };
}

export async function checkApiHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/health`);
    return res.ok;
  } catch {
    return false;
  }
}
