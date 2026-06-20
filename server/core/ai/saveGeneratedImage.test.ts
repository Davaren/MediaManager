import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertDownloadableImageUrl,
  suggestGeneratedImageFilename,
} from './saveGeneratedImage';

describe('saveGeneratedImage', () => {
  it('builds a safe filename from the prompt', () => {
    assert.equal(
      suggestGeneratedImageFilename('Beach sunset watercolor', 'png'),
      'beach-sunset-watercolor.png',
    );
  });

  it('rejects unsupported image urls', () => {
    assert.throws(() => assertDownloadableImageUrl('file:///tmp/x.png'), /Unsupported/);
    assert.doesNotThrow(() => assertDownloadableImageUrl('https://example.com/a.png'));
  });
});
