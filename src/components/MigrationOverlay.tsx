import { useQuery } from '@tanstack/react-query';
import { api } from '../api';

/**
 * Full-screen overlay shown while the one-time JSON->SQLite library migration
 * runs in the background on first launch after an upgrade. The rest of the app
 * stays mounted underneath; this only blocks interaction until the catalog is
 * ready and the library can populate.
 */
export default function MigrationOverlay() {
  const { data } = useQuery({
    queryKey: ['migrationStatus'],
    queryFn: () => api.getMigrationStatus(),
    // Poll only while migrating; stop once the catalog is ready.
    refetchInterval: (query) => (query.state.data?.migrating ? 1000 : false),
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  if (!data?.migrating) return null;

  return (
    <div className="migration-overlay" role="status" aria-live="polite">
      <div className="migration-overlay-card">
        <div className="migration-overlay-spinner" aria-hidden="true" />
        <h2 className="migration-overlay-title">Preparing your library…</h2>
        <p className="migration-overlay-text">
          Upgrading your library to the latest format. This happens once and may take a few
          minutes for very large libraries.
        </p>
      </div>
    </div>
  );
}
