import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PhoneMessageAttachment, PhotoRecord } from '../../../src/shared/types';
import type { PhotoIndex } from '../../store';
import { normalizeAttachmentPath } from '../ios/smsDb';
import { matchMbdbAttachmentRecord, matchMbdbPathLike } from '../ios/mbdb';

function findPhotoForAttachmentPath(
  index: Pick<PhotoIndex, 'forEachByLocation'>,
  locationId: string,
  att: PhoneMessageAttachment,
): string | undefined {
  const storagePath = att.storagePath ?? att.fileName;
  if (!storagePath) return undefined;

  const normalized = normalizeAttachmentPath(storagePath).toLowerCase();
  const basename = normalized.split('/').pop();

  let found: string | undefined;
  index.forEachByLocation(locationId, (photo) => {
    if (found) return;
    const refPath = photo.backupRef?.relativePath?.replace(/\\/g, '/').toLowerCase();
    if (!refPath) return;
    if (refPath === normalized) {
      found = photo.id;
      return;
    }
    if (
      basename &&
      refPath.includes('library/sms/attachments/') &&
      refPath.endsWith(`/${basename}`)
    ) {
      found = photo.id;
    }
  });
  return found;
}

describe('matchMbdbPathLike', () => {
  it('finds NoteStore by wildcard pattern', () => {
    const hit = matchMbdbPathLike(
      [
        {
          domain: 'HomeDomain',
          relativePath: 'Library/Notes/notes/NoteStore.sqlite',
          fileID: 'a',
          size: 1,
          mtimeMs: 1,
        },
        {
          domain: 'HomeDomain',
          relativePath: 'Library/Notes/notes/other.db',
          fileID: 'b',
          size: 1,
          mtimeMs: 1,
        },
      ],
      '%NoteStore.sqlite',
      'HomeDomain',
    );
    assert.ok(hit);
    assert.equal(hit?.relativePath, 'Library/Notes/notes/NoteStore.sqlite');
  });

  it('finds Envelope Index mail db', () => {
    const hit = matchMbdbPathLike(
      [
        {
          domain: 'HomeDomain',
          relativePath: 'Library/Mail/V7/MailData/Envelope Index',
          fileID: 'm',
          size: 1,
          mtimeMs: 1,
        },
      ],
      '%Envelope Index',
      'HomeDomain',
    );
    assert.ok(hit);
    assert.match(hit!.relativePath, /Envelope Index/);
  });
});

describe('matchMbdbAttachmentRecord', () => {
  const guid = 'A1B2C3D4-E5F6-7890-ABCD-EF1234567890';
  const records = [
    {
      domain: 'HomeDomain',
      relativePath: `Library/SMS/Attachments/3c/06/${guid}/IMG_0001.jpeg`,
      fileID: 'att1',
      size: 100,
      mtimeMs: 1,
    },
  ];

  it('finds attachment by exact path', () => {
    const hit = matchMbdbAttachmentRecord(
      records,
      `Library/SMS/Attachments/3c/06/${guid}/IMG_0001.jpeg`,
    );
    assert.equal(hit?.fileID, 'att1');
  });

  it('finds attachment by GUID when sms path differs', () => {
    const hit = matchMbdbAttachmentRecord(
      records,
      `~/Library/SMS/Attachments/wrong/${guid}/other.jpeg`,
    );
    assert.equal(hit?.fileID, 'att1');
  });

  it('finds attachment by basename within SMS attachments', () => {
    const hit = matchMbdbAttachmentRecord(records, 'IMG_0001.jpeg');
    assert.equal(hit?.fileID, 'att1');
  });
});

describe('findPhotoForAttachmentPath', () => {
  const photos: PhotoRecord[] = [
    {
      id: 'photo-att',
      path: '/blob',
      locationId: 'loc1',
      name: 'IMG_0001.jpeg',
      ext: '.jpeg',
      kind: 'photo',
      size: 1,
      mtimeMs: 1,
      backupRef: {
        relativePath: 'Library/SMS/Attachments/3c/06/A1B2C3D4-E5F6-7890-ABCD-EF1234567890/IMG_0001.jpeg',
        source: 'messages',
      },
    },
  ];

  const index: Pick<PhotoIndex, 'forEachByLocation'> = {
    forEachByLocation(locationId, fn) {
      for (const photo of photos) {
        if (photo.locationId === locationId) fn(photo);
      }
    },
  };

  it('matches indexed attachment by normalized storage path', () => {
    const id = findPhotoForAttachmentPath(index, 'loc1', {
      storagePath: '~/Library/SMS/Attachments/3c/06/A1B2C3D4-E5F6-7890-ABCD-EF1234567890/IMG_0001.jpeg',
    });
    assert.equal(id, 'photo-att');
  });

  it('matches indexed attachment by basename fallback', () => {
    const id = findPhotoForAttachmentPath(index, 'loc1', {
      fileName: 'IMG_0001.jpeg',
    });
    assert.equal(id, 'photo-att');
  });
});

describe('normalizeAttachmentPath', () => {
  it('strips tilde and private var prefixes', () => {
    assert.equal(
      normalizeAttachmentPath(
        '~/Library/SMS/Attachments/aa/bb/file.jpg',
      ),
      'Library/SMS/Attachments/aa/bb/file.jpg',
    );
  });
});
