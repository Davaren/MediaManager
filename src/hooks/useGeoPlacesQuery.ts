import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api } from '../api';
import { noteAppLoadSecondary } from '../app/appLoadLog';
import { bootMarkOnce } from '../shared/bootLog';
import type { GeoPlaceSummary } from '../shared/types';
import { useStartupBypassEnabled } from './useBypassToggles';

export const geoPlacesCityKey = ['geo', 'places', 'city', { limit: 100 }] as const;

async function fetchGeoPlacesCities(): Promise<GeoPlaceSummary[]> {
  bootMarkOnce('renderer:geo-places-fetch-start');
  try {
    const result = await api.listGeoPlaces({ kind: 'city', limit: 100 });
    bootMarkOnce('renderer:geo-places-ready', { count: result.length });
    noteAppLoadSecondary('geo', { count: result.length });
    return result;
  } catch (err) {
    bootMarkOnce('renderer:geo-places-ready', { failed: true });
    throw err;
  }
}

export function useGeoPlacesQuery(): {
  places: GeoPlaceSummary[];
  loading: boolean;
} {
  const geoLoadEnabled = useStartupBypassEnabled('geo');
  const bypassLoggedRef = useRef(false);

  const query = useQuery({
    queryKey: geoPlacesCityKey,
    queryFn: fetchGeoPlacesCities,
    enabled: geoLoadEnabled,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnMount: false,
    refetchOnReconnect: false,
  });

  useEffect(() => {
    if (geoLoadEnabled || bypassLoggedRef.current) return;
    bypassLoggedRef.current = true;
    bootMarkOnce('renderer:geo-places-ready', { bypassed: true });
    noteAppLoadSecondary('geo', { bypassed: true });
  }, [geoLoadEnabled]);

  return {
    places: query.data ?? [],
    loading: geoLoadEnabled && (query.isLoading || query.isFetching),
  };
}