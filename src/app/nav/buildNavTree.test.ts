import { describe, expect, it } from 'vitest';
import { buildNavTree } from './buildNavTree';
import type { ManagedLocation } from '../../shared/types';

const rootFolder: ManagedLocation = {
  id: 'root-1',
  path: '/photos',
  addedAt: 1,
  kind: 'folder',
  label: 'Photos',
};

const nestedBackup: ManagedLocation = {
  id: 'backup-1',
  path: '/photos/backup-uuid',
  addedAt: 2,
  parentId: 'root-1',
  kind: 'ios-backup',
  label: 'iPhone Backup',
};

describe('buildNavTree', () => {
  it('returns root nav branches at empty path', () => {
    const nodes = buildNavTree([], []);
    expect(nodes.map((n) => n.label)).toEqual(['Browse', 'Tools', 'Settings', 'Tasks']);
  });

  it('lists People and all-media scope in the browse locations panel, not the nav menu', () => {
    const nodes = buildNavTree([], ['browse']);
    expect(nodes).toHaveLength(0);
  });

  it('lists mounts in the scope panel at browse root, not in the nav menu', () => {
    const nodes = buildNavTree([rootFolder], ['browse']);
    const mount = nodes.find((n) => n.id === 'loc:root-1');
    expect(mount).toBeUndefined();
  });

  it('exposes Tasks as a root leaf', () => {
    const nodes = buildNavTree([], [], { tasks: 2 });
    const tasks = nodes.find((n) => n.id === 'tasks');
    expect(tasks?.kind).toBe('leaf');
    if (tasks?.kind === 'leaf') expect(tasks.badge).toBe(2);
  });

  it('drills into parent with All first then nested backup', () => {
    const nodes = buildNavTree([rootFolder, nestedBackup], ['browse', 'loc:root-1']);
    expect(nodes[0]?.label).toBe('All');
    expect(nodes.some((n) => n.label === 'iPhone Backup')).toBe(true);
  });
});
