import type { PatchablePagedStoreState } from './types';

export function createEmptyState<TItem, TSessionMeta>(
  sessionKey: string,
  sessionId: number,
  initialMeta: TSessionMeta,
): PatchablePagedStoreState<TItem, TSessionMeta> {
  return {
    sessionKey,
    sessionId,
    total: 0,
    meta: initialMeta,
    cells: new Map(),
    loadedPages: new Set(),
    cellRevision: 0,
    status: 'idle',
    error: null,
  };
}

export function resetSessionState<TItem, TSessionMeta>(
  prev: PatchablePagedStoreState<TItem, TSessionMeta>,
  sessionKey: string,
  initialMeta: TSessionMeta,
): PatchablePagedStoreState<TItem, TSessionMeta> {
  return {
    ...createEmptyState(sessionKey, prev.sessionId + 1, initialMeta),
    status: 'idle',
  };
}

export function applyBootstrapToState<TItem, TSessionMeta>(
  state: PatchablePagedStoreState<TItem, TSessionMeta>,
  total: number,
  meta: TSessionMeta,
  pageOffset: number,
  items: TItem[],
  pageSize: number,
): PatchablePagedStoreState<TItem, TSessionMeta> {
  const cells = new Map<number, TItem>();
  const loadedPages = new Set<number>();
  items.forEach((item, i) => {
    cells.set(pageOffset + i, item);
  });
  if (items.length > 0) {
    loadedPages.add(Math.floor(pageOffset / pageSize));
  }
  return {
    ...state,
    total,
    meta,
    cells,
    loadedPages,
    cellRevision: state.cellRevision + 1,
    status: 'ready',
    error: null,
  };
}

export function mergePageIntoState<TItem, TSessionMeta>(
  state: PatchablePagedStoreState<TItem, TSessionMeta>,
  pageNum: number,
  items: TItem[],
  pageSize: number,
): PatchablePagedStoreState<TItem, TSessionMeta> {
  if (state.loadedPages.has(pageNum)) return state;
  const offset = pageNum * pageSize;
  const cells = new Map(state.cells);
  items.forEach((item, i) => {
    cells.set(offset + i, item);
  });
  const loadedPages = new Set(state.loadedPages);
  loadedPages.add(pageNum);
  return {
    ...state,
    cells,
    loadedPages,
    cellRevision: state.cellRevision + 1,
  };
}

export function applyPatchToState<TItem, TSessionMeta>(
  state: PatchablePagedStoreState<TItem, TSessionMeta>,
  updates: TItem[],
  getItemId: (item: TItem) => string,
): PatchablePagedStoreState<TItem, TSessionMeta> {
  if (updates.length === 0) return state;
  const byId = new Map(updates.map((u) => [getItemId(u), u]));
  let changed = false;
  const cells = new Map(state.cells);
  for (const [idx, item] of cells) {
    const patch = byId.get(getItemId(item));
    if (patch) {
      cells.set(idx, patch);
      changed = true;
    }
  }
  if (!changed) return state;
  return { ...state, cells, cellRevision: state.cellRevision + 1 };
}

function shiftCellsDown<TItem>(cells: Map<number, TItem>, removedIndex: number): void {
  const toReindex: Array<[number, TItem]> = [];
  for (const [idx, item] of cells) {
    if (idx > removedIndex) toReindex.push([idx, item]);
    else if (idx === removedIndex) cells.delete(idx);
  }
  for (const [idx, item] of toReindex) {
    cells.delete(idx);
    cells.set(idx - 1, item);
  }
}

function shiftCellsUp<TItem>(cells: Map<number, TItem>, insertIndex: number): void {
  const toReindex: Array<[number, TItem]> = [];
  for (const [idx, item] of cells) {
    if (idx >= insertIndex) toReindex.push([idx, item]);
  }
  toReindex.sort((a, b) => b[0] - a[0]);
  for (const [idx, item] of toReindex) {
    cells.delete(idx);
    cells.set(idx + 1, item);
  }
}

