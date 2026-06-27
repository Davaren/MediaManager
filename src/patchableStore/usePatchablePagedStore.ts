import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
import {
  applyBootstrapToState,
  applyInsertsToState,
  applyPatchToState,
  applyRemovalsToState,
  buildCellIndexById,
  createEmptyState,
  evictOutsideState,
  findCellIndexById,
  loadedCellIds,
  mergePageIntoState,
  resetSessionState,
} from './patchablePagedStore';
import { isSubscriberSkipped } from '../orchestration/bypass';
import { bootMark } from '../shared/bootLog';
import type {
  PatchablePagedStoreConfig,
  PatchablePagedStoreController,
  PatchablePagedStoreState,
} from './types';
import { WINDOW_BUFFER_PAGES as DEFAULT_BUFFER_PAGES } from './types';

export interface UsePatchablePagedStoreOptions {
  enabled?: boolean;
  bufferPages?: number;
  initialMeta?: TSessionMeta;
}

export interface UsePatchablePagedStoreResult<TItem, TSessionMeta>
  extends PatchablePagedStoreController<TItem, TSessionMeta> {
  loading: boolean;
  loadingWindow: boolean;
}

function needsInitialBootstrap<TItem, TSessionMeta>(
  state: PatchablePagedStoreState<TItem, TSessionMeta>,
  sessionKey: string,
): boolean {
  if (state.sessionKey !== sessionKey) return true;
  if (state.status === 'bootstrapping' || state.status === 'fetching') return false;
  if (state.status === 'idle') return true;
  return false;
}

