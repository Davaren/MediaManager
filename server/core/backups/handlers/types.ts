import type {
  ManagedLocation,
  PhoneBrowserSource,
  PhotoRecord,
  ScanProgress,
} from '../../../../src/shared/types';
import type { PhotoIndex } from '../../store';
import type { ScanLocationOptions } from '../../scanner';
import type { BackupSession, DetectedLocation } from '../types';

export type {
  BackupHandlerId,
  PhoneDbKey,
  PhonePlatformId,
  IosManifestFormat,
} from '../../../../src/shared/types';
import type { BackupHandlerId, PhoneDbKey } from '../../../../src/shared/types';

export type PhoneDbPaths = Partial<Record<PhoneDbKey, string | null>>;

export type ScanProgressFn = (p: ScanProgress) => void;

export interface BackupHandler {
  readonly id: BackupHandlerId;
  readonly kind:
    | 'ios-backup'
    | 'android-backup'
    | 'takeout-backup'
    | 'smart-switch-backup'
    | 'icloud-backup';

  detect(inputPath: string): DetectedLocation | null;
  initSession(path: string, locationId: string): Promise<BackupSession>;
  unlockSession(path: string, locationId: string, password: string): Promise<BackupSession>;
  ensureSession(location: ManagedLocation): Promise<BackupSession>;

  scan(
    location: ManagedLocation,
    index: PhotoIndex,
    onProgress: ScanProgressFn,
    options?: ScanLocationOptions,
  ): Promise<void>;
  resolvePhotoPath(
    photo: PhotoRecord,
    location: ManagedLocation,
    session: BackupSession,
  ): Promise<string>;
}

export interface BrowserHistoryDbRef {
  dbPath: string;
  source: PhoneBrowserSource;
  sourceLabel: string;
  relativePath: string;
}

export interface MediaEntry {
  fileID: string;
  relativePath: string;
  domain: string;
  source?: import('../../../../src/shared/types').BackupMediaSource;
  mbdbMeta?: {
    size?: number;
    mtimeMs?: number;
    protectionClass?: number;
    wrappedKey?: Buffer;
  };
}

export interface ManifestFileRef {
  fileID: string;
  relativePath: string;
  fileBlob: Buffer | null;
  protectionClass?: number;
  wrappedKeyB64?: string;
}

export interface AppSandboxListing {
  domain: string;
  bundleId: string;
  fileCount: number;
}

export interface AppDirectoryListing {
  entries: {
    name: string;
    relativePath: string;
    isDirectory: boolean;
    size?: number;
    mtimeMs?: number;
  }[];
  hasMore: boolean;
}

export interface ManifestAdapter {
  queryMedia(): MediaEntry[];
  findFile(relativePath: string, domain?: string): ManifestFileRef | null;
  findFileLike(pathPattern: string, domain?: string): ManifestFileRef | null;
  findMailDb(): ManifestFileRef | null;
  resolveBlobPath(fileID: string): string | null;
  listAppSandboxes(): AppSandboxListing[];
  listFilesInDomain(
    domain: string,
    pathPrefix: string,
    opts?: { limit?: number; offset?: number },
  ): AppDirectoryListing;
  close(): void;
}
