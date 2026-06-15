import { locationDisplayName } from './format';
import type { ManagedLocation } from './shared/types';

export interface LocationTreeNode {
  location: ManagedLocation;
  children: ManagedLocation[];
}

export function buildLocationTree(locations: ManagedLocation[]): LocationTreeNode[] {
  const childrenByParent = new Map<string, ManagedLocation[]>();
  for (const loc of locations) {
    if (!loc.parentId) continue;
    const list = childrenByParent.get(loc.parentId) ?? [];
    list.push(loc);
    childrenByParent.set(loc.parentId, list);
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.addedAt - b.addedAt);
  }
  return locations
    .filter((loc) => !loc.parentId)
    .sort((a, b) => a.addedAt - b.addedAt)
    .map((location) => ({
      location,
      children: childrenByParent.get(location.id) ?? [],
    }));
}

export function collectChildLocationIds(locations: ManagedLocation[], parentId: string): string[] {
  const result: string[] = [];
  const pending = [parentId];
  while (pending.length > 0) {
    const pid = pending.pop()!;
    for (const loc of locations) {
      if (loc.parentId === pid) {
        result.push(loc.id);
        pending.push(loc.id);
      }
    }
  }
  return result;
}

export function locationFilterLabel(loc: ManagedLocation, depth = 0): string {
  const prefix = depth > 0 ? `${'  '.repeat(depth)}↳ ` : '';
  return prefix + locationDisplayName(loc);
}
