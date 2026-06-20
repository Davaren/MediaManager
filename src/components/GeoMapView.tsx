import { useEffect, useMemo, useState } from 'react';
import { MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import 'leaflet.markercluster';
import type { GeoBounds, GeoMapPoint, PhotosQueryOptions } from '../shared/types';
import { isElectron } from '../platform';

import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

interface GeoMapViewProps {
  queryOptions: PhotosQueryOptions;
  activeBounds?: GeoBounds;
  onSelectPhoto?: (photoId: string) => void;
  onApplyGeoBounds?: (bounds: GeoBounds) => void;
  onClearGeoBounds?: () => void;
}

function ClusterMarkers({
  points,
  onSelectPhoto,
}: {
  points: GeoMapPoint[];
  onSelectPhoto?: (photoId: string) => void;
}) {
  const map = useMap();

  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const group = (L as any).markerClusterGroup();
    for (const point of points) {
      const marker = L.marker([point.latitude, point.longitude]);
      marker.bindPopup(`${point.id.slice(0, 8)}…`);
      marker.on('click', () => onSelectPhoto?.(point.id));
      group.addLayer(marker);
    }
    map.addLayer(group);
    return () => {
      map.removeLayer(group);
    };
  }, [map, points, onSelectPhoto]);

  return null;
}

function BoundsReporter({
  onBoundsChange,
}: {
  onBoundsChange: (bounds: GeoBounds) => void;
}) {
  useMapEvents({
    moveend: (e) => {
      const map = e.target;
      const b = map.getBounds();
      onBoundsChange({
        north: b.getNorth(),
        south: b.getSouth(),
        east: b.getEast(),
        west: b.getWest(),
      });
    },
  });
  return null;
}

export default function GeoMapView({
  queryOptions,
  activeBounds,
  onSelectPhoto,
  onApplyGeoBounds,
  onClearGeoBounds,
}: GeoMapViewProps) {
  const [points, setPoints] = useState<GeoMapPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingBounds, setPendingBounds] = useState<GeoBounds | null>(null);

  const queryKey = useMemo(() => JSON.stringify(queryOptions), [queryOptions]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const api = isElectron() ? window.api : (await import('../httpApiClient')).createHttpApi();
        const result = await api.getGeoMapPoints(queryOptions);
        if (!cancelled) setPoints(result);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [queryKey, queryOptions]);

  const center = useMemo(() => {
    if (points.length === 0) return { lat: 39.8283, lng: -98.5795 };
    const lat = points.reduce((s, p) => s + p.latitude, 0) / points.length;
    const lng = points.reduce((s, p) => s + p.longitude, 0) / points.length;
    return { lat, lng };
  }, [points]);

  const boundsChanged =
    pendingBounds &&
    activeBounds &&
    (Math.abs(pendingBounds.north - activeBounds.north) > 0.0001 ||
      Math.abs(pendingBounds.south - activeBounds.south) > 0.0001 ||
      Math.abs(pendingBounds.east - activeBounds.east) > 0.0001 ||
      Math.abs(pendingBounds.west - activeBounds.west) > 0.0001);

  const showApplyBounds =
    pendingBounds && onApplyGeoBounds && (!activeBounds || boundsChanged);

  if (loading) {
    return (
      <div className="geo-map-view geo-map-view--loading" role="status">
        Loading map…
      </div>
    );
  }

  if (error) {
    return (
      <div className="geo-map-view geo-map-view--error" role="alert">
        {error}
      </div>
    );
  }

  return (
    <div className="geo-map-view">
      <div className="geo-map-view__status">
        {points.length} geotagged photo{points.length === 1 ? '' : 's'} in view
        {activeBounds ? (
          <button
            type="button"
            className="geo-map-view__clear-bounds"
            onClick={() => onClearGeoBounds?.()}
          >
            Clear map filter
          </button>
        ) : null}
      </div>
      {showApplyBounds ? (
        <button
          type="button"
          className="geo-map-view__apply-bounds button-primary"
          onClick={() => onApplyGeoBounds?.(pendingBounds!)}
        >
          Filter to map area
        </button>
      ) : null}
      <MapContainer
        center={[center.lat, center.lng]}
        zoom={points.length > 0 ? 10 : 4}
        className="geo-map-view__map"
        scrollWheelZoom
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <BoundsReporter onBoundsChange={setPendingBounds} />
        <ClusterMarkers points={points} onSelectPhoto={onSelectPhoto} />
      </MapContainer>
    </div>
  );
}
