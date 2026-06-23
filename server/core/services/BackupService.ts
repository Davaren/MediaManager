import type {
  DownloadPhotosResult,
  ManagedLocation,
  PhoneBrowserCapabilities,
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneChatSummary,
  PhoneContact,
  PhoneContactMediaResult,
  PhoneEmail,
  PhoneMessageLink,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
  PhoneBrowserHistoryEntry,
  PhoneCallEntry,
  PhoneVoicemailEntry,
  PhoneAppChatSummary,
  PhoneAppFilesResult,
  PhoneAppMessagesQuery,
  PhoneAppMessagesResult,
  PhoneAppReaderKind,
  PhoneAppSummary,
  PhoneBackupExportOptions,
  PhoneBackupExportProgress,
  PhoneBackupExportResult,
  PhotoRecord,
} from '../../../src/shared/types';
import { isBackupLocation } from '../backups/detect';
import {
  downloadBackupPhotoToFile,
  downloadBackupPhotosToFolder,
} from '../downloadPhotos';
import {
  getBackupSession,
  setBackupSession,
} from '../backups/session';
import { getHandlerForKindAndPath } from '../backups/handlers/registry';
import { runPhoneBackupExport } from '../backups/export/runPhoneBackupExport';
import { normalizePathForCompare } from '../pathNormalize';
import type { MediaManagerDeps } from './deps';
import type { ScanService } from './ScanService';

export class BackupService {
  private exportCancelRequested = false;

  constructor(
    private deps: MediaManagerDeps,
    private scan: ScanService,
  ) {}

  cancelPhoneBackupExport(): void {
    this.exportCancelRequested = true;
  }

  async downloadBackupPhotos(photoIds: string[], destDir: string): Promise<DownloadPhotosResult> {
    const photos: PhotoRecord[] = [];
    const failed: { id: string; error: string }[] = [];
    for (const id of photoIds) {
      try {
        photos.push(...this.assertBackupPhotos([id]));
      } catch (err) {
        failed.push({ id, error: err instanceof Error ? err.message : String(err) });
      }
    }
    const result = await downloadBackupPhotosToFolder(
      photos,
      (id) => this.scan.getLocationById(id),
      destDir,
      {
        preserveAppleOriginals: this.deps.settings.get().preserveAppleOriginalsOnExport !== false,
        index: this.deps.index,
      },
    );
    return { saved: result.saved, failed: [...failed, ...result.failed] };
  }

  async downloadBackupPhotoToPath(photoId: string, destFilePath: string): Promise<DownloadPhotosResult> {
    const [photo] = this.assertBackupPhotos([photoId]);
    const location = this.scan.getLocationById(photo.locationId);
    try {
      const savedPath = await downloadBackupPhotoToFile(photo, location, destFilePath);
      return { saved: [savedPath], failed: [] };
    } catch (err) {
      return {
        saved: [],
        failed: [{ id: photoId, error: err instanceof Error ? err.message : String(err) }],
      };
    }
  }