export function usePatchablePagedStore<TItem, TQuery, TSessionMeta>(
  config: PatchablePagedStoreConfig<TItem, TQuery, TSessionMeta>,
  query: TQuery,
  options: UsePatchablePagedStoreOptions = {},
): UsePatchablePagedStoreResult<TItem, TSessionMeta> {
  const { enabled = true, bufferPages = DEFAULT_BUFFER_PAGES, initialMeta: initialMetaOption } = options;
  const sessionKey = config.sessionKey(query);
  const pageSize = config.pageSize;

  const emptyMeta = useMemo(
    () => initialMetaOption ?? ({} as TSessionMeta),
    [initialMetaOption],
  );

  const [state, setState] = useState<PatchablePagedStoreState<TItem, TSessionMeta>>(() =>
    createEmptyState(sessionKey, 0, emptyMeta),
  );

  const stateRef = useRef(state);
  stateRef.current = state;

  const queryRef = useRef(query);
  queryRef.current = query;

  const configRef = useRef(config);
  configRef.current = config;

  const inFlightRef = useRef<Promise<void> | null>(null);
  const fetchGenRef = useRef(0);
  const prevSessionKeyRef = useRef(sessionKey);
  const initialWindowFetchDoneRef = useRef(false);

  const loading = state.status === 'bootstrapping';
  const loadingWindow = state.status === 'fetching';

  useEffect(() => {
    if (!enabled) return;

    const keyChanged = prevSessionKeyRef.current !== sessionKey;
    prevSessionKeyRef.current = sessionKey;

    if (keyChanged || stateRef.current.sessionKey !== sessionKey) {
      initialWindowFetchDoneRef.current = false;
      setState((prev) => resetSessionState(prev, sessionKey, emptyMeta));
    }
  }, [enabled, sessionKey, emptyMeta]);

  const runBootstrap = useCallback(
    async (mode: 'hard' | 'refresh') => {
      if (isSubscriberSkipped('gridBootstrap') && initialWindowFetchDoneRef.current) return;
      if (inFlightRef.current) return;

      const gen = ++fetchGenRef.current;
      const pagesToReload =
        mode === 'refresh' ? [...stateRef.current.loadedPages].sort((a, b) => a - b) : [];

      setState((prev) => ({
        ...prev,
        status: mode === 'refresh' ? 'fetching' : 'bootstrapping',
        error: null,
      }));

      const run = async () => {
        try {
          const cfg = configRef.current;
          const q = queryRef.current;
          if (mode === 'hard') bootMark('renderer:grid-bootstrap:start');
          const result = await cfg.bootstrap(q);
          if (mode === 'hard') bootMark('renderer:grid-bootstrap:done', { total: result.total });
          if (gen !== fetchGenRef.current) return;
          cfg.onItemsLoaded?.(result.page.items);

          setState((prev) => {
            const base =
              mode === 'refresh'
                ? { ...prev, cells: new Map<number, TItem>(), loadedPages: new Set<number>() }
                : prev;
            const next = applyBootstrapToState(
              base,
              result.total,
              result.meta,
              result.page.offset,
              result.page.items,
              pageSize,
            );
            return mode === 'refresh'
              ? { ...next, sessionId: prev.sessionId, status: 'ready' as const }
              : next;
          });

          if (mode === 'refresh') {
            for (const pageNum of pagesToReload) {
              if (pageNum === 0) continue;
              const cfgInner = configRef.current;
              const items = await cfgInner.fetchPage(queryRef.current, pageNum);
              if (gen !== fetchGenRef.current) return;
              cfgInner.onItemsLoaded?.(items);
              setState((prev) => mergePageIntoState(prev, pageNum, items, pageSize));
            }
          }
          initialWindowFetchDoneRef.current = true;
        } catch (e) {
          if (gen !== fetchGenRef.current) return;
          setState((prev) => ({
            ...prev,
            status: 'error',
            error: e instanceof Error ? e.message : String(e),
          }));
        }
      };

      const promise = run();
      inFlightRef.current = promise;
      try {
        await promise;
      } finally {
        if (inFlightRef.current === promise) inFlightRef.current = null;
      }
    },
    [pageSize],
  );

  const bootstrap = useCallback(async () => {
    await runBootstrap('hard');
  }, [runBootstrap]);

  const refreshBootstrap = useCallback(async () => {
    await runBootstrap('refresh');
  }, [runBootstrap]);

  useEffect(() => {
    if (!enabled) return;
    if (isSubscriberSkipped('gridBootstrap') && initialWindowFetchDoneRef.current) return;
    if (!needsInitialBootstrap(stateRef.current, sessionKey)) return;
    void bootstrap();
  }, [enabled, sessionKey, bootstrap, state.status, state.total, state.cells.size, state.sessionKey]);

  const ensurePage = useCallback(
    async (pageNum: number) => {
      if (pageNum < 0) return;
      if (isSubscriberSkipped('gridWindowFetch') && initialWindowFetchDoneRef.current && pageNum > 0) {
        return;
      }
      const s = stateRef.current;
      if (s.loadedPages.has(pageNum)) return;
      if (s.status === 'bootstrapping') return;

      const run = async () => {
        setState((prev) => ({ ...prev, status: 'fetching' }));
        try {
          const cfg = configRef.current;
          const items = await cfg.fetchPage(queryRef.current, pageNum);
          cfg.onItemsLoaded?.(items);
          setState((prev) => mergePageIntoState(prev, pageNum, items, pageSize));
          if (pageNum === 0) initialWindowFetchDoneRef.current = true;
        } finally {
          setState((prev) =>
            prev.status === 'fetching' ? { ...prev, status: 'ready' } : prev,
          );
        }
      };

      if (inFlightRef.current) await inFlightRef.current;
      const promise = run();
      inFlightRef.current = promise;
      try {
        await promise;
      } finally {
        if (inFlightRef.current === promise) inFlightRef.current = null;
      }
    },
    [pageSize],
  );

  const ensureIndexRange = useCallback(
    async (start: number, end: number) => {
      const s = stateRef.current;
      const cap = s.total;
      const clampedStart = Math.max(0, Math.min(start, cap));
      const clampedEnd = Math.max(clampedStart, Math.min(end, cap));
      if (clampedEnd <= clampedStart) return;

      const firstPage = Math.floor(clampedStart / pageSize);
      const lastPage = Math.floor((clampedEnd - 1) / pageSize);
      for (let p = firstPage; p <= lastPage; p++) {
        await ensurePage(p);
      }
    },
    [ensurePage, pageSize],
  );

  const ensureLoadedIndex = useCallback(
    async (flatIndex: number) => {
      await ensureIndexRange(
        Math.max(0, flatIndex - pageSize),
        Math.min(stateRef.current.total, flatIndex + pageSize + 1),
      );
    },
    [ensureIndexRange, pageSize],
  );

  const evictOutside = useCallback(
    (anchorIndex: number) => {
      if (isSubscriberSkipped('gridEviction')) return;
      const cfg = configRef.current;
      setState((prev) => {
        const { state: next, evictedIds } = evictOutsideState(
          prev,
          anchorIndex,
          pageSize,
          bufferPages,
          cfg.getItemId,
        );
        if (evictedIds.length > 0) cfg.onItemsEvicted?.(evictedIds);
        return next;
      });
    },
    [pageSize, bufferPages],
  );

  const applyPatch = useCallback((updates: TItem[]) => {
    const cfg = configRef.current;
    setState((prev) => applyPatchToState(prev, updates, cfg.getItemId));
    cfg.onItemsLoaded?.(updates);
  }, []);

  const applyRemove = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const cfg = configRef.current;
      const s = stateRef.current;
      const indexById = buildCellIndexById(s.cells, cfg.getItemId);
      const removals: Array<{ id: string; index: number }> = [];
      const unresolved: string[] = [];

      for (const id of ids) {
        const fromCell = findCellIndexById(s.cells, id, cfg.getItemId, indexById);
        if (fromCell !== undefined) {
          removals.push({ id, index: fromCell });
        } else {
          unresolved.push(id);
        }
      }

      if (unresolved.length > 0 && cfg.resolveIndices) {
        const resolved = await cfg.resolveIndices(queryRef.current, unresolved);
        for (const id of unresolved) {
          const idx = resolved[id];
          if (idx !== undefined) removals.push({ id, index: idx });
        }
      }

      if (removals.length === 0) return;

      setState((prev) => applyRemovalsToState(prev, removals, pageSize));
      cfg.onItemsEvicted?.(ids);
    },
    [pageSize],
  );

  const applyInsert = useCallback(
    async (items: TItem[]) => {
      if (items.length === 0) return;
      const cfg = configRef.current;
      const ids = items.map((item) => cfg.getItemId(item));
      let indices: Record<string, number> = {};

      if (cfg.resolveIndices) {
        indices = await cfg.resolveIndices(queryRef.current, ids);
      }

      const inserts = items
        .map((item) => {
          const id = cfg.getItemId(item);
          const index = indices[id];
          return index !== undefined ? { item, index } : null;
        })
        .filter((x): x is { item: TItem; index: number } => x != null);

      if (inserts.length > 0) {
        setState((prev) => applyInsertsToState(prev, inserts, pageSize));
        cfg.onItemsLoaded?.(items);
      } else {
        setState((prev) => ({
          ...prev,
          total: prev.total + items.length,
          cellRevision: prev.cellRevision + 1,
        }));
      }
    },
    [pageSize],
  );

  const refreshMeta = useCallback(async () => {
    const cfg = configRef.current;
    if (!cfg.refreshMeta) return;
    const meta = await cfg.refreshMeta(queryRef.current);
    setState((prev) => ({ ...prev, meta, cellRevision: prev.cellRevision + 1 }));
  }, []);

  const getCell = useCallback((index: number) => stateRef.current.cells.get(index), []);

  const getLoadedScopeIds = useCallback(() => {
    const cfg = configRef.current;
    return loadedCellIds(stateRef.current.cells, cfg.getItemId);
  }, []);

  const findCellById = useCallback((id: string) => {
    const cfg = configRef.current;
    for (const item of stateRef.current.cells.values()) {
      if (cfg.getItemId(item) === id) return item;
    }
    return undefined;
  }, []);

  const loadedCount = state.cells.size;

  return {
    sessionKey: state.sessionKey,
    sessionId: state.sessionId,
    total: state.total,
    meta: state.meta,
    cellRevision: state.cellRevision,
    loadedCount,
    status: state.status,
    error: state.error,
    loading,
    loadingWindow,
    getCell,
    getLoadedScopeIds,
    findCellById,
    bootstrap,
    refreshBootstrap,
    ensurePage,
    ensureIndexRange,
    ensureLoadedIndex,
    evictOutside,
    applyPatch,
    applyRemove,
    applyInsert,
    refreshMeta,
  };
}

export function usePatchablePagedStoreRef<TItem, TSessionMeta>(
  ref: Ref<PatchablePagedStoreController<TItem, TSessionMeta> | null> | undefined,
  store: PatchablePagedStoreController<TItem, TSessionMeta>,
): void {
  useImperativeHandle(ref, () => store, [store]);
}
