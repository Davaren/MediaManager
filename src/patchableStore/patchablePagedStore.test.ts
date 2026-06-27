import { describe, expect, it } from 'vitest';
import {
  applyBootstrapToState,
  applyPatchToState,
  applyRemovalsToState,
  applyInsertsToState,
  buildCellIndexById,
  createEmptyState,
  mergePageIntoState,
  resetSessionState,
} from './patchablePagedStore';

type Item = { id: string; name: string };

const getId = (item: Item) => item.id;
const pageSize = 4;

describe('patchablePagedStore', () => {
  it('bootstraps first page into cells', () => {
    const base = createEmptyState<Item, { boundaries: string[] }>('k', 0, { boundaries: [] });
    const next = applyBootstrapToState(
      base,
      10,
      { boundaries: ['a'] },
      0,
      [
        { id: 'p1', name: 'One' },
        { id: 'p2', name: 'Two' },
      ],
      pageSize,
    );
    expect(next.total).toBe(10);
    expect(next.cells.get(0)?.id).toBe('p1');
    expect(next.loadedPages.has(0)).toBe(true);
    expect(next.status).toBe('ready');
  });

  it('merges additional pages', () => {
    let state = createEmptyState<Item, unknown>('k', 1, {});
    state = { ...state, total: 8, status: 'ready' };
    state = mergePageIntoState(
      state,
      1,
      [
        { id: 'p5', name: 'Five' },
        { id: 'p6', name: 'Six' },
      ],
      pageSize,
    );
    expect(state.cells.get(4)?.id).toBe('p5');
    expect(state.loadedPages.has(1)).toBe(true);
  });

  it('patches loaded cells by id', () => {
    let state = createEmptyState<Item, unknown>('k', 1, {});
    state = applyBootstrapToState(
      state,
      2,
      {},
      0,
      [
        { id: 'p1', name: 'One' },
        { id: 'p2', name: 'Two' },
      ],
      pageSize,
    );
    state = applyPatchToState(state, [{ id: 'p2', name: 'Updated' }], getId);
    expect(state.cells.get(1)?.name).toBe('Updated');
    expect(state.cellRevision).toBeGreaterThan(0);
  });

  it('buildCellIndexById maps loaded ids', () => {
    const cells = new Map<number, Item>([
      [0, { id: 'a', name: 'A' }],
      [5, { id: 'b', name: 'B' }],
    ]);
    const indexById = buildCellIndexById(cells, getId);
    expect(indexById.get('a')).toBe(0);
    expect(indexById.get('b')).toBe(5);
  });

  it('removes and shifts indices down', () => {
    let state = createEmptyState<Item, unknown>('k', 1, {});
    state = applyBootstrapToState(
      state,
      3,
      {},
      0,
      [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
        { id: 'c', name: 'C' },
      ],
      pageSize,
    );
    state = applyRemovalsToState(state, [{ id: 'b', index: 1 }], pageSize);
    expect(state.total).toBe(2);
    expect(state.cells.get(0)?.id).toBe('a');
    expect(state.cells.get(1)?.id).toBe('c');
  });

  it('inserts and shifts indices up', () => {
    let state = createEmptyState<Item, unknown>('k', 1, {});
    state = applyBootstrapToState(
      state,
      2,
      {},
      0,
      [
        { id: 'a', name: 'A' },
        { id: 'c', name: 'C' },
      ],
      pageSize,
    );
    state = applyInsertsToState(state, [{ item: { id: 'b', name: 'B' }, index: 1 }], pageSize);
    expect(state.total).toBe(3);
    expect(state.cells.get(1)?.id).toBe('b');
    expect(state.cells.get(2)?.id).toBe('c');
  });

  it('resetSessionState bumps sessionId and clears loaded cells', () => {
    let state = createEmptyState<Item, unknown>('key-a', 3, {});
    state = applyBootstrapToState(
      state,
      5,
      {},
      0,
      [{ id: 'p1', name: 'One' }],
      pageSize,
    );
    const reset = resetSessionState(state, 'key-b', {});
    expect(reset.sessionId).toBe(4);
    expect(reset.sessionKey).toBe('key-b');
    expect(reset.total).toBe(0);
    expect(reset.cells.size).toBe(0);
    expect(reset.status).toBe('idle');
  });

  it('refresh-style bootstrap preserves sessionId when merged manually', () => {
    let state = createEmptyState<Item, unknown>('k', 2, {});
    state = applyBootstrapToState(
      state,
      4,
      {},
      0,
      [{ id: 'p1', name: 'One' }],
      pageSize,
    );
    const refreshed = applyBootstrapToState(
      { ...state, cells: new Map(), loadedPages: new Set() },
      6,
      { tag: 'updated' },
      0,
      [{ id: 'p1', name: 'One refreshed' }],
      pageSize,
    );
    const merged = { ...refreshed, sessionId: state.sessionId };
    expect(merged.sessionId).toBe(2);
    expect(merged.total).toBe(6);
    expect(merged.cells.get(0)?.name).toBe('One refreshed');
  });
});