  async getPhoneCapabilities(locationId: string): Promise<PhoneBrowserCapabilities> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.getCapabilities(location);
  }

  async getPhoneChats(locationId: string, search?: string): Promise<PhoneChatSummary[]> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.listChats(location, search);
  }

  async getPhoneMessages(locationId: string, query: PhoneMessagesQuery): Promise<PhoneMessagesResult> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.getMessages(location, query);
  }

  async getPhoneContacts(locationId: string, search?: string): Promise<PhoneContact[]> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.listContacts(location, search);
  }

  async getPhoneContactMedia(
    locationId: string,
    contactId: string,
  ): Promise<PhoneContactMediaResult> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.listContactMedia(location, contactId);
  }

  async resolveContactAvatar(
    locationId: string,
    contactId: string,
  ): Promise<{ path: string; contentType: string } | null> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.resolveContactAvatar(location, contactId);
  }

  async getPhoneCalendarEvents(
    locationId: string,
    query: PhoneCalendarQuery,
  ): Promise<PhoneCalendarEvent[]> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.listCalendarEvents(location, query);
  }

  async getPhoneNotes(locationId: string, search?: string): Promise<PhoneNote[]> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.listNotes(location, search);
  }

  async getPhoneMail(locationId: string, search?: string): Promise<PhoneEmail[]> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.listMail(location, search);
  }

  async getPhoneBrowserHistory(
    locationId: string,
    search?: string,
  ): Promise<PhoneBrowserHistoryEntry[]> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.listBrowserHistory(location, search);
  }

  async getPhoneCalls(locationId: string, search?: string): Promise<PhoneCallEntry[]> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.listCalls(location, search);
  }

  async getPhoneVoicemail(locationId: string, search?: string): Promise<PhoneVoicemailEntry[]> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.listVoicemail(location, search);
  }

  async getPhoneApps(locationId: string): Promise<PhoneAppSummary[]> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.getAppDataService().listApps(location);
  }

  async getPhoneAppFiles(
    locationId: string,
    appId: string,
    pathPrefix?: string,
    opts?: { limit?: number; offset?: number },
  ): Promise<PhoneAppFilesResult> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.getAppDataService().listAppFiles(location, appId, pathPrefix ?? '', opts);
  }

  async resolvePhoneAppFile(
    locationId: string,
    appId: string,
    relativePath: string,
  ): Promise<string> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.getAppDataService().resolveAppFile(location, appId, relativePath);
  }

  async getPhoneAppChats(
    locationId: string,
    app: PhoneAppReaderKind,
    search?: string,
  ): Promise<PhoneAppChatSummary[]> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.getAppDataService().listAppChats(location, app, search);
  }

  async getPhoneAppMessages(
    locationId: string,
    app: PhoneAppReaderKind,
    query: PhoneAppMessagesQuery,
  ): Promise<PhoneAppMessagesResult> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.getAppDataService().getAppMessages(location, app, query);
  }

  async resolveVoicemailAudio(
    locationId: string,
    entryId: string,
  ): Promise<{ path: string; contentType: string } | null> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    return this.deps.phoneBrowser.resolveVoicemailAudioPath(location, entryId);
  }

  getPhotoMessageLink(photoId: string): PhoneMessageLink | null {
    return this.deps.phoneBrowser.getPhotoMessageLink(photoId);
  }

  async exportPhoneBackups(options: PhoneBackupExportOptions): Promise<PhoneBackupExportResult> {
    const { sourceLocationIds, parentDir, folderName, registerAsLocation } = options;
    if (sourceLocationIds.length === 0) {
      throw new Error('Select at least one phone backup.');
    }

    const sourceLocations: ManagedLocation[] = [];
    for (const id of sourceLocationIds) {
      sourceLocations.push(await this.ensurePhoneBrowserReady(id));
    }

    const shouldRegister =
      registerAsLocation ?? sourceLocationIds.length >= 2;

    this.exportCancelRequested = false;
    const emit = this.deps.emit;

    const reportProgress = (progress: PhoneBackupExportProgress) => {
      emit('phone-backup-export:progress', progress);
    };

    const exportResult = await runPhoneBackupExport(
      {
        sourceLocations,
        parentDir,
        folderName,
        onProgress: reportProgress,
        isCancelled: () => this.exportCancelRequested,
      },
      {
        phoneBrowser: this.deps.phoneBrowser,
        hashStore: this.deps.hashStore,
        getLocation: (id) => this.scan.getLocationById(id),
        getPhotosForLocation: (locationId) => {
          const photos: PhotoRecord[] = [];
          this.deps.index.forEachByLocation(locationId, (p) => photos.push(p));
          return photos;
        },
        getPhoto: (id) => this.deps.index.get(id),
        preserveAppleOriginalsOnExport:
          this.deps.settings.get().preserveAppleOriginalsOnExport !== false,
      },
    );

    if (!shouldRegister) {
      reportProgress({
        phase: 'done',
        done: 1,
        total: 1,
        label: 'Export complete',
      });
      return exportResult;
    }

    reportProgress({
      phase: 'registering',
      done: 0,
      total: 1,
      label: 'Registering location',
    });

    const settings = await this.scan.addLocation(exportResult.rootDir);
    const mergedLocation = settings.locations.find(
      (loc) => normalizePathForCompare(loc.path) === normalizePathForCompare(exportResult.rootDir),
    );
    if (!mergedLocation) {
      throw new Error('Export folder was created but could not be registered as a location.');
    }

    reportProgress({
      phase: 'done',
      done: 1,
      total: 1,
      label: 'Done',
    });

    return {
      ...exportResult,
      locationId: mergedLocation.id,
    };
  }

  private assertBackupPhotos(photoIds: string[]): PhotoRecord[] {
    const photos: PhotoRecord[] = [];
    for (const id of photoIds) {
      const photo = this.deps.index.get(id);
      if (!photo) throw new Error(`Photo not found: ${id}`);
      const location = this.scan.getLocationById(photo.locationId);
      if (!location || !isBackupLocation(location.kind)) {
        throw new Error('Download is only available for items from a phone backup.');
      }
      photos.push(photo);
    }
    return photos;
  }

  private async ensurePhoneBrowserReady(id: string): Promise<ManagedLocation> {
    const location = this.scan.getManagedLocation(id);

    if (!isBackupLocation(location.kind)) {
      throw new Error('Not a phone backup location.');
    }
    if (location.backupMeta?.locked) {
      throw new Error('Backup is locked. Unlock it first.');
    }
    if (!getBackupSession(location.id)) {
      const handler = getHandlerForKindAndPath(location.kind, location.path);
      if (!handler) throw new Error('No backup handler for this location.');
      if (location.kind === 'android-backup') {
        throw new Error('Backup session not initialized. Scan this backup first.');
      }
      const session = await handler.ensureSession(location);
      setBackupSession(location.id, session);
    }
    return location;
  }
}