export function applyRemovalsToState<TItem, TSessionMeta>(
  state: PatchablePagedStoreState<TItem, TSessionMeta>,
  removals: Array<{ id: string; index: number }>,
  pageSize: number,
): PatchablePagedStoreState<TItem, TSessionMeta> {
  if (removals.length === 0) return state;
  const sorted = [...removals].sort((a, b) => b.index - a.index);
  const cells = new Map(state.cells);
  let total = state.total;
  for (const { index } of sorted) {
    if (index < 0 || index >= total) {
      total = Math.max(0, total - 1);
      continue;
    }
    shiftCellsDown(cells, index);
    total -= 1;
  }
  const loadedPages = invalidateTailPages(state.loadedPages, cells, pageSize, total);
  return {
    ...state,
    cells,
    loadedPages,
    total,
    cellRevision: state.cellRevision + 1,
  };
}

export function applyInsertsToState<TItem, TSessionMeta>(
  state: PatchablePagedStoreState<TItem, TSessionMeta>,
  inserts: Array<{ item: TItem; index: number }>,
  pageSize: number,
): PatchablePagedStoreState<TItem, TSessionMeta> {
  if (inserts.length === 0) return state;
  const sorted = [...inserts].sort((a, b) => b.index - a.index);
  const cells = new Map(state.cells);
  let total = state.total;
  for (const { item, index } of sorted) {
    const clampedIndex = Math.max(0, Math.min(index, total));
    shiftCellsUp(cells, clampedIndex);
    cells.set(clampedIndex, item);
    total += 1;
  }
  const loadedPages = invalidateTailPages(state.loadedPages, cells, pageSize, total);
  return {
    ...state,
    cells,
    loadedPages,
    total,
    cellRevision: state.cellRevision + 1,
  };
}

function invalidateTailPages<TItem>(
  loadedPages: Set<number>,
  cells: Map<number, TItem>,
  pageSize: number,
  total: number,
): Set<number> {
  const maxPage = total > 0 ? Math.floor((total - 1) / pageSize) : 0;
  const next = new Set<number>();
  for (const page of loadedPages) {
    const pageStart = page * pageSize;
    const pageEnd = pageStart + pageSize;
    let hasCell = false;
    for (const idx of cells.keys()) {
      if (idx >= pageStart && idx < pageEnd && idx < total) {
        hasCell = true;
        break;
      }
    }
    if (hasCell && page <= maxPage) next.add(page);
  }
  return next;
}

export function evictOutsideState<TItem, TSessionMeta>(
  state: PatchablePagedStoreState<TItem, TSessionMeta>,
  anchorIndex: number,
  pageSize: number,
  bufferPages: number,
  getItemId: (item: TItem) => string,
): { state: PatchablePagedStoreState<TItem, TSessionMeta>; evictedIds: string[] } {
  const buffer = pageSize * bufferPages;
  const keepStart = Math.max(0, anchorIndex - buffer);
  const keepEnd = anchorIndex + buffer;
  const evictedIds: string[] = [];
  const cells = new Map<number, TItem>();
  for (const [idx, item] of state.cells) {
    if (idx >= keepStart && idx <= keepEnd) {
      cells.set(idx, item);
    } else {
      evictedIds.push(getItemId(item));
    }
  }
  if (evictedIds.length === 0) return { state, evictedIds: [] };

  const loadedPages = new Set<number>();
  for (const idx of cells.keys()) {
    loadedPages.add(Math.floor(idx / pageSize));
  }
  return {
    state: {
      ...state,
      cells,
      loadedPages,
      cellRevision: state.cellRevision + 1,
    },
    evictedIds,
  };
}

export function buildCellIndexById<TItem>(
  cells: Map<number, TItem>,
  getItemId: (item: TItem) => string,
): Map<string, number> {
  const map = new Map<string, number>();
  for (const [idx, item] of cells) {
    map.set(getItemId(item), idx);
  }
  return map;
}

export function findCellIndexById<TItem>(
  cells: Map<number, TItem>,
  id: string,
  getItemId: (item: TItem) => string,
  indexById?: Map<string, number>,
): number | undefined {
  const hit = indexById?.get(id);
  if (hit !== undefined) return hit;
  for (const [idx, item] of cells) {
    if (getItemId(item) === id) return idx;
  }
  return undefined;
}

export function loadedCellIds<TItem>(
  cells: Map<number, TItem>,
  getItemId: (item: TItem) => string,
): string[] {
  const indices = [...cells.keys()].sort((a, b) => a - b);
  return indices.map((i) => getItemId(cells.get(i)!));
}
