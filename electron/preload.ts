import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { MediaManagerApi } from '../src/shared/api.types';
import type {
  AgentProviderStatus,
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantConfirmRequest,
  AssistantConfirmResponse,
  DownloadPhotosResult,
  PersonExportResult,
  PhotosExportResult,
  PhotosQueryOptions,
  PhoneBackupExportResult,
  PhoneBackupExportOptions,
  Settings,
} from '../src/shared/types';
import { IPC_EVENT_CHANNELS } from '../src/shared/routes';
import { createIpcApiMethods } from '../src/shared/routeBinding';
import { bootMark } from '../src/shared/bootLog';

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

function subscribeEvent<T>(
  channel: (typeof IPC_EVENT_CHANNELS)[number],
  callback: (payload: T) => void,
): () => void {
  return subscribe(channel, callback);
}

const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args);

const manifestMethods = createIpcApiMethods(invoke);

let ipcReadyResolve: (() => void) | undefined;
const ipcReady = new Promise<void>((resolve) => {
  ipcReadyResolve = resolve;
});

const api: MediaManagerApi = {
  ...(manifestMethods as unknown as MediaManagerApi),

  isReady: () => ipcReady,

  addLocation: (path?: string) => invoke('locations:add', path) as Promise<Settings>,
  addBackupLocation: (path?: string) =>
    path
      ? (invoke('locations:addBackupPath', path) as Promise<Settings>)
      : (invoke('locations:addBackup') as Promise<Settings>),
  pickBackup: () => invoke('locations:pickBackup') as Promise<string | null>,
  rescanLocation: (id) => invoke('locations:rescan', id).then(() => undefined),
  cancelLocationScan: (id) => invoke('locations:scanCancel', id).then(() => undefined),
  exportPhoneBackups: (options) =>
    invoke('phone:exportBackups', options) as Promise<PhoneBackupExportResult>,
  cancelPhoneBackupExport: () => invoke('phone:exportBackupsCancel').then(() => undefined),
  exportPerson: (personId, destDir) =>
    invoke('people:export', personId, destDir) as Promise<PersonExportResult>,
  exportPhotos: (photoIds, destDir, title) =>
    invoke('photos:export', photoIds, destDir, title) as Promise<PhotosExportResult>,
  exportPhotosFromQuery: (query, destDir, title) =>
    invoke('photos:exportQuery', query, destDir, title) as Promise<PhotosExportResult>,
  downloadBackupPhotos: (photoIds, destDir) =>
    invoke('photos:downloadBackup', photoIds, destDir) as Promise<DownloadPhotosResult>,
  revealPhoto: (id) => invoke('photos:reveal', id).then(() => undefined),
  openPhotoExternal: (id) => invoke('photos:openExternal', id).then(() => undefined),
  pickFolder: (defaultPath) => invoke('photos:pickFolder', defaultPath) as Promise<string | null>,
  pickExportFolder: () => invoke('photos:pickExportFolder') as Promise<string | null>,
  cancelImageRepair: () => invoke('images:repairCancel').then(() => undefined),
  cancelImageStraighten: () => invoke('images:straightenCancel').then(() => undefined),
  straightenPhoto: (photoId) => invoke('photos:straighten', photoId),
  restoreStraightenBackup: (photoId) => invoke('photos:straightenRestore', photoId),
  deleteFace: (faceId) => invoke('ai:deleteFace', faceId).then(() => undefined),
  deletePerson: (personId) => invoke('ai:deletePerson', personId).then(() => undefined),
  getAgentProviderStatus: () =>
    invoke('ai:agentProviderStatus') as Promise<AgentProviderStatus>,
  getAiCapabilityStatus: () =>
    invoke('ai:capabilityStatus') as Promise<import('./shared/types').AiCapabilityStatus>,
  getOllamaModels: (baseUrl?: string) =>
    invoke('ai:ollamaModels', baseUrl) as Promise<import('./shared/types').OllamaModelsResult>,
  runAssistantChat: (request: AssistantChatRequest) =>
    invoke('ai:assistantChat', request) as Promise<AssistantChatResponse>,
  confirmAssistantAction: (request: AssistantConfirmRequest) =>
    invoke('ai:assistantConfirm', request) as Promise<AssistantConfirmResponse>,
  synthesizeAssistantTts: (text: string) =>
    invoke('ai:assistantTts', { text }) as Promise<{ audioBase64: string; mimeType: string }>,
  createAssistantVoiceSession: (request?: import('./shared/types').AssistantVoiceSessionRequest) =>
    invoke('ai:assistantVoiceSession', request ?? {}) as Promise<
      import('./shared/types').AssistantVoiceSessionResponse
    >,
  runAssistantVoiceTool: (payload: import('./shared/types').AssistantVoiceToolRequest) =>
    invoke('ai:assistantVoiceTool', payload) as Promise<AssistantChatResponse>,

  onScanProgress: (cb) => subscribeEvent('scan:progress', cb),
  onDupeProgress: (cb) => subscribeEvent('dupes:progress', cb),
  onOrganizeProgress: (cb) => subscribeEvent('organize:progress', cb),
  onAiProgress: (cb) => subscribeEvent('ai:progress', cb),
  onRepairProgress: (cb) => subscribeEvent('repair:progress', cb),
  onStraightenProgress: (cb) => subscribeEvent('straighten:progress', cb),
  onMetadataEmbedProgress: (cb) => subscribeEvent('metadata-embed:progress', cb),
  onPhoneBackupExportProgress: (cb) => subscribeEvent('phone-backup-export:progress', cb),
  onPhotosChanged: (cb) => subscribeEvent('photos:changed', () => cb()),
  onSettingsChanged: (cb) => subscribeEvent('settings:changed', () => cb()),
  onReviewQueueReady: (cb) => subscribeEvent('ai:reviewQueueReady', cb),
  onReviewDelta: (cb) => subscribeEvent('ai:reviewDelta', cb),
  onClusterProgress: (cb) => subscribeEvent('ai:clusterProgress', cb),
  onAutoAssignProgress: (cb) => subscribeEvent('ai:autoAssignProgress', cb),
};

export type Api = MediaManagerApi;
contextBridge.exposeInMainWorld('api', api);
ipcRenderer.once('startup:ready', () => {
  bootMark('preload:startup-ready-received');
  ipcReadyResolve?.();
});
contextBridge.exposeInMainWorld('runtimePlatform', process.platform);
contextBridge.exposeInMainWorld('electronFs', {
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
});
