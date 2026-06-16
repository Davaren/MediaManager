import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FaceRecord, Person, PhotoRecord } from '../../../src/shared/types';
import {
  buildFaceExportInfo,
  escapeHtml,
  formatPersonIndex,
  formatPhotoDetail,
  makePhotoSlug,
  buildPhotoExportEntry,
} from './html';

describe('escapeHtml', () => {
  it('escapes special characters', () => {
    assert.equal(escapeHtml('<script>"\'&</script>'), '&lt;script&gt;&quot;&#39;&amp;&lt;/script&gt;');
  });
});

describe('makePhotoSlug', () => {
  it('zero-pads index and sanitizes filename', () => {
    assert.equal(makePhotoSlug(0, 42, 'Vacation: Beach.jpg'), '0001-Vacation_ Beach');
    assert.equal(makePhotoSlug(41, 42, 'IMG_0001.jpg'), '0042-IMG_0001');
  });
});

describe('buildFaceExportInfo', () => {
  it('marks exported person faces as highlighted', () => {
    const faces: FaceRecord[] = [
      {
        id: 'f1',
        photoId: 'p1',
        personId: 'person-a',
        box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
        embedding: [],
        confidence: 0.9,
      },
      {
        id: 'f2',
        photoId: 'p1',
        personId: 'person-b',
        box: { x: 0.5, y: 0.5, w: 0.2, h: 0.2 },
        embedding: [],
        confidence: 0.8,
      },
    ];
    const people: Person[] = [
      { id: 'person-a', name: 'Alice', createdAt: 1 },
      { id: 'person-b', name: 'Bob', createdAt: 2 },
    ];
    const info = buildFaceExportInfo(faces, people, 'person-a');
    assert.equal(info[0].highlighted, true);
    assert.equal(info[0].personName, 'Alice');
    assert.equal(info[1].highlighted, false);
    assert.equal(info[1].personName, 'Bob');
  });
});

describe('formatPersonIndex', () => {
  it('includes search data attributes and script', () => {
    const photo: PhotoRecord = {
      id: 'p1',
      path: '/photos/beach.jpg',
      locationId: 'loc1',
      name: 'beach.jpg',
      ext: '.jpg',
      kind: 'photo',
      size: 1024,
      mtimeMs: 1_700_000_000_000,
    };
    const entry = buildPhotoExportEntry(
      0,
      1,
      photo,
      { caption: 'Summer at the shore', tags: ['vacation'] },
      { photoId: 'p1', sceneTags: [], suggestedTags: ['ocean'], faceIds: [], analyzedAt: 1, status: 'done' },
      [],
      [],
      'person-a',
      { hasVideo: false },
    );
    const html = formatPersonIndex(
      {
        id: 'person-a',
        name: 'Alice',
        createdAt: 1,
        photoCount: 1,
        faceCount: 1,
        sampleFaceIds: [],
      },
      [entry],
      new Date('2024-06-01T12:00:00Z'),
    );
    assert.match(html, /id="photo-search"/);
    assert.match(html, /data-search="[^"]*summer at the shore/);
    assert.match(html, /data-search="[^"]*vacation/);
    assert.match(html, /href="photos\/0001-beach\.html"/);
    assert.match(html, /function\(\)/);
  });
});

describe('formatPhotoDetail', () => {
  it('renders face boxes with percentage positioning', () => {
    const photo: PhotoRecord = {
      id: 'p1',
      path: '/photos/beach.jpg',
      locationId: 'loc1',
      name: 'beach.jpg',
      ext: '.jpg',
      kind: 'photo',
      size: 2048,
      mtimeMs: 1_700_000_000_000,
      width: 1920,
      height: 1080,
    };
    const entry = buildPhotoExportEntry(
      0,
      1,
      photo,
      { caption: 'Hello' },
      null,
      [
        {
          id: 'f1',
          photoId: 'p1',
          personId: 'person-a',
          box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
          embedding: [],
          confidence: 0.9,
        },
      ],
      [{ id: 'person-a', name: 'Alice', createdAt: 1 }],
      'person-a',
      { hasVideo: false },
    );
    const html = formatPhotoDetail(
      {
        id: 'person-a',
        name: 'Alice',
        createdAt: 1,
        photoCount: 1,
        faceCount: 1,
        sampleFaceIds: [],
      },
      entry,
      [entry],
      0,
    );
    assert.match(html, /left:10%;top:20%;width:30%;height:40%/);
    assert.match(html, /face-box highlighted/);
    assert.match(html, /Hello/);
    assert.match(html, /href="\.\.\/index\.html"/);
  });
});
