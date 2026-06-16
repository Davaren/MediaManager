import { useEffect, useRef, useState } from 'react';
import type { ManagedLocation } from '../shared/types';

export function useWizardLocationScope(
  locations: ManagedLocation[],
  options: { initialIds?: string[]; filterLocation?: (loc: ManagedLocation) => boolean } = {},
) {
  const filtered = options.filterLocation
    ? locations.filter(options.filterLocation)
    : locations;

  const [scopeIds, setScopeIds] = useState<Set<string>>(() => {
    if (options.initialIds) return new Set(options.initialIds);
    return new Set(filtered.map((l) => l.id));
  });
  const knownLocationIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    const currentIds = new Set(filtered.map((l) => l.id));
    const knownIds = knownLocationIdsRef.current;
    if (knownIds === null) {
      knownLocationIdsRef.current = currentIds;
      return;
    }

    setScopeIds((prev) => {
      const next = new Set([...prev].filter((id) => currentIds.has(id)));
      for (const loc of filtered) {
        if (!knownIds.has(loc.id)) next.add(loc.id);
      }
      return next;
    });
    knownLocationIdsRef.current = currentIds;
  }, [filtered]);

  const toggleScope = (id: string) => {
    setScopeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return { scopeIds, setScopeIds, toggleScope, scopedLocations: filtered };
}
