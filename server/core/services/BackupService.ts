import type {
  DownloadPhotosResult,
  ManagedLocation,
  PhoneBrowserCapabilities,
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessageLink,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
  PhoneBrowserHistoryEntry,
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
import { exportPhoneBackupToFolder } from '../backups/export/backupExport';
import type { MediaManagerDeps } from './deps';
import type { ScanService } from './ScanService';

export class BackupService {
  constructor(
    private deps: MediaManagerDeps,
    private scan: ScanService,
  ) {}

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

  getPhotoMessageLink(photoId: string): PhoneMessageLink | null {
    return this.deps.phoneBrowser.getPhotoMessageLink(photoId);
  }

  async exportPhoneBackup(locationId: string, destDir: string): Promise<PhoneBackupExportResult> {
    const location = await this.ensurePhoneBrowserReady(locationId);
    const photos: PhotoRecord[] = [];
    this.deps.index.forEachByLocation(locationId, (p) => photos.push(p));
    return exportPhoneBackupToFolder(
      location,
      this.deps.phoneBrowser,
      (id) => this.scan.getLocationById(id),
      () => photos,
      (id) => this.deps.index.get(id),
      destDir,
    );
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
