import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { usePatchablePagedStore } from './usePatchablePagedStore';
import type { PatchablePagedStoreConfig } from './types';

type Item = { id: string; name: string };

function createConfig(
  overrides: Partial<PatchablePagedStoreConfig<Item, { q: string }, unknown>> = {},
): PatchablePagedStoreConfig<Item, { q: string }, unknown> {
  return {
    sessionKey: (query) => query.q,
    pageSize: 10,
    getItemId: (item) => item.id,
    bootstrap: vi.fn(async () => ({
      total: 2,
      meta: {},
      page: {
        offset: 0,
        items: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B' },
        ],
      },
    })),
    fetchPage: vi.fn(async () => []),
    ...overrides,
  };
}

describe('usePatchablePagedStore', () => {
  it('does not bump sessionId when re-enabled with the same session key', async () => {
    const config = createConfig();
    const { result, rerender } = renderHook(
      ({ enabled, query }) => usePatchablePagedStore(config, query, { enabled }),
      { initialProps: { enabled: true, query: { q: 'library' } } },
    );

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
      expect(result.current.total).toBe(2);
    });

    const sessionIdAfterLoad = result.current.sessionId;
    const bootstrapCallsAfterLoad = config.bootstrap.mock.calls.length;

    rerender({ enabled: false, query: { q: 'library' } });
    expect(result.current.total).toBe(2);

    rerender({ enabled: true, query: { q: 'library' } });

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });

    expect(result.current.sessionId).toBe(sessionIdAfterLoad);
    expect(config.bootstrap.mock.calls.length).toBe(bootstrapCallsAfterLoad);
  });

  it('resets session when the session key changes', async () => {
    const config = createConfig();
    const { result, rerender } = renderHook(
      ({ query }) => usePatchablePagedStore(config, query, { enabled: true }),
      { initialProps: { query: { q: 'library' } } },
    );

    await waitFor(() => expect(result.current.status).toBe('ready'));
    const firstSessionId = result.current.sessionId;

    rerender({ query: { q: 'other-filter' } });

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.sessionId).toBeGreaterThan(firstSessionId);
    expect(config.bootstrap.mock.calls.length).toBeGreaterThan(0);
  });

  it('does not re-bootstrap when filters match zero items', async () => {
    const config = createConfig({
      bootstrap: vi.fn(async () => ({
        total: 0,
        meta: {},
        page: { offset: 0, items: [] },
      })),
    });
    const { result, rerender } = renderHook(
      ({ query }) => usePatchablePagedStore(config, query, { enabled: true }),
      { initialProps: { query: { q: 'no-matches' } } },
    );

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
      expect(result.current.total).toBe(0);
    });

    expect(config.bootstrap.mock.calls.length).toBe(1);

    rerender({ query: { q: 'no-matches' } });

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(config.bootstrap.mock.calls.length).toBe(1);
  });
});
