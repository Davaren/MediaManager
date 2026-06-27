import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ManagedLocation, Settings } from '../../../src/shared/types';
import { DEFAULT_AI_SETTINGS } from '../../../src/shared/types';
import { ScanService } from './ScanService';

type EmitChannel = string;

function defaultSettings(locations: ManagedLocation[] = []): Settings {
  return { theme: 'system', locations, ai: DEFAULT_AI_SETTINGS };
}

function createScanService(
  locations: ManagedLocation[],
  emit: (channel: EmitChannel, payload: unknown) => void,
) {
  let settings = defaultSettings(locations);
  const service = new ScanService({
    settings: {
      get: () => settings,
      update: (patch: Partial<Settings>) => {
        settings = { ...settings, ...patch };
        return settings;
      },
    },
    hashStore: {} as never,
    index: {
      getIdsByLocation: () => [],
      flush: () => undefined,
    } as never,
    metadataStore: { flush: () => undefined } as never,
    repositories: { catalog: { count: () => 0, iterPhotoRecords: () => [] } } as never,
    trashItem: async () => undefined,
    passwordStore: { has: () => false, get: () => null, save: () => undefined, remove: () => undefined },
    phoneBrowser: {} as never,
    emit,
  });
  return { service, getSettings: () => settings };
}

function iosBackupLocation(id: string): ManagedLocation {
  return {
    id,
    path: `/backups/${id}`,
    addedAt: 1,
    kind: 'ios-backup',
    backupMeta: { encrypted: true, locked: false, handlerId: 'ios' },
  };
}

describe('ScanService settings:changed emissions', () => {
  it('markBackupLocked emits settings:changed once', () => {
    const emissions: EmitChannel[] = [];
    const loc = iosBackupLocation('backup-1');
    const { service } = createScanService([loc], (channel) => {
      emissions.push(channel);
    });

    (service as unknown as { markBackupLocked(id: string): void }).markBackupLocked('backup-1');

    assert.deepEqual(emissions, ['settings:changed']);
  });

  it('flushNestedDiscoverySettings waits until parent scan chain completes', () => {
    const emissions: EmitChannel[] = [];
    const parent = { id: 'parent-1', path: '/photos', addedAt: 1, kind: 'folder' as const };
    const { service } = createScanService([parent], (channel) => {
      emissions.push(channel);
    });

    const internal = service as unknown as {
      pendingNestedDiscoveryParents: Set<string>;
      scanChains: Map<string, Promise<void>>;
      flushNestedDiscoverySettings(parentId: string): void;
    };

    internal.pendingNestedDiscoveryParents.add('parent-1');
    internal.scanChains.set('parent-1', Promise.resolve());

    internal.flushNestedDiscoverySettings('parent-1');
    assert.equal(emissions.length, 0);

    internal.scanChains.delete('parent-1');
    internal.flushNestedDiscoverySettings('parent-1');
    assert.deepEqual(emissions, ['settings:changed']);
  });

  it('flushNestedDiscoverySettings emits immediately when parent is not scanning', () => {
    const emissions: EmitChannel[] = [];
    const parent = { id: 'parent-2', path: '/photos', addedAt: 1, kind: 'folder' as const };
    const { service } = createScanService([parent], (channel) => {
      emissions.push(channel);
    });

    const internal = service as unknown as {
      pendingNestedDiscoveryParents: Set<string>;
      flushNestedDiscoverySettings(parentId: string): void;
    };

    internal.pendingNestedDiscoveryParents.add('parent-2');
    internal.flushNestedDiscoverySettings('parent-2');
    assert.deepEqual(emissions, ['settings:changed']);
  });
});
