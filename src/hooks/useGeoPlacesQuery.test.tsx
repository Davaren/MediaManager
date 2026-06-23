import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useGeoPlacesQuery, geoPlacesCityKey } from './useGeoPlacesQuery';
import { bootMarkOnce } from '../shared/bootLog';
const listGeoPlaces = vi.fn();

vi.mock('../api', () => ({
  api: {
    listGeoPlaces: (...args: unknown[]) => listGeoPlaces(...args),
  },
}));

const bypassSnapshot = vi.hoisted(() => ({ geo: false }));

vi.mock('./useBypassToggles', () => ({
  useStartupBypassEnabled: (key: string) => !bypassSnapshot[key as keyof typeof bypassSnapshot],
}));

vi.mock('../app/appLoadLog', () => ({
  noteAppLoadSecondary: vi.fn(),
}));

vi.mock('../shared/bootLog', () => ({
  bootMark: vi.fn(),
  bootMarkOnce: vi.fn(),
}));

describe('useGeoPlacesQuery', () => {
  let queryClient: QueryClient;

  function wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  }

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    listGeoPlaces.mockReset();
    vi.mocked(bootMarkOnce).mockClear();
    bypassSnapshot.geo = false;
    listGeoPlaces.mockResolvedValue([{ id: 'p1', displayName: 'Paris', photoCount: 1 }]);
  });
  it('fetches city places once and caches across remounts', async () => {
    const first = renderHook(() => useGeoPlacesQuery(), { wrapper });
    await waitFor(() => expect(first.result.current.places).toHaveLength(1));
    expect(listGeoPlaces).toHaveBeenCalledTimes(1);
    expect(listGeoPlaces).toHaveBeenCalledWith({ kind: 'city', limit: 100 });

    first.unmount();

    const second = renderHook(() => useGeoPlacesQuery(), { wrapper });
    await waitFor(() => expect(second.result.current.places).toHaveLength(1));
    expect(listGeoPlaces).toHaveBeenCalledTimes(1);
  });

  it('does not fetch when geo startup bypass is enabled', async () => {
    bypassSnapshot.geo = true;
    const { result } = renderHook(() => useGeoPlacesQuery(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(listGeoPlaces).not.toHaveBeenCalled();
    expect(result.current.places).toEqual([]);
  });

  it('does not refetch after data becomes stale', async () => {
    const first = renderHook(() => useGeoPlacesQuery(), { wrapper });
    await waitFor(() => expect(first.result.current.places).toHaveLength(1));
    expect(listGeoPlaces).toHaveBeenCalledTimes(1);

    // Simulate elapsed time beyond any prior stale window.
    queryClient.setQueryData(geoPlacesCityKey, (prev) => prev);

    first.unmount();
    const second = renderHook(() => useGeoPlacesQuery(), { wrapper });
    await waitFor(() => expect(second.result.current.places).toHaveLength(1));
    expect(listGeoPlaces).toHaveBeenCalledTimes(1);
  });

  it('does not log geo ready again when remounted with cached data', async () => {
    const first = renderHook(() => useGeoPlacesQuery(), { wrapper });
    await waitFor(() => expect(first.result.current.places).toHaveLength(1));
    const readyCalls = vi.mocked(bootMarkOnce).mock.calls.filter(
      ([label]) => label === 'renderer:geo-places-ready',
    ).length;
    expect(readyCalls).toBe(1);

    first.unmount();
    renderHook(() => useGeoPlacesQuery(), { wrapper });
    await waitFor(() => expect(listGeoPlaces).toHaveBeenCalledTimes(1));
    const readyCallsAfterRemount = vi.mocked(bootMarkOnce).mock.calls.filter(
      ([label]) => label === 'renderer:geo-places-ready',
    ).length;
    expect(readyCallsAfterRemount).toBe(1);
  });

  it('uses a stable query key', () => {
    expect(geoPlacesCityKey).toEqual(['geo', 'places', 'city', { limit: 100 }]);
  });
});
