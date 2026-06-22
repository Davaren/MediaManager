import type { HashStore } from '../../../../src/shared/hashStore.types';
import type {
  PhoneBackupExportProgress,
  ManagedLocation,
  PhoneBackupExportResult,
  PhotoRecord,
} from '../../../../src/shared/types';
import type { PhoneBrowserService } from '../phone/service';
import type { PhoneBrowseExportData } from './html';
import type { MediaDedupContext } from './mediaDedup';

export type PhoneBackupExportMode = 'single' | 'merge';

export interface PhoneBackupExportRequest {
  sourceLocations: ManagedLocation[];
  parentDir: string;
  folderName?: string;
  onProgress?: (progress: PhoneBackupExportProgress) => void;
  isCancelled?: () => boolean;
}

export interface PhoneBackupExportEngineDeps {
  phoneBrowser: PhoneBrowserService;
  hashStore: HashStore;
  getLocation: (locationId: string) => ManagedLocation | undefined;
  getPhotosForLocation: (locationId: string) => PhotoRecord[];
  getPhoto: (photoId: string) => PhotoRecord | undefined;
  preserveAppleOriginalsOnExport?: boolean;
}

export interface PhoneBackupExportContext extends PhoneBackupExportEngineDeps {
  mode: PhoneBackupExportMode;
  sources: ManagedLocation[];
  rootDir: string;
  dedup?: MediaDedupContext;
  browseData: PhoneBrowseExportData;
  exported: { category: string; count: number }[];
  errors: { category: string; detail: string }[];
  media: { saved: number; skippedDupes: number; failed: number };
  onProgress?: (progress: PhoneBackupExportProgress) => void;
  isCancelled?: () => boolean;
}

export type PhoneBackupExportEngineResult = Omit<PhoneBackupExportResult, 'locationId'>;
