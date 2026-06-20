import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PhoneContact, PhotoRecord } from '../../../src/shared/types';
import type { PhotoIndex } from '../../store';
import { contactHandleKeys, handleMatchesContactKeys } from './contactLookup';

function collectContactMediaPhotoIds(
  index: Pick<PhotoIndex, 'forEachByLocation'>,
  locationId: string,
  contact: PhoneContact,
): string[] {
  const keys = contactHandleKeys(contact);
  if (keys.size === 0) return [];

  const matches: { id: string; dateMs: number }[] = [];
  index.forEachByLocation(locationId, (photo) => {
    if (photo.backupRef?.source !== 'messages') return;
    const ctx = photo.backupRef.messageContext;
    if (!handleMatchesContactKeys(ctx?.handle, keys)) return;
    matches.push({ id: photo.id, dateMs: ctx?.dateMs ?? 0 });
  });

  matches.sort((a, b) => b.dateMs - a.dateMs);
  const seen = new Set<string>();
  const photoIds: string[] = [];
  for (const match of matches) {
    if (seen.has(match.id)) continue;
    seen.add(match.id);
    photoIds.push(match.id);
  }
  return photoIds;
}

describe('collectContactMediaPhotoIds', () => {
  const contact: PhoneContact = {
    id: '1',
    displayName: 'Alice',
    phones: ['5551234567'],
  };

  const photos: PhotoRecord[] = [
    {
      id: 'older',
      path: '/a.jpg',
      locationId: 'loc1',
      name: 'a.jpg',
      ext: '.jpg',
      kind: 'photo',
      size: 1,
      mtimeMs: 1,
      backupRef: {
        source: 'messages',
        messageContext: { handle: '(555) 123-4567', dateMs: 100 },
      },
    },
    {
      id: 'newer',
      path: '/b.jpg',
      locationId: 'loc1',
      name: 'b.jpg',
      ext: '.jpg',
      kind: 'photo',
      size: 1,
      mtimeMs: 1,
      backupRef: {
        source: 'messages',
        messageContext: { handle: '+15551234567', dateMs: 200 },
      },
    },
    {
      id: 'other',
      path: '/c.jpg',
      locationId: 'loc1',
      name: 'c.jpg',
      ext: '.jpg',
      kind: 'photo',
      size: 1,
      mtimeMs: 1,
      backupRef: {
        source: 'messages',
        messageContext: { handle: '5559999999', dateMs: 300 },
      },
    },
    {
      id: 'camera',
      path: '/d.jpg',
      locationId: 'loc1',
      name: 'd.jpg',
      ext: '.jpg',
      kind: 'photo',
      size: 1,
      mtimeMs: 1,
      backupRef: { source: 'camera' },
    },
  ];

  const index: Pick<PhotoIndex, 'forEachByLocation'> = {
    forEachByLocation(locationId, fn) {
      for (const photo of photos) {
        if (photo.locationId === locationId) fn(photo);
      }
    },
  };

  it('returns matching message media sorted newest first', () => {
    assert.deepEqual(collectContactMediaPhotoIds(index, 'loc1', contact), ['newer', 'older']);
  });

  it('returns empty list when contact has no handles', () => {
    assert.deepEqual(
      collectContactMediaPhotoIds(index, 'loc1', { id: '2', displayName: 'Nobody' }),
      [],
    );
  });
});
