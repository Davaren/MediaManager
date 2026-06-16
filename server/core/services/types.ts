export type EventChannel =
  | 'scan:progress'
  | 'dupes:progress'
  | 'organize:progress'
  | 'ai:progress'
  | 'repair:progress'
  | 'straighten:progress'
  | 'photos:changed'
  | 'ai:reviewQueueReady'
  | 'ai:reviewDelta'
  | 'ai:clusterProgress';

export type TrashItemFn = (filePath: string) => Promise<void>;

export interface MediaFileResult {
  path: string;
  contentType?: string;
}
