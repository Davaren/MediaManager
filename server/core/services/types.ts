export type EventChannel =
  | 'scan:progress'
  | 'dupes:progress'
  | 'organize:progress'
  | 'ai:progress'
  | 'repair:progress'
  | 'straighten:progress'
  | 'metadata-embed:progress'
  | 'phone-backup-export:progress'
  | 'photos:changed'
  | 'settings:changed'
  | 'ai:reviewQueueReady'
  | 'ai:reviewDelta'
  | 'ai:clusterProgress'
  | 'ai:autoAssignProgress';

export type TrashItemFn = (filePath: string) => Promise<void>;

export interface MediaFileResult {
  path: string;
  contentType?: string;
}
