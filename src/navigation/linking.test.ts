import { describe, expect, it } from 'vitest';
import { buildAppPath, parseAppPath } from './linkingPaths';

describe('parseAppPath', () => {
  it('parses root as Library content', () => {
    expect(parseAppPath('/')).toEqual({
      menuPath: [],
      content: { screen: 'Library', locationId: 'all', title: 'All' },
    });
    expect(parseAppPath('')).toEqual({
      menuPath: [],
      content: { screen: 'Library', locationId: 'all', title: 'All' },
    });
  });

  it('parses browse menu branch', () => {
    expect(parseAppPath('/browse')).toEqual({ menuPath: ['browse'] });
  });

  it('parses browse all as library content', () => {
    expect(parseAppPath('/browse/all')).toEqual({
      menuPath: ['browse'],
      content: { screen: 'Library', locationId: 'all', title: 'All' },
    });
  });

  it('parses browse location as library when no children', () => {
    expect(parseAppPath('/browse/root-1')).toEqual({
      menuPath: ['browse'],
      content: { screen: 'Library', locationId: 'root-1' },
    });
  });

  it('parses browse location as menu drill when children exist', () => {
    expect(
      parseAppPath('/browse/root-1', {
        locationHasChildren: (id) => id === 'root-1',
      }),
    ).toEqual({ menuPath: ['browse', 'loc:root-1'] });
  });

  it('parses nested browse child as library under parent menu', () => {
    expect(parseAppPath('/browse/root-1/backup-1')).toEqual({
      menuPath: ['browse', 'loc:root-1'],
      content: { screen: 'Library', locationId: 'backup-1' },
    });
  });

  it('parses people, tools, settings, and tasks', () => {
    expect(parseAppPath('/people')).toEqual({
      menuPath: [],
      content: { screen: 'People' },
    });
    expect(parseAppPath('/people/analyze')).toEqual({
      menuPath: [],
      content: { screen: 'People', tab: 'analyze' },
    });
    expect(parseAppPath('/tools/organize')).toEqual({
      menuPath: [],
      content: { screen: 'Tool', tool: 'organize' },
    });
    expect(parseAppPath('/settings/cache')).toEqual({
      menuPath: ['settings'],
      content: { screen: 'Settings', section: 'general' },
    });
    expect(parseAppPath('/settings/ai')).toEqual({
      menuPath: ['settings'],
      content: { screen: 'Settings', section: 'ai' },
    });
    expect(parseAppPath('/tasks')).toEqual({
      menuPath: [],
      content: { screen: 'Tasks' },
    });
    expect(parseAppPath('/assistant')).toEqual({
      menuPath: [],
      content: { screen: 'Assistant' },
    });
  });
});

describe('buildAppPath', () => {
  it('round-trips common routes', () => {
    const cases = [
      '/browse/all',
      '/browse',
      '/browse/root-1',
      '/people',
      '/people/analyze',
      '/assistant',
      '/tools/repair',
      '/settings/general',
      '/tasks',
    ] as const;

    for (const path of cases) {
      expect(buildAppPath(parseAppPath(path))).toBe(path);
    }
  });

  it('builds browse drill path from menu path', () => {
    expect(buildAppPath({ menuPath: ['browse', 'loc:root-1'] })).toBe('/browse/root-1');
  });
});
