import {
  supportsAiAnalysis,
  supportsImageRepair,
  supportsImageStraighten,
  supportsMetadataEmbed,
  supportsOrganizeFiles,
} from '../../platform';
import { locationDisplayName } from '../../format';
import { buildLocationTree } from '../../locations';
import type { ManagedLocation } from '../../shared/types';
import {
  ROOT_NAV_ITEMS,
  SETTINGS_ITEMS,
  TOOL_ITEMS,
  type ToolId,
} from './descriptions';
import type { NavNode, NavPath } from './types';

function browsePath(parentLocationId?: string): NavPath {
  if (!parentLocationId) return ['browse'];
  return ['browse', `loc:${parentLocationId}`];
}

function locationNodes(
  locations: ManagedLocation[],
  parentLocationId?: string,
): NavNode[] {
  const tree = buildLocationTree(locations);
  const nodes = parentLocationId
    ? (tree.find((n) => n.location.id === parentLocationId)?.children ?? []).map((child) => ({
        location: child,
        children: [] as ManagedLocation[],
      }))
    : tree;

  return nodes.map(({ location, children }) => {
    const label = locationDisplayName(location);
    const path = browsePath(parentLocationId);
    const branchPath: NavPath = [...path, `loc:${location.id}`];

    if (children.length > 0) {
      return {
        kind: 'branch' as const,
        id: `loc:${location.id}`,
        label,
        description: 'Mounted location with nested backups',
        path: branchPath,
      };
    }

    return {
      kind: 'leaf' as const,
      id: `loc:${location.id}`,
      label,
      description: 'Mounted media location',
      action: { type: 'library', locationId: location.id, title: label },
      locationId: location.id,
    };
  });
}

function browseNodes(locations: ManagedLocation[], path: NavPath): NavNode[] {
  const parentSegment = path.find((s) => s.startsWith('loc:'));
  const parentLocationId = parentSegment?.slice(4);

  if (parentLocationId) {
    const parent = locations.find((l) => l.id === parentLocationId);
    const parentLabel = parent ? locationDisplayName(parent) : 'Location';
    const childLocations = locationNodes(locations, parentLocationId);
    return [
      {
        kind: 'leaf',
        id: `all-in:${parentLocationId}`,
        label: 'All',
        description: `Media in ${parentLabel}`,
        action: { type: 'library', locationId: parentLocationId, title: parentLabel },
        locationId: parentLocationId,
      },
      ...childLocations,
    ];
  }

  const atBrowseRoot = path.length === 1;
  if (atBrowseRoot) return [];
  return locationNodes(locations);
}

function toolNodes(): NavNode[] {
  return TOOL_ITEMS.filter((tool) => {
    if (tool.id === 'organize') return supportsOrganizeFiles();
    if (tool.id === 'repair') return supportsImageRepair();
    if (tool.id === 'straighten') return supportsImageStraighten();
    if (tool.id === 'analyze') return supportsAiAnalysis();
    if (tool.id === 'embed-metadata') return supportsMetadataEmbed();
    return true;
  }).map((tool) => ({
    kind: 'leaf' as const,
    id: `tool:${tool.id}`,
    label: tool.label,
    description: tool.description,
    action: { type: 'tool' as const, tool: tool.id as ToolId },
  }));
}

function settingsNodes(): NavNode[] {
  return SETTINGS_ITEMS.map((item) => ({
    kind: 'leaf' as const,
    id: `settings:${item.id}`,
    label: item.label,
    description: item.description,
    action: { type: 'settings' as const, section: item.id },
  }));
}

export function buildNavTree(
  locations: ManagedLocation[],
  path: NavPath,
  badges?: { review?: number; tasks?: number; tasksRunning?: number },
): NavNode[] {
  if (path.length === 0) {
    return ROOT_NAV_ITEMS.map((item) => {
      if (item.id === 'people') {
        return {
          kind: 'leaf' as const,
          id: 'people',
          label: item.label,
          description: item.description,
          action: { type: 'people' as const, tab: 'people' as const },
          badge: badges?.review,
        };
      }
      if (item.id === 'tasks') {
        return {
          kind: 'leaf' as const,
          id: 'tasks',
          label: item.label,
          description: item.description,
          action: { type: 'tasks' as const },
          badge: badges?.tasks,
          badgeActive: (badges?.tasksRunning ?? 0) > 0,
        };
      }
      return {
        kind: 'branch' as const,
        id: item.id,
        label: item.label,
        description: item.description,
        path: [item.id],
      };
    });
  }

  const root = path[0];
  if (root === 'browse') return browseNodes(locations, path);
  if (root === 'tools') return toolNodes();
  if (root === 'settings') return settingsNodes();

  return [];
}

export function navTitleForPath(path: NavPath, locations: ManagedLocation[]): string {
  if (path.length === 0) return 'Media Manager';
  const root = path[0];
  if (root === 'browse') {
    const locSegment = [...path].reverse().find((s) => s.startsWith('loc:'));
    if (locSegment) {
      const loc = locations.find((l) => l.id === locSegment.slice(4));
      if (loc) return locationDisplayName(loc);
    }
    return 'Browse';
  }
  if (root === 'tools') return 'Tools';
  if (root === 'settings') return 'Settings';
  if (root === 'people') return 'People';
  return 'Media Manager';
}
