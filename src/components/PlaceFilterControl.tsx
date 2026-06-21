import { useEffect, useState } from 'react';
import type { GeoPlaceSummary } from '../shared/types';
import { isElectron } from '../platform';

import { bypassStartupGeo } from '../shared/startupBypass';

interface PlaceFilterControlProps {
  placeIds: string[];
  placeSearch?: string;
  hasGeo?: boolean;
  onPlaceIdsChange: (ids: string[]) => void;
  onPlaceSearchChange: (search: string | undefined) => void;
  onHasGeoChange: (value: boolean | undefined) => void;
}

export default function PlaceFilterControl({
  placeIds,
  placeSearch,
  hasGeo,
  onPlaceIdsChange,
  onPlaceSearchChange,
  onHasGeoChange,
}: PlaceFilterControlProps) {
  const [places, setPlaces] = useState<GeoPlaceSummary[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (bypassStartupGeo()) return;
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        const api = isElectron() ? window.api : (await import('../httpApiClient')).createHttpApi();
        const result = await api.listGeoPlaces({ kind: 'city', limit: 100 });
        if (!cancelled) setPlaces(result);
      } catch {
        if (!cancelled) setPlaces([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedId = placeIds[0];

  return (
    <div className="place-filter-control">
      <label className="place-filter-control__label">
        Place
        <select
          className="place-filter-control__select"
          value={selectedId ?? (placeSearch ? '__search__' : hasGeo === true ? '__geo__' : hasGeo === false ? '__nogeo__' : '')}
          onChange={(e) => {
            const v = e.target.value;
            if (!v) {
              onPlaceIdsChange([]);
              onPlaceSearchChange(undefined);
              onHasGeoChange(undefined);
              return;
            }
            if (v === '__geo__') {
              onPlaceIdsChange([]);
              onPlaceSearchChange(undefined);
              onHasGeoChange(true);
              return;
            }
            if (v === '__nogeo__') {
              onPlaceIdsChange([]);
              onPlaceSearchChange(undefined);
              onHasGeoChange(false);
              return;
            }
            onPlaceIdsChange([v]);
            onPlaceSearchChange(undefined);
            onHasGeoChange(undefined);
          }}
          disabled={loading}
        >
          <option value="">All places</option>
          <option value="__geo__">Has GPS</option>
          <option value="__nogeo__">No GPS</option>
          {placeSearch && !selectedId && (
            <option value="__search__">{placeSearch}</option>
          )}
          {places.map((place) => (
            <option key={place.id} value={place.id}>
              {place.displayName ?? place.city ?? place.country ?? place.id}
              {place.photoCount ? ` (${place.photoCount})` : ''}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
