import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api } from '../api';
import { noteAppLoadSecondary } from '../app/appLoadLog';
import { bootMark, bootMarkOnce } from '../shared/bootLog';
import type { GeoPlaceSummary } from '../shared/types';
import { useStartupBypassEnabled } from './useBypassToggles';

export const geoPlacesCityKey = ['geo', 'places', 'city', { limit: 100 }] as const;

const GEO_PLACES_STALE_MS = 5 * 60_000;

export function useGeoPlacesQuery(): {
  places: GeoPlaceSummary[];
  loading: boolean;
} {
  const geoLoadEnabled = useStartupBypassEnabled('geo');
  const readyLoggedRef = useRef(false);
  const bypassLoggedRef = useRef(false);

  const query = useQuery({
    queryKey: geoPlacesCityKey,
    queryFn: async () => {
      bootMark('renderer:geo-places-fetch-start');
      return api.listGeoPlaces({ kind: 'city', limit: 100 });
    },
    enabled: geoLoadEnabled,
    staleTime: GEO_PLACES_STALE_MS,
  });

  useEffect(() => {
    if (geoLoadEnabled || bypassLoggedRef.current) return;
    bypassLoggedRef.current = true;
    bootMarkOnce('renderer:geo-places-ready', { bypassed: true });
    noteAppLoadSecondary('geo', { bypassed: true });
  }, [geoLoadEnabled]);

  useEffect(() => {
    if (!geoLoadEnabled || !query.isSuccess || readyLoggedRef.current) return;
    readyLoggedRef.current = true;
    const count = query.data?.length ?? 0;
    bootMark('renderer:geo-places-ready', { count });
    noteAppLoadSecondary('geo', { count });
  }, [geoLoadEnabled, query.isSuccess, query.data]);

  useEffect(() => {
    if (!geoLoadEnabled || !query.isError || readyLoggedRef.current) return;
    readyLoggedRef.current = true;
    bootMarkOnce('renderer:geo-places-ready', { failed: true });
  }, [geoLoadEnabled, query.isError]);

  return {
    places: query.data ?? [],
    loading: geoLoadEnabled && (query.isLoading || query.isFetching),
  };
}
