import { useEffect, useRef, useState } from 'react';
import type { ManagedLocation } from '../shared/types';

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) {
    if (!b.has(id)) return false;
  }
  return true;
}

function locationIdsKey(locations: ManagedLocation[]): string {
  return locations.map((l) => l.id).sort().join('\0');
}

export function useWizardLocationScope(
  locations: ManagedLocation[],
  options: { initialIds?: string[]; filterLocation?: (loc: ManagedLocation) => boolean } = {},
) {
  const filterRef = useRef(options.filterLocation);
  filterRef.current = options.filterLocation;

  const filtered = filterRef.current
    ? locations.filter(filterRef.current)
    : locations;
  const idsKey = locationIdsKey(filtered);

  const [scopeIds, setScopeIds] = useState<Set<string>>(() => {
    if (options.initialIds) return new Set(options.initialIds);
    return new Set(filtered.map((l) => l.id));
  });
  const knownLocationIdsRef = useRef<string | null>(null);

  useEffect(() => {
    if (knownLocationIdsRef.current === null) {
      knownLocationIdsRef.current = idsKey;
      return;
    }
    if (knownLocationIdsRef.current === idsKey) return;

    const currentIds = new Set(idsKey.split('\0').filter(Boolean));
    const knownIds = new Set(knownLocationIdsRef.current.split('\0').filter(Boolean));

    setScopeIds((prev) => {
      const next = new Set([...prev].filter((id) => currentIds.has(id)));
      for (const id of currentIds) {
        if (!knownIds.has(id)) next.add(id);
      }
      return setsEqual(prev, next) ? prev : next;
    });
    knownLocationIdsRef.current = idsKey;
  }, [idsKey]);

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
