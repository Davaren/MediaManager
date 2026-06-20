import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import type { PhotoRecord } from '../../src/shared/types';
import { MetadataEmbedService } from './MetadataEmbedService';

function createPhoto(overrides: Partial<PhotoRecord> = {}): PhotoRecord {
  return {
    id: 'photo-1',
    path: 'D:/photos/sample.jpg',
    name: 'sample.jpg',
    ext: '.jpg',
    kind: 'photo',
    locationId: 'loc-1',
    size: 1000,
    mtimeMs: 1,
    width: 100,
    height: 100,
    ...overrides,
  };
}

describe('MetadataEmbedService', () => {
  it('skips read-only backup locations', () => {
    const photo = createPhoto({ locationId: 'backup-loc' });
    const service = new MetadataEmbedService(
      {
        index: {
          get: (id: string) => (id === photo.id ? photo : undefined),
          getIdsByLocation: () => [],
          flush: () => undefined,
        },
        metadataStore: {
          get: () => ({ caption: 'Test' }),
        },
        settings: { get: () => ({ locations: [{ id: 'backup-loc', path: '/backup', kind: 'ios-backup' }] }) },
        trashItem: async () => undefined,
        emit: () => undefined,
      } as never,
      {
        isReadOnlyLocationId: (id: string) => id === 'backup-loc',
      } as never,
      {
        queryPhotosSnapshot: () => ({ sortedIds: [] }),
      } as never,
    );

    const eligibility = service.evaluatePhoto(photo.id);
    assert.equal(eligibility.status, 'skipped');
    assert.equal(eligibility.reason, 'read_only');
  });

  it('plans embeddable photos from explicit ids', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-embed-plan-'));
    const filePath = path.join(dir, 'sample.jpg');
    fs.writeFileSync(filePath, 'jpeg');
    const photo = createPhoto({ path: filePath });
    const service = new MetadataEmbedService(
      {
        index: {
          get: (id: string) => (id === photo.id ? photo : undefined),
          getIdsByLocation: () => [],
          flush: () => undefined,
        },
        metadataStore: {
          get: () => ({ tags: ['vacation'] }),
        },
        settings: { get: () => ({ locations: [{ id: 'loc-1', path: 'D:/photos', kind: 'folder' }] }) },
        trashItem: async () => undefined,
        emit: () => undefined,
      } as never,
      {
        isReadOnlyLocationId: () => false,
      } as never,
      {
        queryPhotosSnapshot: () => ({ sortedIds: [] }),
      } as never,
    );

    const plan = service.planEmbedMetadata({ photoIds: [photo.id] });
    assert.deepEqual(plan.embeddable, [photo.id]);
    assert.equal(plan.skipped.length, 0);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
