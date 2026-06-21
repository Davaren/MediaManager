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
  it('returns root nav with Browse first at empty path', () => {
    const nodes = buildNavTree([], []);
    expect(nodes.map((n) => n.label)).toEqual([
      'Browse',
      'People',
      'Tools',
      'Settings',
      'Tasks',
    ]);
  });

  it('exposes People as a root leaf with review badge', () => {
    const nodes = buildNavTree([], [], { review: 3 });
    const people = nodes.find((n) => n.id === 'people');
    expect(people?.kind).toBe('leaf');
    if (people?.kind === 'leaf') {
      expect(people.action).toEqual({ type: 'people', tab: 'people' });
      expect(people.badge).toBe(3);
    }
  });

  it('lists all-media scope in the browse locations panel, not the nav menu', () => {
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
