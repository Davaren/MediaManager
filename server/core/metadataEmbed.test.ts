import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildSharpMetadata,
  getUnsupportedEmbedReason,
  hasEmbeddableMetadata,
} from './metadataEmbed';

describe('hasEmbeddableMetadata', () => {
  it('returns false for empty metadata', () => {
    assert.equal(hasEmbeddableMetadata(null), false);
    assert.equal(hasEmbeddableMetadata({}), false);
    assert.equal(hasEmbeddableMetadata({ updatedAt: 1 }), false);
  });

  it('returns true when caption or tags exist', () => {
    assert.equal(hasEmbeddableMetadata({ caption: 'Sunset' }), true);
    assert.equal(hasEmbeddableMetadata({ tags: ['beach'] }), true);
    assert.equal(hasEmbeddableMetadata({ rating: 4 }), true);
    assert.equal(hasEmbeddableMetadata({ dateTakenMs: 1_700_000_000_000 }), true);
  });
});

describe('getUnsupportedEmbedReason', () => {
  it('allows common photo and video paths', () => {
    assert.equal(getUnsupportedEmbedReason('/a/photo.jpg', 'photo'), null);
    assert.equal(getUnsupportedEmbedReason('/a/clip.mp4', 'video'), null);
  });

  it('flags gif, heic, and bmp', () => {
    assert.equal(getUnsupportedEmbedReason('/a/x.gif', 'photo'), 'unsupported_format');
    assert.equal(getUnsupportedEmbedReason('/a/x.heic', 'photo'), 'unsupported_format');
    assert.equal(getUnsupportedEmbedReason('/a/x.bmp', 'photo'), 'unsupported_format');
  });
});

describe('buildSharpMetadata', () => {
  it('maps app fields to exif and iptc', () => {
    const meta = buildSharpMetadata({
      caption: 'Beach',
      notes: 'Family trip',
      tags: ['vacation', 'summer'],
      rating: 4,
      dateTakenMs: Date.UTC(2024, 5, 15, 14, 30, 0),
    });

    assert.equal(meta.exif?.IFD0?.ImageDescription, 'Beach');
    assert.equal(meta.exif?.IFD0?.Rating, '80');
    assert.equal(meta.exif?.Exif?.UserComment, 'Family trip');
    assert.equal(meta.exif?.Exif?.DateTimeOriginal?.slice(0, 10), '2024:06:15');
    assert.equal(meta.iptc?.Keywords, 'vacation;summer');
  });
});
