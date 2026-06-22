import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, it } from 'node:test';
import type {
  ManagedLocation,
  PhoneBrowserCapabilities,
  PhotoRecord,
} from '../../../../src/shared/types';
import type { HashStore } from '../../../../src/shared/hashStore.types';
import type { PhoneBrowserService } from '../phone/service';
import { runPhoneBackupExport } from './runPhoneBackupExport';

const CAPS: PhoneBrowserCapabilities = {
  categories: ['contacts'],
  platform: 'ios',
  device: { osVersion: '17.0' },
};

function mockLocation(id: string, label: string, lastBackupDate?: string): ManagedLocation {
  return {
    id,
    path: `/backups/${id}`,
    label,
    kind: 'ios-backup',
    backupMeta: {
      deviceName: label,
      productVersion: '17.0',
      lastBackupDate,
      locked: false,
    },
  } as ManagedLocation;
}

function createMockPhoneBrowser(
  contactsByLocation: Record<string, { id: string; displayName: string }[]>,
): PhoneBrowserService {
  return {
    getCapabilities: async (location: ManagedLocation) => ({
      ...CAPS,
      categories: contactsByLocation[location.id] ? ['contacts'] : CAPS.categories,
    }),
    listContacts: async (location: ManagedLocation) => contactsByLocation[location.id] ?? [],
    listChats: async () => [],
    getMessages: async () => ({ messages: [], hasMore: false }),
    listCalendarEvents: async () => [],
    listNotes: async () => [],
    listMail: async () => [],
    listBrowserHistory: async () => [],
    getPhotoMessageLink: () => null,
    getAppDataService: () => ({
      listAppChats: async () => [],
      getAppMessages: async () => ({ messages: [], hasMore: false }),
    }),
  } as unknown as PhoneBrowserService;
}

function createHashStore(shaByPhotoId: Record<string, string>): HashStore {
  return {
    get: (id: string) => (shaByPhotoId[id] ? { sha256: shaByPhotoId[id] } : undefined),
    set: () => {},
    delete: () => {},
  } as unknown as HashStore;
}

describe('runPhoneBackupExport', () => {
  it('single-source export does not skip duplicate media', async () => {
    const parentDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-export-single-'));
    const loc = mockLocation('loc1', 'Alice Phone');

    const photo: PhotoRecord = {
      id: 'p1',
      locationId: 'loc1',
      name: 'photo.jpg',
      size: 100,
      mtimeMs: 1,
      kind: 'photo',
      backupRef: { source: 'camera' },
    } as PhotoRecord;

    const phoneBrowser = createMockPhoneBrowser({
      loc1: [{ id: 'c1', displayName: 'Bob' }],
    });

    const result = await runPhoneBackupExport(
      { sourceLocations: [loc], parentDir },
      {
        phoneBrowser,
        hashStore: createHashStore({ p1: 'abc123' }),
        getLocation: (id) => (id === 'loc1' ? loc : undefined),
        getPhotosForLocation: () => [photo],
        getPhoto: (id) => (id === 'p1' ? photo : undefined),
      },
    );

    assert.equal(result.mode, 'single');
    assert.equal(result.sources.length, 1);
    assert.equal(result.media.skippedDupes, 0);
    assert.ok(fs.existsSync(path.join(result.rootDir, 'README.md')));
    assert.ok(fs.existsSync(path.join(result.rootDir, 'contacts', 'contacts.md')));
  });

  it('merge mode deduplicates records from overlapping backups', async () => {
    const parentDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-export-merge-'));
    const newer = mockLocation('new', 'Phone A', '2024-06-02');
    const older = mockLocation('old', 'Phone A', '2024-06-01');

    const sharedContact = { id: 'c1', displayName: 'Charlie' };

    const phoneBrowser = createMockPhoneBrowser({
      new: [sharedContact],
      old: [{ id: 'c2', displayName: 'charlie' }],
    });

    const result = await runPhoneBackupExport(
      {
        sourceLocations: [older, newer],
        parentDir,
        folderName: 'Merged Test',
      },
      {
        phoneBrowser,
        hashStore: createHashStore({}),
        getLocation: (id) => (id === 'new' || id === 'old' ? (id === 'new' ? newer : older) : undefined),
        getPhotosForLocation: () => [],
        getPhoto: () => undefined,
      },
    );

    assert.equal(result.mode, 'merge');
    assert.equal(result.sources.length, 2);
    assert.equal(result.sources[0]?.locationId, 'new');
    const contactsEntry = result.exported.find((e) => e.category === 'contacts');
    assert.ok(contactsEntry);
    assert.equal(contactsEntry.count, 1);
  });
});
