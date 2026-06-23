import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  enrichGenerationPrompt,
  resolvePersonReference,
} from './personReference.js';
import type { LibraryAssistantDeps } from './execute.js';
import type { PersonWithStats } from '../../../../src/shared/types.js';

const people: PersonWithStats[] = [
  { id: 'p1', name: 'Darren', photoCount: 10, createdAt: 0, updatedAt: 0 },
];

function mockDeps(photoId?: string): LibraryAssistantDeps {
  return {
    queryPhotosCount: () => (photoId ? 1 : 0),
    queryPhotos: () => ({
      sections: photoId
        ? [{ title: '', photos: [{ id: photoId, name: 'beach.jpg', ext: 'jpg', kind: 'photo', size: 1, mtimeMs: 0, locationId: 'loc' }] }]
        : [],
      total: photoId ? 1 : 0,
      hasMore: false,
      offset: 0,
      sectionBoundaries: [],
    }),
    listPeople: () => people,
    getLocations: () => [],
    findSimilar: async () => ({ anchorId: 'a', matches: [] }),
    getPhotoAnalysis: () => null,
    getPhotoMetadata: () => null,
    planOrganize: () => ({
      pattern: 'year-month',
      moves: [],
      alreadyOrganized: 0,
      copyOnly: false,
      locationIds: [],
      cleanupEmptyDirs: false,
    }),
    applyOrganize: async () => undefined,
    scanDupes: async () => undefined,
    startAnalysis: async () => undefined,
    getPersonAvatarPath: () => null,
  };
}

describe('personReference', () => {
  it('enriches prompt with person name and likeness preservation', () => {
    assert.match(
      enrichGenerationPrompt('Darren', 'walking on the beach'),
      /Preserve Darren's facial features/i,
    );
    assert.match(enrichGenerationPrompt('Darren', 'walking on the beach'), /walking on the beach/);
  });

  it('shortens prompt enrichment when multiple IP portraits are used without preserveStrongIdentity', () => {
    const out = enrichGenerationPrompt('Darren', 'walking on the beach', { ipPortraitCount: 2 });
    assert.doesNotMatch(out, /Preserve Darren's facial features/i);
    assert.match(out, /Darren/);
  });

  it('keeps full identity lead for personReference jobs with multiple IP portraits', () => {
    const out = enrichGenerationPrompt('Darren', 'walking on the beach', {
      ipPortraitCount: 3,
      preserveStrongIdentity: true,
    });
    assert.match(out, /Preserve Darren's facial features/i);
    assert.match(out, /walking on the beach/);
  });

  it('resolves person to photo by year filter', async () => {
    const result = await resolvePersonReference(
      { personNames: ['Darren'], year: 2020, referenceSource: 'photo' },
      people,
      mockDeps('photo-2020'),
      () => null,
    );
    assert.ok(!('error' in result));
    if (!('error' in result)) {
      assert.equal(result.photoId, 'photo-2020');
      assert.equal(result.personName, 'Darren');
    }
  });

  it('prefers a library photo over avatar in auto mode', async () => {
    const result = await resolvePersonReference(
      { personNames: ['Darren'], referenceSource: 'auto' },
      people,
      mockDeps('library-photo'),
      () => '/tmp/avatar.jpg',
    );
    assert.ok(!('error' in result));
    if (!('error' in result)) {
      assert.equal(result.photoId, 'library-photo');
      assert.equal(result.avatarPath, undefined);
    }
  });

  it('uses avatar when referenceSource is avatar', async () => {
    const avatarFile = path.join(os.tmpdir(), `avatar-${process.pid}.jpg`);
    fs.writeFileSync(avatarFile, Buffer.alloc(128, 1));
    try {
      const result = await resolvePersonReference(
        { personNames: ['Darren'], referenceSource: 'avatar' },
        people,
        mockDeps('library-photo'),
        () => avatarFile,
      );
      assert.ok(!('error' in result));
      if (!('error' in result)) {
        assert.equal(result.avatarPath, avatarFile);
        assert.ok(result.referenceImageBase64);
      }
    } finally {
      fs.unlinkSync(avatarFile);
    }
  });
});
