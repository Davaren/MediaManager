import type { HashStore } from '../hashStore';
import type { getMetadataStore } from '../metadata';
import type { PhotoIndex } from '../store';
import type { SettingsStore } from '../store';
import type { BackupPasswordStore } from '../backupPasswordStore';
import type { PhoneBrowserService } from '../backups/phone/service';
import type { TrashItemFn } from './types';
import type { Repositories } from '../repositories';

export type EventEmitter = (channel: import('./types').EventChannel, payload: unknown) => void;

export interface MediaManagerDeps {
  settings: SettingsStore;
  hashStore: HashStore;
  index: PhotoIndex;
  metadataStore: ReturnType<typeof getMetadataStore>;
  repositories: Repositories;
  trashItem: TrashItemFn;
  passwordStore: BackupPasswordStore;
  phoneBrowser: PhoneBrowserService;
  emit: EventEmitter;
  scheduleReviewQueueRebuild?: (delayMs?: number) => void;
}
