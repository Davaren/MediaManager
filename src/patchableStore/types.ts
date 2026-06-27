/**
 * Generic session-scoped, page-addressed store with surgical patch/remove/insert mutations.
 * Domain adapters (e.g. libraryGrid) supply fetch/bootstrap via PatchablePagedStoreConfig.
 */

export type PatchableStoreStatus = 'idle' | 'bootstrapping' | 'ready' | 'fetching' | 'error';

export interface PatchablePagedStoreConfig<TItem, TQuery, TSessionMeta = unknown> {
  sessionKey: (query: TQuery) => string;
  pageSize: number;
  getItemId: (item: TItem) => string;

  bootstrap: (query: TQuery) => Promise<{
    total: number;
    meta: TSessionMeta;
    page: { offset: number; items: TItem[] };
  }>;
  fetchPage: (query: TQuery, pageNum: number) => Promise<TItem[]>;
  resolveIndices?: (query: TQuery, ids: string[]) => Promise<Record<string, number>>;

  onItemsLoaded?: (items: TItem[]) => void;
  onItemsEvicted?: (ids: string[]) => void;
  refreshMeta?: (query: TQuery) => Promise<TSessionMeta>;
}

export interface PatchablePagedStoreState<TItem, TSessionMeta = unknown> {
  sessionKey: string;
  sessionId: number;
  total: number;
  meta: TSessionMeta;
  cells: Map<number, TItem>;
  loadedPages: Set<number>;
  cellRevision: number;
  status: PatchableStoreStatus;
  error: string | null;
}

export interface PatchablePagedStoreController<TItem, TSessionMeta = unknown> {
  sessionKey: string;
  sessionId: number;
  total: number;
  meta: TSessionMeta;
  cellRevision: number;
  loadedCount: number;
  status: PatchableStoreStatus;
  error: string | null;

  getCell: (index: number) => TItem | undefined;
  /** Loaded cell ids in ascending flat-index order — O(loaded), not O(total). */
  getLoadedScopeIds: () => string[];
  /** Find a loaded item by id — O(loaded). */
  findCellById: (id: string) => TItem | undefined;
  bootstrap: () => Promise<void>;
  /** Re-fetch totals/meta and reload loaded pages without a full session reset. */
  refreshBootstrap: () => Promise<void>;
  ensurePage: (pageNum: number) => Promise<void>;
  ensureIndexRange: (start: number, end: number) => Promise<void>;
  ensureLoadedIndex: (flatIndex: number) => Promise<void>;
  evictOutside: (anchorIndex: number) => void;

  applyPatch: (updates: TItem[]) => void;
  applyRemove: (ids: string[]) => Promise<void>;
  applyInsert: (items: TItem[]) => Promise<void>;
  refreshMeta: () => Promise<void>;
}

export interface PatchableSyncDelta<TItem> {
  patches?: TItem[];
  removeIds?: string[];
  insertItems?: TItem[];
  reset?: boolean;
}

export const WINDOW_BUFFER_PAGES = 3;
