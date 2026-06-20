import { describe, expect, it } from 'vitest';
import { bumpPhotoMediaCacheVersion, photoMediaCacheVersion } from '../mediaUrls';

describe('photoMediaCacheVersion', () => {
  it('uses local bust timestamp ahead of file mtime', () => {
    const photo = { mtimeMs: 1_700_000_000_000, editUpdatedAt: undefined };
    const bust = bumpPhotoMediaCacheVersion();
    expect(photoMediaCacheVersion(photo, bust)).toBe(bust);
    expect(bust).toBeGreaterThan(photo.mtimeMs);
  });
});
